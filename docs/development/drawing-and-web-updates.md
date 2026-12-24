# Drawing, menus and web updates in Studio

This increment covers DIAG-026, CORE-003 and CORE-015–017. It shares the editor and portable format between desktop and web.

## Drawing

Choose **Draw** between Shapes and Connections. The highlighted **Select** arrow returns to selection. Pick a colour, hex value and width before drawing. The preview reflects the next mark. The highlighter keeps its own colour and width.

| Tool           | Pen                                    | Mouse and touch                                      |
| -------------- | -------------------------------------- | ---------------------------------------------------- |
| Freehand pen   | Constant width                         | Constant width                                       |
| Pressure brush | Higher pressure produces a wider mark  | Slow movements are thicker                           |
| Tilt brush     | Lowering the pen produces a wider mark | Vertical strokes are broader than horizontal strokes |
| Highlighter    | Translucent ink at 35% opacity         | Same as pen                                          |

Some devices report fixed pressure or zero tilt. Keyboard strokes have a constant width. Enter starts and ends a stroke, the arrows extend it and Shift increases the step. Escape cancels an unfinished gesture.

**Group strokes** is on by default. Write a word, including dots and accents, then move or resize it as one element. Undo removes one stroke at a time. Choose **New element** to start a separate word without changing tools. Changing tool, colour, layer or width also starts a new element. Turn grouping off for separate marks. Studio starts a new element if the next complete stroke would exceed 8,192 samples. A single overlong stroke is cancelled with a warning.

- **Eraser** cuts just the touched part of a line. Adjust the circle size in screen pixels and zoom in to work on fine details. **Stroke eraser** removes each touched stroke within an element. Each sweep is one undo step. If the last stroke carries a label, link or other payload, select and delete the element explicitly. The erasers leave shapes, connectors and locked layers alone.
- **Edit points** works on one selected element. Drag a handle, click between samples or choose **Insert midpoint**. A gap has no midpoint. Use the slider to select dense samples. Page Up and Page Down step through them. Home and End go to the ends. Arrows move by one unit and Shift by ten. Delete or Backspace removes a sample while keeping at least one.
- Older files open without conversion. A drawing with disconnected strokes needs Studio v0.4.0 or later. Make a separate copy before sharing with an older installation.
- Save, reopen, rotate, mirror, duplicate, move between projects and export a drawing. Check that the [brush profile](../architecture/project-format.md#variable-width-freehand-strokes) retains the width of every sample. Test a real pen as well as simulated pressure and tilt events.

## Browser and installed PWA

The installed service worker can wait for approval. The first install stays silent. The development build checks on startup, when the tab becomes visible, when connectivity returns and hourly while visible. **Later** keeps an indicator in the toolbar. After an explicit request to reload, Studio waits for the selected worker to take control. Pending work, user interaction or a timeout prevent an automatic reload. Another tab keeps its open document. The worker keeps the preceding build’s hashed JavaScript and CSS for tabs still on that build. Save and update those tabs before another generation is activated. No notification permission is required.

In the new build use **Help → Check for updates**. A completed network check verifies the loaded entry against the active worker. A stale page offers a reload. Offline, failed and timed-out checks allow a retry. The old v0.3.1 build can offer its existing notice but does not have the new manual command. If necessary, save and close all Studio windows once before reopening.

To exercise the transition locally, verify and unpack the published web archives, run `pnpm build`, then run `node scripts/test-web-upgrade.mjs /path/to/0.4.0` with a Chromium build supporting the PWA DevTools protocol. The first directory can also contain the verified v0.3.1 build. To check the legacy path as well, pass the v0.3.0 directory as a second argument. The harness changes the served build at one loopback origin, installs and launches an app in a temporary profile, and reopens the saved project offline. It never writes to the public site.

Test with two tabs, unsaved edits, an open settings dialog, a pending keyboard stroke and an offline restart. A tab still running 0.3.0 has no update notice. After saving, close all Studio tabs and installed app windows once and reopen Studio. Clearing site storage can destroy local projects.

Web Studio links to the website’s legal notice and privacy policy directly under **Help**, on the start screen and inside projects. The Help menu stays in view on narrow screens. German uses the German pages and all other locales use English. Links open separately and send no referrer. Desktop continues to use its own update channel.

## Controls

Use **File → Settings** or the toolbar gear. Verify the opened list and resting value in Text alignment and Link type under Properties, including the installed Debian package tracked by [#123](https://github.com/Koxora-Development/koxora/issues/123). Test Escape, Tab, Home, End, typing, touch, dialog positioning, zoom, forced colors and editor shortcut isolation. Check that all bundled languages, including Romanian and Ukrainian, remain selectable offline at 200% interface scale.

## Installed Debian acceptance for [#123](https://github.com/Koxora-Development/koxora/issues/123)

On 2026-12-19 the published amd64 DEB for Studio 0.3.1 matched the release manifest and was installed in an isolated Debian 13.8 environment. The packaged application ran under Xvfb with Openbox, WebKitGTK 2.54.3, a German locale and the dark theme. The resting values were readable in the rectangle text alignment control, both container text sections and Link type. Alt+Down opened each list. Arrow keys and Enter changed the alignment from centred to right and the link type from none to external URL. The two container sections showed left and right independently. This covers the released DEB under X11. It does not establish Wayland or other package results.
