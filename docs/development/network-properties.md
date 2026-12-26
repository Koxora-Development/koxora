# Network properties and layout

Development preview for #143 and #144. DIAG-015, EDIT-003–007, EDIT-015, CORE-006–008 and CORE-014. These commands work offline with provider access disabled. Nothing contacts the addresses drawn on a page.

## Trace a cable

1. Place an isometric router, switch and access point. Connect the router to both other devices. Leave automatic anchors in place or reuse one contour point. A wall outlet, optical network terminal and fiber panel are also available in the isometric device library.
2. Select the router and open **Format → Network properties**. Enter an address such as `192.0.2.1/24`. Add physical ports called WAN and LAN 1. Set the WAN medium to fiber and its speed to 10000 Mbit/s.
3. Switch to a cable in the same dialog. Assign the source and target by name. A dash leaves that end unassigned. The list identifies each cable by its endpoints and label. Switch back to a device to see the cables using each port.
4. Assign WAN to both outgoing connections and set one cable to copper. Review the two warnings. Choose LAN 1 for the copper cable to correct the drawing. Apply once to save all staged changes as a single undo step. Escape discards the preview.

A shared visual anchor is always available. Physical socket reuse, conflicting media, a requested speed above a port limit, power with data speed, different device VLANs, duplicate IP or MAC addresses and overlapping rack positions produce advisory warnings. Separate address spaces, trunks or other deliberate exceptions may be saved. The dialog lists up to 50 warnings and counts the rest. Identical duplicate paths on the same layer still require a distinct port pair, style, label, bend or geometric anchor.

## Portable data

The [project format](../architecture/project-format.md) uses `org.koxora.network` on devices and cables. The page code exposes it as `network` inside the corresponding shape or connection. A device can use the following profile.

```json
{
  "version": 1,
  "ip": "2001:db8::1/64",
  "mac": "02:00:00:00:00:01",
  "vlan": 30,
  "rack": "West",
  "unit": 12,
  "height": 2,
  "pinned": true,
  "ports": [
    {
      "id": "p1",
      "name": "SFP+ 1",
      "medium": "fiber",
      "speed": 10000,
      "patch": "Panel B / 14"
    }
  ]
}
```

A cable leaving this device can specify the following fields.

```json
{
  "version": 1,
  "sourcePort": "p1",
  "medium": "fiber",
  "speed": 10000
}
```

- Port IDs have 1–48 ASCII letters, digits, dots, underscores or hyphens and are unique within each device. The dialog generates immutable IDs. Renaming a port keeps its ID. Up to 256 ports per device have distinct names, compared without case. Names, rack identifiers and patch references are trimmed strings of up to 80 characters. A patch reference is a human-readable mapping, with no inferred backplane or automatic connectivity.
- A device can have one IPv4 or IPv6 literal with an optional prefix, one six-octet MAC address with consistent colon or hyphen separators, and one VLAN from 1 to 4094. Rack units are numbered 1 to 100. The first unit requires a rack name and the height defaults to one. The range must fit. Media are `copper`, `fiber`, `wireless` or `power`. Speeds are positive integers up to 100000000 Mbit/s.
- `sourcePort` and `targetPort` independently reference the corresponding endpoint device. Copying a pair remaps the device IDs and retains the local port IDs. Explicitly detach a bound socket before changing its device or deleting it. Deleting the device removes attached cables through ordinary history. Undo restores those references. An empty field in the dialog clears an optional property. In JSON, omitting `network` preserves it and explicit `null` removes the profile. A dangling reference fails the entire operation.
- Ordinary device shapes are offered in the dialog. A user-drawn shape can acquire a profile through page code. A locked or hidden layer also protects attached cables. Node and cable edits recheck the original page. Profiles are stored in plaintext with the project. Use fictional addresses in shared samples.

## Arrange an existing drawing

Layout includes ordinary shapes with a network device profile, including shapes imported from draw.io. Port IDs are local to each device. If a port ID matches a shape alias, **Show in JSON** selects the shape.

Select devices or clear the selection to consider the whole page. Choose **Format → Arrange network**. Compare overlap, crossing, obstructed segment and cable length estimates. Preview optional right-angle paths. Apply once or press Escape. The command keeps authored bends, floating ends, protected devices, explicit anchor choices and explicit label positions. It skips moving the devices of protected or manually bent links. The position pin only affects automatic network layout.

The search compares four deterministic arrangements and the original. It measures straight sections, samples each cubic curve in 24 segments and estimates text bounds. It accepts a reduction in a defect count or shorter cable length on a drawing with unresolved defects without increasing the other counts. Explicitly requested orthogonal routing can also break a tie. A proposed conversion that would duplicate another path stays unchanged. Devices on pages with containers or swimlanes cannot currently be rearranged. The preview is bounded to 192 shapes, 384 cables and a 1200-segment estimate. It does not guarantee a globally optimal route, fit into a floor plan or resolve every overlap.

The [campus fixture](../../tests/fixtures/network.ts) has two buildings with three floors and three deliberately crossed links. The browser test checks three crossings before and zero after, keyboard cancel, apply, undo, SVG and PDF export. The wiring test uses a shared uplink, fixes a duplicate port, then undoes, redoes and reopens offline. Check long captions and page size on the intended printer before publishing.
