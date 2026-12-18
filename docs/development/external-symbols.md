# External symbol libraries

External icon providers are off by default. Choose **External icon libraries** in **Insert → Shapes and symbols…**, **Browse elements…** or **Categories…** to enable individual providers or select all. One Iconoir preference enables both styles. The choice follows **Remember selection** on this device. Disabling a provider removes it from the pickers but leaves existing shapes editable and exportable offline. The bundled artwork and licenses remain available.

Both browsers show all built-in shapes and the same enabled providers. Search by upstream name, shared translated name or library. For example, try `heart`, `Feather heart` or `Iconoir`. The Shapes strip searches the same catalog as you type. Clearing its search restores the enabled quick categories and providers. Selecting an individual library narrows results in each view without changing preferences. A library arrow is an ordinary diagram node. Use **Connections** for a routed line with attached or floating endpoints.

## What ships

The [source manifest](../../scripts/icon-sources.json) records the source, exact package, license and SHA-256 digest for each library. The [notices](../../apps/studio-web/public/licenses/external-icons.txt) and individual licenses ship with the application and are readable under **Help → License and source code**. Review any trademark, attribution and redistribution requirements for artwork used in published material. Separate libraries may depict the same idea in different styles.

| Library           |    Symbols |
| ----------------- | ---------: |
| Iconoir, outline  |      1,383 |
| Iconoir, solid    |        288 |
| Ionicons          |      1,303 |
| Eva Icons         |        401 |
| Circum Icons      |        288 |
| Flowbite Icons    |        749 |
| Mage Icons        |      1,034 |
| MingCute          |      4,522 |
| Remix Icon        |      3,110 |
| Bootstrap Icons   |      2,076 |
| Feather           |        286 |
| Heroicons         |      1,280 |
| Humbleicons       |        286 |
| Lucide            |      2,198 |
| Octicons          |        779 |
| Phosphor, regular |      1,512 |
| Radix Icons       |        324 |
| **Total**         | **21,819** |

Both Iconoir sets are complete for version 7.12.2. The other sets omit exact duplicate path data within a group, hidden entries, unsupported drawing commands or paints, and extra Phosphor weights. Remix Icon is pinned to the Apache-2.0 archive of 4.8.0. Review licensing again before updating any package. The catalog excludes Font Awesome and Flaticon. Treat CC BY attribution for redistributed SVG artwork and the right to redistribute editable libraries as separate review items.

Studio loads the local catalog in size-bounded chunks, decodes paint layers on first use and shows 48 results at a time. Installation caches all chunks and notices for offline use. The project stores a provider-specific kind and a version 1 `org.koxora.external-symbol` marker. The required `external-symbols-v1` feature protects older readers. Keep existing kind IDs stable in future releases, even when changing or renaming an upstream icon. Unmarked legacy nodes and unsupported marker versions remain opaque.

## Ports and verification

Connections use the local vector paths. For each direction Studio intersects a ray with flattened curves and selects the outermost hit. If the ray misses a disconnected drawing, Studio projects onto a nearby drawn segment. Candidate selection prefers direct hits, limits spacing by the displayed size and retains the standard normalized anchor contract. The stored direction can still be resolved after resizing, rotation or mirroring. Automatic attachment uses the same contour. The rectangular area remains a generous click target. Ports describe the drawing geometry. They do not model hardware sockets or signal direction. [Custom SVG shapes](custom-artwork.md#connecting-custom-shapes) use the same intersection and spacing rules. Raster images use the placement frame.

Run `node scripts/check-icon-ports.mjs` with Node 24 and Playwright Chromium installed. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use a local browser. At the default size of 96 by 96 the check measures every candidate against the browser’s independent Path2D implementation. It flags invalid, overlapping and disconnected positions. The check allows 0.1 view-box units at a fill boundary for curve approximation. It supplements visual review. The Vitest suite also covers stretched dashes, disconnected paths, cross tips, arrows, reflections, transfers and opaque data. The browser test inserts both heart variants offline and verifies the native archive and exported SVG.

## Rebuilding the catalog

Only maintainers refreshing the bundled data need Python with FontTools 4.61.1. Use a fresh directory outside the checkout for input archives. With that path in `ICON_ARCHIVES`, run these commands from the repository root.

```sh
node --input-type=module -e 'import {execFileSync} from "node:child_process"; import sources from "./scripts/icon-sources.json" with {type:"json"}; for (const entry of Object.values(sources)) execFileSync("npm",["pack","--ignore-scripts","--pack-destination",process.env.ICON_ARCHIVES,entry.package])'
python3 scripts/generate-icons.py "$ICON_ARCHIVES"
node scripts/check-icon-ports.mjs
pnpm check
pnpm build
```

The generator checks each archive before reading its vector data. Only reviewed numeric commands and enumerated paint flags enter the generated files. No provider XML or executable package code runs in Studio. Review the counts, omitted entries, generated shards, matching notices, representative renderings and the offline cache before accepting a change. Remove obsolete shards only after checking the generated imports.
