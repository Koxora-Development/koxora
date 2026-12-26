# Find and align objects on large pages

Development for #147, building on [canvas navigation](interactive-canvas.md) and [two-way editing](diagram-text.md). The controls work offline and use the existing page, layer, camera and undo data.

## Find a device and its source

Open **Objects** in Quick access. Choose a visible layer or search across layers. The search matches words in the object label and layer name, ignoring case. Press Enter to select the first editable result, or choose it from **Diagram element**. The list omits hidden objects and connections to hidden endpoints. Locked entries cannot be selected here. The layer selector filters this list only. It never unlocks a layer or changes the insertion layer.

The viewport follows an off-screen result. On a narrow display pressing Enter in search leaves the canvas available. Choose **Show in JSON** to locate the selected item in the page editor. Use the same command again after scrolling away. The code view highlights the stable local alias and keeps keyboard focus where you invoked the command. Incomplete text retains the last valid drawing and temporarily disables canvas actions. Correct it or explicitly discard it before changing the selection.

## Navigate without editing

Toggle **Minimap** in the Objects strip. The overlay represents visible shapes by their bounds, links by paths, and the viewport and selection in the accent color. Click to center on a point. With the map focused, arrow keys move one third of the current view, Enter centers the drawing and Escape closes the map. **Fit selection** frames the current selection. Closing Objects hides the map. The overlay takes no layout space. Its visibility, query and layer filter are temporary. Camera changes follow the existing page save rules.

While moving or resizing, dashed guides indicate corresponding edges or centers within three screen pixels of another visible shape. The guides do not change positions. For exact alignment use the existing alignment controls. For multiple ordinary shapes, open **Element properties** and edit Width or Height. A blank field marked **Mixed** means the selection has different values. Leaving a valid field commits only that dimension in one undo step. Connectors and unsupported selections do not receive size controls.

## Local measurements

A Chromium sample at 1440 × 940 used the offline `tests/fixtures/large-drawing.ts` project with 400 labeled network devices. Four warm-up operations preceded 20 measurements per operation. The harness alternated native object list selections and dispatched opposite 40 px wheel deltas. It measured time from dispatch until the next animation frame observing the new canvas selection or camera. Other processes and display scheduling affect this result.

| Build              | Median pan (ms) | Median selection (ms) | Slowest selection (ms) |
| ------------------ | --------------: | --------------------: | ---------------------: |
| main, 4f8b02a      |           17.30 |                 21.80 |                  160.3 |
| Search, map closed |           17.30 |                 17.30 |                  357.6 |
| Search, map open   |           17.55 |                 17.35 |                  195.6 |

The selection outliers need more samples before drawing performance conclusions. A separate dense fixture verifies that result 1,520 can be selected and painted while respecting the 1,500-shape viewport budget. Source completion, additional diagnostics, physical input and Linux desktop WebKit caret verification remain separate checks.
