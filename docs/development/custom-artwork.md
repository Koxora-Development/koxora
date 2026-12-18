# Local images and custom SVG shapes

Choose **Insert → Image…** for a still PNG, JPEG or WebP file, or **Insert → Custom SVG shape…** for a local vector drawing. Studio places the artwork at the center of the current view on the selected editable layer. Move, resize, rotate, mirror, connect, duplicate and label it like a rectangle. For SVG artwork, **Fill** recolors the filled areas. **No fill** restores the original colors. Individual paths stay together as one object.

## Connecting custom shapes

Choose **Connections** and pick a highlighted point on the drawing. Studio adapts the number and position of points to the shape and its size. An imported arrow is a graphic. Only a connector tracks two endpoints. Raster images offer points on their frame.

For SVGs, Studio traces the validated primitives inside the viewBox, including transforms, and uses the outermost intersection in the chosen direction. A direction that misses a disconnected drawing snaps to a nearby segment. The saved local direction survives resizing, rotation and reflection. Automatic endpoints, selection controls, drag previews and exports use the same geometry. You can still select a drawing by its rectangular frame.

Curves are approximated with short segments. Stroke positions follow the path centerline. The calculation does not simulate stroke thickness, joins or every overlapping fill. An empty drawing or one that exceeds the budget of 8,192 sampled points or segments falls back to its placement frame. Simplify very detailed paths before importing if you need precise connections.

## Storage and compatibility

Studio checks dimensions before decoding a raster file. The source and normalized PNG must each fit in 8 MiB. The maximum dimensions are 4096 pixels per side and 8,388,608 pixels in total. Decoding and re-encoding pixels removes source metadata. Animated PNG and WebP files are unsupported.

Use a UTF-8 SVG with a viewBox or numeric dimensions, up to 128 KiB and 256 primitives. The importer accepts paths, rectangles, circles, ellipses, lines, polygons, polylines, groups, simple transforms and solid paint attributes. Convert lettering to paths and inline any paint attributes before import. Scripts, links, images, event handlers, style sheets, filters, gradients, embedded documents and external references are unsupported. Studio builds a new drawing from validated primitives and discards the original XML. The normalized drawing must also fit in 128 KiB. Group opacity is applied to individual parts, which may affect overlapping shapes.

The portable project declares `local-artwork-v1` so older readers reject diagrams they cannot display. Each marked rectangle references one content-addressed PNG or validated vector JSON asset. Duplicate insertions can share the asset. A page may use up to 33,554,432 distinct raster pixels and 8,192 vector parts across 4 MiB of vector data. Normal project and export size limits still apply. The image data stays on this device until you share a project or export.

Studio checks PNG chunk checksums and ordering, compressed pixels and scanline sizes. It rejects incomplete SVG path commands. SVG and HTML exports include the vector primitives and inline PNGs. PDF export rasterizes pages containing PNGs.

## Removing artwork

Studio marks each new imported asset with `org.koxora.managed-artwork` version `1`. After you delete the last use of that artwork, new local saves and downloaded projects omit its bytes and index entry. Moving a page or document copies the artwork to the destination and applies the same cleanup to the source. A copy still used on another page or in an embedded template stays available.

Undo and redo retain the data in memory while you edit. Earlier backups, recovery versions and exported files can still contain it. Studio preserves existing attachments reused on import, unmarked artwork, files with additional metadata, and artwork referenced by other project data. Check those separately before sharing a sensitive project.

## Verification

Run the focused tests in `packages/editor-core/src/artwork.test.ts`, `packages/editor-core/src/vector-contour.test.ts` and `tests/browser/custom-artwork.spec.ts`. Check reopening a saved project after disconnecting, moving a document to another project, and inspecting the exported image. Try SVG with a script or remote image and confirm no request occurs and the canvas is unchanged.
