"""Build trusted vector data from scripts/icon-sources.json (fonttools 4.61.1)."""

from collections import Counter
import hashlib
import json
from math import radians
from pathlib import Path
import re
import sys
import tarfile
import xml.etree.ElementTree as ET

from fontTools.misc.transform import Transform
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.svgLib.path.shapes import PathBuilder

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "packages/editor-core/src"
SOURCES = json.loads((ROOT / "scripts/icon-sources.json").read_text())
COMMANDS = {
    "moveTo": "M",
    "lineTo": "L",
    "curveTo": "C",
    "qCurveTo": "Q",
    "closePath": "Z",
    "endPath": "",
}


class Unsupported(ValueError):
    """Skip individual unsupported artwork, never pass through untrusted XML."""


def number(n):
    return f"{float(n):.4f}".rstrip("0").rstrip(".")


def matrix(value, parent):
    while value.strip():
        match = re.match(r"\s*(matrix|scale|translate|rotate)\(([^)]+)\)", value)
        if not match:
            raise Unsupported("transform")
        name, raw = match.groups()
        args = list(map(float, re.split(r"[\s,]+", raw.strip())))
        if name == "matrix":
            parent = parent.transform(args)
        elif name == "rotate":
            angle, *center = args
            x, y = center or (0, 0)
            parent = parent.translate(x, y).rotate(radians(angle)).translate(-x, -y)
        elif name == "scale":
            parent = parent.scale(*args)
        else:
            parent = parent.translate(*args)
        value = value[match.end() :]
    return parent


def geometry(element, transform):
    path = PathBuilder()
    element = ET.Element(
        element.tag, {k: v for k, v in element.attrib.items() if k != "transform"}
    )
    if not path.add_path_from_element(element):
        raise Unsupported("geometry")
    pen = RecordingPen()
    try:
        parse_path(path.paths[0], TransformPen(pen, transform))
    except (AttributeError, ValueError, IndexError, ZeroDivisionError) as error:
        raise Unsupported("path syntax") from error
    data = "".join(
        COMMANDS[cmd] + " ".join(number(n) for point in points for n in point)
        for cmd, points in pen.value
    )
    if not re.fullmatch(r"M[MLCQZ 0-9.\-]+", data):
        raise Unsupported("empty")
    return data


def layers(root, width, height, left=0, top=0):
    ids = {e.attrib["id"]: e for e in root.iter() if "id" in e.attrib}
    scale = 24 / max(width, height)
    origin = (
        Transform()
        .translate((24 - width * scale) / 2, (24 - height * scale) / 2)
        .scale(scale)
        .translate(-left, -top)
    )

    def visit(child, inherited, transform, depth):
        tag = child.tag.rsplit("}", 1)[-1]
        if tag in ("defs", "title", "desc"):
            return
        attrs = inherited | child.attrib
        if depth > 12 or "mask" in attrs or "style" in attrs:
            raise Unsupported("mask or style")
        transform = matrix(child.get("transform", ""), transform)
        if tag == "use":
            ref = child.get("href", "")
            if not ref.startswith("#") or ref[1:] not in ids:
                raise Unsupported("reference")
            yield from visit(
                ids[ref[1:]],
                attrs,
                transform.translate(float(child.get("x", 0)), float(child.get("y", 0))),
                depth + 1,
            )
            return
        if tag in ("g", "svg"):
            for el in child:
                yield from visit(el, attrs, transform, depth + 1)
            return
        if tag not in (
            "path",
            "circle",
            "rect",
            "ellipse",
            "polygon",
            "polyline",
            "line",
        ):
            raise Unsupported("unsupported element")
        if "clip-path" in attrs:
            clip = ids.get(attrs["clip-path"][5:-1])
            if (
                clip is None
                or len(clip) != 1
                or not clip[0].tag.endswith("rect")
                or float(clip[0].get("width")) != width
                or float(clip[0].get("height")) != height
            ):
                raise Unsupported("clip")
        part = {}
        for key in ("fill", "stroke"):
            paint = attrs.get(key, "currentColor" if key == "fill" else "none")
            if paint == "currentColor":
                part[key] = True
            elif paint in ("white", "black", "#fff"):
                part[key] = "black" if paint == "black" else "white"
            elif paint != "none":
                raise Unsupported("paint")
        if not part:
            return
        part["d"] = geometry(child, transform)
        if attrs.get("fill-rule") == "evenodd":
            part["evenOdd"] = True
        if "stroke-dasharray" in attrs:
            part["dash"] = [
                float(n) * scale
                for n in attrs["stroke-dasharray"].replace(",", " ").split()
            ]
        if part.get("stroke"):
            if attrs.get("stroke-linecap") != "round":
                part["butt"] = True
            if attrs.get("stroke-linejoin") != "round":
                part["miter"] = True
            weight = round(float(attrs.get("stroke-width", 1)) * scale * 4, 3)
            if weight != 6:
                part["width"] = weight
        yield part

    parts = list(visit(root, {}, origin, 0))
    # A few providers draw slightly outside the advertised view box. Fit the
    # actual curve bounds too, so no connection needs to land on a clipped tip.
    if any(
        float(n) < 0 or float(n) > 24
        for p in parts
        for n in re.findall(r"-?[\d.]+", p["d"])
    ):
        pen = BoundsPen(None)
        for part in parts:
            parse_path(part["d"], pen)
        if pen.bounds:
            xmin, ymin, xmax, ymax = pen.bounds
            extra = max(-xmin, -ymin, xmax - 24, ymax - 24)
            if extra > 0.0001:
                k = 12 / (12 + extra)
                for part in parts:
                    part["d"] = re.sub(
                        r"-?[\d.]+",
                        lambda m: number(12 + (float(m[0]) - 12) * k),
                        part["d"],
                    )
    return parts


