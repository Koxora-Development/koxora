# Drawing, menus and web updates in Studio 0.3.1

This increment covers DIAG-026, CORE-003 and CORE-015–017. It shares the editor and portable format between desktop and web.

## Drawing

- Choose **Draw** between Shapes and Connections. Freehand pen remains available through the existing quick button and Insert menu. Choose a quick color, the color picker or a hex code before drawing. The width slider, number field and preview refer to the next stroke. Selected strokes retain their original style. Pressure increases the width as you press. Tilt increases it as you lower the pen. Mouse, touch and keyboard strokes have a constant width. An input device may report a fixed pressure or zero tilt.
- Edit points on a selected stroke. Drag a handle, click between samples or choose **Insert midpoint**. The slider can select closely spaced samples. Page Up and Page Down step through them, Home and End go to the ends, arrows move by one unit and Shift by ten. Insert adds a midpoint. Delete or Backspace removes a sample while keeping at least one.
- Stroke eraser removes entire editable strokes with their labels. Drag across several to erase them in one undoable edit. Cancel with Escape or a second touch before releasing. Test locked and hidden layers, ordinary shapes, connections and a pointer leaving the canvas.
- Save, reopen, rotate, mirror, duplicate, move between projects and export a drawing. Check that the [brush profile](../architecture/project-format.md#variable-width-freehand-strokes) retains the width of every sample. Test a real pen as well as simulated pressure and tilt events.

## Browser and installed PWA

The installed service worker can wait for approval. The first install stays silent. The app checks when the tab becomes visible, when connectivity returns and hourly while visible. **Later** keeps an indicator in the toolbar. After an explicit request to reload, Studio waits for the selected worker to take control. Pending work, user interaction or a timeout prevent an automatic reload. Another tab keeps its open document. Save and reload older tabs before using a previously unopened feature offline, because activation can retire assets from the previous build. No notification permission is required.

Test with two tabs, unsaved edits, an open settings dialog, a pending keyboard stroke and an offline restart. A tab still running 0.3.0 has no update notice. After saving, close all Studio tabs and installed app windows once and reopen Studio. Clearing site storage can destroy local projects.

Web Studio links to the website’s legal notice and privacy policy directly under **Help**, on the start screen and inside projects. The Help menu stays in view on narrow screens. German uses the German pages and all other locales use English. Links open separately and send no referrer. Desktop continues to use its own update channel.

## Controls

Use **File → Settings** or the toolbar gear. Verify the opened list and resting value in Text alignment and Link type under Properties, including the installed Debian package tracked by [#123](https://github.com/Koxora-Development/koxora/issues/123). Test Escape, Tab, Home, End, typing, touch, dialog positioning, zoom, forced colors and editor shortcut isolation. Swedish and Czech must remain selectable offline at 200% interface scale.
