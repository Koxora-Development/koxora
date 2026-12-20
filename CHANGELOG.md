# Studio changes

## v0.4.0 (unreleased)

- **Web updates (#133).** Check automatically on startup or use Help → Check for updates. Defer a waiting build, then apply it after saving. Each tab controls its own reload. The previous build’s scripts and styles remain available offline for one generation.
- **Projects (#132).** Expand several projects at once, drag pages or documents to a marked gap and confirm the exact position. Keyboard users can choose the same position in the move dialog. A conflicting save stops the transfer. Reorder siblings by dropping on the centre of a row. Duplicate names show a separate identifier in the navigator.
- **Templates.** Save a project as a template, export the complete snapshot and import it on another device. Confirm each addition to My templates. Duplicate names keep independent copies. Review embedded files, links and datasets before sharing.
- **Marketplace.** Marketplace replaces the Templates tab. Open My templates offline, star favorites and retry an unavailable catalog. Get editable planning, database, UML and network projects from koxora.app, install regional language packs and apply interface palettes without an account. Expand the publisher name to check the source, badge and file details. Your personal palette stays separate. Installed items work offline. Flatpak users can import the same files from their browser.
- **Drawing and text (#129).** Text comes first in Shapes. Use the pen in Draw and the highlighted arrow to return to selection. Existing strokes keep their settings. Wrapped paragraphs with mixed sizes keep their full line heights inside, above and below shapes, including image export. Enlarge the shape if its text area is full.
- **Handwriting.** Keep separate strokes of a word in one movable element. Choose New element to start the next word. Undo one stroke at a time. Cut out part of a line or erase entire strokes. The highlighter has its own translucent ink. With a mouse or finger, the pressure brush responds to speed and the tilt brush to direction.
- **Keyboard shortcuts.** Press F1 in the project library, Marketplace or editor. Edit the active page from its toolbar and tabs. Text fields keep native undo, including while Studio saves in the background.
- **Workspace (#130, #131).** Interface palettes, including personal designs, tint the workspace and grid without changing the drawing or export. The category list scrolls independently of its Close button.
- **Data and charts.** Import JSON Lines and NDJSON as local snapshots. Inspect chart values in the preview and optionally include expandable tables in a standalone HTML export. Only visible charts contribute plotted values. Tables are off by default.
- **HTML appearance.** Preview the light and dark versions of a palette before saving. Choose a built-in style, a personal palette or an installed Marketplace design. Only colours are shared. The drawing keeps its white background.
- **HTML navigation.** Optionally list connections below each page. Follow either end or the path and filter to labelled connections, even offline. Table titles and the index show calculated values without revealing formulas.
- **Connections.** Reuse the same ports for different connections. Add parallel routes or a return arrow between two shapes. Dropping on a shape attaches to it even when the nearest grid point is outside its outline. Only a free end snaps to the grid.
- **Network diagrams.** Choose from 27 devices, including a gateway, switch stack, IP camera, printer, power distributor and cooling unit. Connect at points on the projected device contour. Saved connector anchors retain their geometry.
- **UML.** Model classes and objects with editable tables. Connect use cases, states and deployment shapes. Use a hollow triangle on solid and dashed relationships.
- **Databases.** Import Mermaid entity relationships as editable tables with field types and primary, foreign and unique keys. Edit cardinalities and export compatible schemas back to Mermaid.
- **Diagram exchange.** Preview supported Mermaid class, flow, state and Gantt diagrams, DOT graphs and Markdown headings, then create an editable project. Export visible structure as Mermaid classes, DOT, Markdown or JSON. Gantt dates are calculated once on import.

The project format version stays unchanged. Keep editable originals and use Studio 0.4.0 or later for grouped or split strokes and new shapes. Older versions cannot open files requiring disconnected strokes or hollow triangle markers. No production release or upgrade is implied.

[Published release history](https://github.com/Koxora-Development/koxora/releases)
