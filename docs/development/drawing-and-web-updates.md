# Drawing, menus and web updates in Studio

This increment covers DIAG-026, CORE-003 and CORE-015–017. It shares the editor and portable format between desktop and web.

## Drawing

- Choose **Draw** between Shapes and Connections. In the development build, **Draw** contains the freehand pen and the **Select** arrow. The pressed state shows the active tool. Stroke settings retain an accessible group name. The Shapes ribbon starts with Text and no longer reserves a pen slot. Choose a quick color, the color picker or a hex code before drawing. The width slider, number field and preview refer to the next stroke. Selected strokes retain their original style. Pressure increases the width as you press. Tilt increases it as you lower the pen. Mouse, touch and keyboard strokes have a constant width. An input device may report a fixed pressure or zero tilt.
- Edit points on a selected stroke. Drag a handle, click between samples or choose **Insert midpoint**. The slider can select closely spaced samples. Page Up and Page Down step through them, Home and End go to the ends, arrows move by one unit and Shift by ten. Insert adds a midpoint. Delete or Backspace removes a sample while keeping at least one.
- Stroke eraser removes entire editable strokes with their labels. Drag across several to erase them in one undoable edit. Cancel with Escape or a second touch before releasing. Test locked and hidden layers, ordinary shapes, connections and a pointer leaving the canvas.
- Save, reopen, rotate, mirror, duplicate, move between projects and export a drawing. Check that the [brush profile](../architecture/project-format.md#variable-width-freehand-strokes) retains the width of every sample. Test a real pen as well as simulated pressure and tilt events.

## Browser and installed PWA

The installed service worker can wait for approval. The first install stays silent. The development build checks on startup, when the tab becomes visible, when connectivity returns and hourly while visible. **Later** keeps an indicator in the toolbar. After an explicit request to reload, Studio waits for the selected worker to take control. Pending work, user interaction or a timeout prevent an automatic reload. Another tab keeps its open document. The worker keeps the preceding build’s hashed JavaScript and CSS for tabs still on that build. Save and update those tabs before another generation is activated. No notification permission is required.

In the new build use **Help → Check for updates**. A completed network check verifies the loaded entry against the active worker. A stale page offers a reload. Offline, failed and timed-out checks allow a retry. The old v0.3.1 build can offer its existing notice but does not have the new manual command. If necessary, save and close all Studio windows once before reopening.

To exercise the transition locally, verify and unpack the published web archives, run `pnpm build`, then run `node scripts/test-web-upgrade.mjs /path/to/0.3.1 /path/to/0.3.0` with a Chromium build supporting the PWA DevTools protocol. The optional second directory checks the legacy path. The harness changes the served build at one loopback origin, installs and launches an app in a temporary profile, and reopens the saved project offline. It never writes to the public site.

Test with two tabs, unsaved edits, an open settings dialog, a pending keyboard stroke and an offline restart. A tab still running 0.3.0 has no update notice. After saving, close all Studio tabs and installed app windows once and reopen Studio. Clearing site storage can destroy local projects.

Web Studio links to the website’s legal notice and privacy policy directly under **Help**, on the start screen and inside projects. The Help menu stays in view on narrow screens. German uses the German pages and all other locales use English. Links open separately and send no referrer. Desktop continues to use its own update channel.

## Controls

Use **File → Settings** or the toolbar gear. Verify the opened list and resting value in Text alignment and Link type under Properties, including the installed Debian package tracked by [#123](https://github.com/Koxora-Development/koxora/issues/123). Test Escape, Tab, Home, End, typing, touch, dialog positioning, zoom, forced colors and editor shortcut isolation. Swedish and Czech must remain selectable offline at 200% interface scale.

## Installed Debian acceptance for [#123](https://github.com/Koxora-Development/koxora/issues/123)

On 2026-12-19 the published amd64 DEB for Studio 0.3.1 matched the release manifest and was installed in an isolated Debian 13.8 environment. The packaged application ran under Xvfb with Openbox, WebKitGTK 2.54.3, a German locale and the dark theme. The resting values were readable in the rectangle text alignment control, both container text sections and Link type. Alt+Down opened each list. Arrow keys and Enter changed the alignment from centred to right and the link type from none to external URL. The two container sections showed left and right independently. This covers the released DEB under X11. It does not establish Wayland or other package results.
