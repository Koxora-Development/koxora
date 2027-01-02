# Network properties and layout

Development preview for #143 and #144. DIAG-015, EDIT-003–007, EDIT-015, CORE-006–008 and CORE-014. These commands work offline with provider access disabled. Nothing contacts the addresses drawn on a page.

## Trace a cable

1. Place an isometric router, switch and access point. Connect the router to both other devices. Leave automatic anchors in place or reuse one contour point. A wall outlet, optical network terminal and fiber panel are also available in the isometric device library.
2. Select the router and open **Format → Network properties**. Enter an address such as `192.0.2.1/24`. Add physical ports called WAN and LAN 1. Set the WAN medium to fiber and its speed to 10000 Mbit/s.
3. Switch to a cable in the same dialog. Assign the source and target by name. A dash leaves that end unassigned. The list identifies each cable by its endpoints and label. Switch back to a device to see the cables using each port.
4. Assign WAN to both outgoing connections and set one cable to copper. Review the two warnings. Choose LAN 1 for the copper cable to correct the drawing. Apply once to save all staged changes as a single undo step. Escape discards the preview.

A shared visual anchor is always available. Physical socket reuse, conflicting media, a requested speed above a port limit, power with data speed, different device VLANs, duplicate IP or MAC addresses and overlapping rack positions produce advisory warnings. Separate address spaces, trunks or other deliberate exceptions may be saved. The dialog lists up to 50 warnings and counts the rest. Identical duplicate paths on the same layer still require a distinct port pair, style, label, bend or geometric anchor.

## Find a cable on the current page

1. Open **Format → Network properties → Cable list**. Search by label, device, port name or patch panel mapping. Enter a cable number such as `#2` to find exactly that cable. The list includes eligible connections on ordinary shapes and shows up to six cables at a time. It skips protected connections and retains the original numbering.
2. Select **Missing port assignments** to find cables with at least one unassigned end, including floating ends. A physical port is optional. Choose the cable number to change assignments, medium or speed. Choose an endpoint to inspect the device and focus the assigned port, even on a large switch. A free end without a device has no jump target.
3. Reopen the list to see pending edits with the same search and filter. **Cables with warnings** includes reused sockets, media, speed and VLAN conflicts across the page, including warnings beyond the first 50. Device-only issues such as rack overlaps stay in the parent dialog. Invalid input pauses the checks until corrected.
4. Escape closes the list and keeps pending changes. In **Network properties**, Escape discards the changes and **Apply changes** saves them together. Searching and navigating alone create no history or profiles.

The [offline browser tests](../../tests/browser/network-cable-list.spec.ts) trace both ends, review a duplicate assignment, navigate a 24-port switch and check a saved project after undo and redo.

## Find a free port or resolve multiple assignments

1. Open **Format → Network properties → Port overview**. The four buttons count named physical ports on editable devices on the current page. **Occupied ports** includes ports with **Multiple assignments**. Each socket counts once, even when both ends of a loop use it. Unassigned cable ends and shared drawing anchors do not occupy sockets.
2. Choose **Free ports** and set **Medium** to **Fiber**. This filter uses the port's own medium. **All media** also includes ports with no medium set. Search for a device, port name, patch mapping, visible cable label or exact cable number such as `#2`. The counters follow the search and medium. The selected status filters the list below them.
3. Choose a port to focus its name in the device editor. To fix a duplicate assignment, choose **Multiple assignments**, open one of the cables and change its source or target port. Open the overview again to check the pending change. The filter remains selected even when the last conflict disappears.
4. Press Escape to return to Network properties. **Apply changes** saves all staged edits as one undo step. A second Escape discards the edits. Searching and moving between the lists leave the project untouched.

The overview shows six ports at a time. On a busy port, matching cables appear first. Expand **Other cables** to see additional editable links. A protected cable reserves its socket without exposing its label or number in the overview. The status describes the connections drawn on this page. Studio does not inspect live equipment or infer occupancy from a patch reference. See the [offline browser tests](../../tests/browser/network-port-overview.spec.ts).

## Wire a device from a draw.io diagram