def icons(archive, slug):
    if slug in ("iconoir", "ri"):
        for member in archive:
            path = member.name
            if not path.startswith("package/icons/") or not path.endswith(".svg"):
                continue
            root = ET.fromstring(archive.extractfile(member).read())
            left, top, w, h = map(float, root.get("viewBox").split())
            group = "iconoir-" + path.split("/")[2] if slug == "iconoir" else slug
            yield group, Path(path).stem.lower(), root, w, h, left, top
    else:
        assets = json.load(archive.extractfile("package/icons.json"))
        for name, value in assets["icons"].items():
            if value.get("hidden") or (
                slug == "ph" and re.search(r"-(bold|duotone|fill|light|thin)$", name)
            ):
                continue
            root = ET.fromstring("<svg>" + value["body"] + "</svg>")
            w, h, x, y = [
                value.get(k, assets.get(k, n))
                for k, n in [("width", 16), ("height", 16), ("left", 0), ("top", 0)]
            ]
            yield slug, name, root, w, h, x, y


def build(directory):
    output = OUT / "artwork"
    output.mkdir(exist_ok=True)
    imports = []
    blocks = []
    for provider, info in SOURCES.items():
        filename = directory / info["file"]
        if hashlib.sha256(filename.read_bytes()).hexdigest() != info["sha256"]:
            raise ValueError(f"Unexpected digest for {filename}")
        catalog = {}
        excluded = Counter()
        with tarfile.open(filename) as archive:
            for group, slug, root, w, h, x, y in icons(archive, provider):
                if not re.fullmatch("[a-z0-9-]+", slug):
                    raise ValueError(slug)
                try:
                    parts = layers(root, w, h, x, y)
                except Unsupported as error:
                    excluded[str(error)] += 1
                    continue
                if not parts:
                    excluded["invisible"] += 1
                    continue
                entries = catalog.setdefault(group, {})
                if slug in entries:
                    raise ValueError(slug)
                entries[slug] = json.dumps(parts, separators=(",", ":"))
        for group, entries in catalog.items():
            seen = set()
            shards = [[]]
            size = 0
            for key, parts in sorted(entries.items()):
                if parts in seen:
                    excluded["duplicate"] += 1
                    continue
                seen.add(parts)
                line = json.dumps(key) + ":" + json.dumps(parts)
                if size + len(line) > 950000:
                    shards.append([])
                    size = 0
                shards[-1].append(line)
                size += len(line)
            if group.startswith("iconoir-") and len(seen) != len(entries):
                raise ValueError("Check Iconoir counts")
            names = []
            for index, lines in enumerate(shards):
                file = f"{group}-{index}.json"
                (output / file).write_text("{\n" + ",\n".join(lines) + "\n}\n")
                variable = "paths" + str(len(imports))
                imports.append(
                    "import "
                    + variable
                    + " from './artwork/"
                    + file
                    + "' with { type: 'json' };"
                )
                names.append(variable)
            blocks.append("  '" + group + "': [" + ", ".join(names) + "],")
            print(group, len(seen), dict(excluded), flush=True)
    (OUT / "icon-catalog.ts").write_text(
        "// Generated by scripts/generate-icons.py. See public/licenses and scripts/icon-sources.json.\n"
        + "\n".join(imports)
        + "\nexport const artwork = {\n"
        + "\n".join(blocks)
        + "\n} as const;\n"
    )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
