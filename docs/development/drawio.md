# Import an editable draw.io diagram

This development preview implements part of [#20](https://github.com/Koxora-Development/koxora/issues/20). It covers CORE-002 through CORE-010, CORE-014, CORE-015, CORE-017, IO-001, IO-015, IO-016 and IO-017. Keep the original file for unsupported content and future edits in diagrams.net.

## Try it offline

1. Download the [campus example](../examples/campus.drawio) before going offline. Open **File → Import draw.io / diagrams.net** and choose the local file. Use the page list to switch between **Campus · Köln** and **Backup**.
2. Check the preview and conversion report. The first page contains five shapes and three connections on three layers including a group layer. Four devices are visible. The fifth shape belongs to a hidden, locked layer. The report lists each affected cell once with the relevant source properties. Check the group, the HTML label and the additional bend handle on the cable. The second page has an Arabic label and a cable with a free end.
3. Choose **Create and open project** to keep both pages together in a fresh document. From an open project, **Append all pages** adds them to the end of the named document. It checks the destination revision and publishes one Undo step after saving. Cancel closes the preview without a project write. If a second window saved the project, reopen it and review the new destination before retrying.
4. Edit a shape or move it and check that its cable stays attached. Save as a portable project and reopen the resulting file. Each import creates fresh IDs. The source remains on your device.

## What survives conversion

| Input | Result and checks |
| --- | --- |
| UTF-8 XML | Bare mxGraphModel, literal models in mxfile and mixed pages using Base64, raw DEFLATE and a single URI decoding pass. Page names, order and dimensions are retained. |
| SVG or PNG | Read a single editable payload from SVG content or encoded metadata, or PNG mxfile text chunks (tEXt, zTXt, iTXt). Check PNG chunk lengths and checksums. The carrier is never displayed or decoded into pixels. Use image insertion for ordinary artwork. |
| Cells | Common rectangles, text, ellipses, diamonds, polygons, cylinders, clouds, notes, flowchart symbols and block arrows become native nodes. Shapes retain absolute positions, size, rotation, reflection, basic colors and font styling. Very small dimensions increase to the eight-unit editing minimum. |
| Structure | Group offsets become page coordinates. Each group becomes a nested layer. Reposition group members with a selection. Check rotated or scaled parent transforms, stacking across layers, hidden layers and collapsed containers. |
| Edges | Native connections use remapped endpoint IDs, normalized contour anchors or explicit free points. Arrowheads, labels, dash patterns and routing are mapped to native options. A separate visible edge caption joins the main label. Loops can gain bends. Authored routes can gain elbows or an extra grip. More than two bends limit direct handle editing. Inspect the JSON editor for all waypoint coordinates. |
| Differences | Review styles and layout against the original. Unknown symbols use editable rectangles. HTML formatting becomes plain text. Hidden labels, link actions, scripts, embedded or linked images, custom stencils, background imagery and arbitrary metadata are excluded. The project does not embed the original or promise a draw.io round trip. |

## Safety and verification

All parsing and conversion run locally. Only allowlisted data reaches the native renderer. Studio checks every XML layer for declarations and processing instructions before using the browser XML parser. It rejects duplicate or unresolved IDs, unsupported parent graphs, invalid coordinates, ambiguous image payloads and corrupt data. One bad page blocks the entire candidate. The existing project validator and portable archive writer run before confirmation.

The file limit is 2 MiB. A shared 8 MiB processing budget counts parsed XML and decoded streams. Each stream has a 4 MiB limit and a maximum 200-fold expansion. Limits include 32 pages, 1,024 cells per page, 4,096 cells across pages, 256 output layers per page, 128 source waypoints per edge, XML depth 32, cell ancestry depth 24, 16,000 elements and 64,000 attributes. The ten-second budget is cooperative. A synchronous XML parse or page conversion must finish before the next cancellation check. There is no new parser dependency.

The [browser tests](../../tests/browser/drawio.spec.ts) exercise original fixtures, mixed compression, image carriers, the edited project, Undo, a stale destination, hidden text and malformed data. The [acceptance plan](../planning/drawio-import.md) also calls for installed desktop checks and visual comparisons with independent reference exports. These remain open.