1. Import [the equipment example](../examples/embedded-graphics.drawio) through **File → Import → draw.io / diagrams.net…**. Open **Office**, select **Switch 01** and choose **Format → Network properties**. The first list also offers ordinary shapes and their connections. Opening the dialog or inspecting a cable leaves the project unchanged.
2. Select **Add port** twice and name the ports **Left** and **Right**. Under **Connected cables**, assign **Left** to both rows to see a physical port warning. Use the buttons in the warning to inspect each cable. Set **LAN 2** to **Right**. **LAN 1** ends at the switch and uses its target port. **LAN 2** starts there and uses its source port. A dash releases only the selected end.
3. Activate the **LAN 1** button to inspect that cable. Set the medium to copper and the speed to 1000 Mbit/s. Select **Desk A** below the source port, add **Ethernet** and assign it to **LAN 1**. Open the cable again and check both ends. The buttons work with Enter and return keyboard focus to **Device or cable**.
4. Press Escape to discard the entire edit, or choose **Apply changes** to keep it as one undo step. Check that the colors, captions, geometry, connection points, other pages and links are unchanged. Undo, redo and reopen the saved project offline. Use a copy when testing with v0.4.1 because that version cannot open projects requiring network profiles.

The list groups built-in devices and configured shapes first, then their cables, followed by other eligible shapes and connections. The order stays fixed while you edit. A shape with saved network properties can participate in **Arrange network**. A device's cable list shows up to six editable ends at a time. Both ends of a loop can be assigned separately. Hidden or locked cables still reserve their ports. Their assignments cannot be changed through the device. Cable numbers refer to the current page order.

Two ends sharing a socket produce a warning even on a single loop. The port lists the cable once. Rewiring two imported loops into an identical path blocks **Apply changes**. Choose a different port pair or keep a distinct route. Existing imported paths stay intact when unrelated properties change.

## Number switch ports and map a patch panel

1. Import [the equipment example](../examples/network-devices.drawio) and open **Campus**. In **Format → Network properties**, choose **Distribution → Numbered ports**. Leave **LAN 01** and **24** in place. Enter **PP-A/101** for the first patch panel port, choose copper and set the speed to 1000 Mbit/s.
2. Compare the preview with the panel schedule. **LAN 01** maps to **PP-A/101** and **LAN 24** to **PP-A/124**. Choose **Insert series**. All ports are staged on this switch. No cable has moved. Try the same range again to see the conflicting name, then press Escape to return to the staged ports.
3. Assign **LAN 01** to the source of **PoE** and **LAN 24** to the source of **Fiber**. Search for **PP-A/124**, open the matching port and change its name to **Backup NAS**. Searching for the cable label **Fiber** finds the same port. Removal stays disabled while the cable is attached.
4. Choose **Apply changes** once. Undo removes both the new ports and their assignments. Redo and reopen offline to check the mapping. Cancelling the parent dialog discards all staged edits.

The final decimal digits in each starting value count up independently. For example, `Gi1/0/09` becomes `Gi1/0/10`. Leading zeros set a minimum width. Leave the patch field empty for ordinary switch ports. Each port gets its own ID when inserted. Only the text mapping is stored, so a reference cannot create another device, a cable or an electrical connection. An invalid name, speed, duplicate port name on this device or capacity overrun rejects the whole series.

With more than four ports the dialog shows up to eight matches at a time. Search by port name, patch reference, cable number or visible cable label. Select a port to edit its details. Changing the search leaves staged edits intact. Protected cables reserve their ports and show only a number. See the [offline browser checks](../../tests/browser/network-port-series.spec.ts).

## Find space in a rack

1. Select the device and choose **Format → Network properties → Rack occupancy**. Choose an existing rack on this page or enter a name. Set **Top unit (preview only)** to the last unit in your rack. The preview starts at 100 each time. This limit only narrows the search and the displayed totals. It never resizes the rack or removes devices.
2. Set **Height (U)**. An empty field means one unit. Choose a free range to start at its lowest unit, choose **First available position** to search from the bottom, or enter **First unit (U)**. The entire device must fit. The search releases this device's previous position and accounts for changes already staged on other devices.
3. Check the names and ranges in the preview. It groups consecutive units with the same occupants and shows the highest range first. Rows are schematic. A conflict at three units counts as three even when the same devices share all three. For crowded ranges, the preview lists the selected device, up to two other occupants and the number of additional occupants. A hidden or locked device reserves its space without offering its name for selection.
4. **Use position** stages a placement in a free range. **Apply changes** in Network properties saves all staged edits in one undo step. Escape inside the preview discards only the proposed placement. Escape in Network properties discards the whole batch. Ports, patch references, wiring, pins and drawing coordinates stay intact.

Try the [rack example](../../tests/fixtures/network-rack.ts) with a 20-unit preview. **Server A** starts at U5 and overlaps **Core** at U6–7. The gap at U4–5 is too small for three units. The first fit is U8–10. After staging that change, move **Backup** to U4–5 and check Undo, Redo and reopening offline. The [browser checks](../../tests/browser/network-rack.spec.ts) also cover moving to another rack, invalid sizes and cancellation at 200% interface scale.

The view covers this page only. A device with a rack name but no unit reserves no space. Names match without regard to case after Unicode NFC normalization. Their original spelling stays intact. Only editable devices contribute names to the rack picker. The regular fields in Network properties still allow deliberate overlaps with a warning. A rack position describes physical placement separately from the shape's position on the canvas.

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
- User-drawn shapes, imported artwork and supported library icons can acquire profiles in the dialog or through page code. Text, standalone lines and arrows, tables, containers, swimlanes and junctions are excluded from the additional shape choices. A locked or hidden layer also protects attached cables. Node and cable edits recheck the original page. Profiles are stored in plaintext with the project. Use fictional addresses in shared samples.

## Arrange an existing drawing

Layout includes ordinary shapes with a network device profile, including shapes imported from draw.io. Port IDs are local to each device. If a port ID matches a shape alias, **Show in JSON** selects the shape.

Select devices or clear the selection to consider the whole page. Choose **Format → Arrange network**. Compare overlap, crossing, obstructed segment and cable length estimates. Preview optional right-angle paths. Apply once or press Escape. The command keeps authored bends, floating ends, protected devices, explicit anchor choices and explicit label positions. It skips moving the devices of protected or manually bent links. The position pin only affects automatic network layout.

The search compares four deterministic arrangements and the original. It measures straight sections, samples each cubic curve in 24 segments and estimates text bounds. It accepts a reduction in a defect count or shorter cable length on a drawing with unresolved defects without increasing the other counts. Explicitly requested orthogonal routing can also break a tie. A proposed conversion that would duplicate another path stays unchanged. Devices on pages with containers or swimlanes cannot currently be rearranged. The preview is bounded to 192 shapes, 384 cables and a 1200-segment estimate. It does not guarantee a globally optimal route, fit into a floor plan or resolve every overlap.

The [campus fixture](../../tests/fixtures/network.ts) has two buildings with three floors and three deliberately crossed links. The browser test checks three crossings before and zero after, keyboard cancel, apply, undo, SVG and PDF export. The wiring test uses a shared uplink, fixes a duplicate port, then undoes, redoes and reopens offline. Check long captions and page size on the intended printer before publishing.

## Route cables without moving devices

1. Import [the obstructed campus](../examples/network-obstacles.drawio) through **File → Import → draw.io / diagrams.net…**. Choose **Isometric where available**. The uplink goes through the backup server and the return cable crosses the Wi-Fi caption.
2. With no selection, open **Format → Arrange network** and check **Route cables only**. Overlaps and obstructed segments should both fall from two to zero. The cable length increases. Use the preview to check the trade-off. Escape cancels the entire operation.
3. Apply the preview, undo once and redo. All six devices, including their captions, stay in position. The new routes are ordinary editable bends. Select a cable to drag the handles, change a control point in the object properties or choose **Reset path** to return to automatic routing. Until reset, a manual route also prevents automatic layout from moving its two devices.
4. To work on part of a drawing, select a cable or both of its devices. A position pin permits routing while keeping the device in place. Locked objects and layers, hidden content, manual bends, loops, curves and free endpoints stay unchanged. Named ports, explicit anchors, decorations and cable IDs are preserved. An automatic anchor can follow the new segment along its device's contour.

This offline search considers visible connections incident to a network device or a shape with a device profile. It tries up to twelve lanes in each direction and two or four bends per lane for the first 48 obstructed or crossing cables in scope. It reserves space for other shapes and their captions, estimates cable text bounds and checks the resulting segments against previously accepted paths. It prefers fewer crossings, then less length. Clean paths are left alone. The counters cover the whole visible page, including paths outside the selection. In this mode an obstructed segment also includes a line through another cable's text. A reported unresolved cable means no improvement was found within the search and page limits. Try selecting just that cable or adjusting a bend manually. See the [offline browser checks](../../tests/browser/network-routing.spec.ts).

Two cables can share a geometric port and a short lead. The search rejects a middle run that would lie directly on top of an existing segment. Fully transparent cables and obstacles do not participate. A visible cable with a transparent endpoint remains fixed. Moving one handle manually can make adjacent segments diagonal. Use **Reset path** before requesting a fresh route.

Portable page JSON accepts two bends, or four for orthogonal routing. Reconstructing an isometric device from page JSON also preserves valid legacy or normalized anchor directions that draw.io supplied outside the currently offered handles. Invalid coordinates, the zero direction and unknown anchor fields remain errors. Editing an anchor in the live page editor still requires a direction offered by the device.
