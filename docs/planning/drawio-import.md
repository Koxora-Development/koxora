# Editable draw.io import risk and acceptance plan

[Issue #20](https://github.com/Koxora-Development/koxora/issues/20) now has a [development preview](../development/drawio.md) for local conversion, review and native editing. The following acceptance plan remains the reference for outstanding fidelity, resource and platform checks.

## Existing capabilities and remaining review

Relevant requirements include CORE-002 through CORE-010, CORE-014, CORE-015, CORE-017, IO-001, IO-015, IO-016 and IO-017.

| Existing code | Reuse or evaluate | Gap |
| --- | --- | --- |
| `packages/editor-core/src/diagram-text.ts` and the workbook model | Local conversion, project validation and editable pages | draw.io requires source geometry, styles, hierarchy and page order. Text diagram layout would move authored objects. |
| `packages/editor-core/src/spreadsheet-archive.ts` and `packages/project/src/zip.ts` | Rejection of DTDs, bounded decoding, error handling | Spreadsheet XML expects particular roots and namespaces. Compressed diagram text uses raw DEFLATE without a ZIP directory. A worker needs a compatible parser with resource limits. |
| `packages/studio/src/artwork-import.ts` and `packages/project/src/artwork.ts` | Safe static vector primitives and image checks for approved assets | An inserted image remains one graphic. Extraction of embedded source must precede any image conversion that discards metadata. |
| `packages/project/src/validation.ts` and `packages/persistence` | Final archive budgets, reference checks, revision checks and recovery | Validate an isolated candidate before confirmation. Define a per-page report and a policy for retaining unsupported content. |

## Proposed order of investigation

1. Start with a new project from a local `.drawio` or XML file. Identify the root from content. Accept mxfile pages containing literal mxGraphModel elements or supported compressed text. Test bare mxGraphModel separately. For compressed pages, validate Base64, stream raw DEFLATE within a shared budget, then decode the URI component once and validate XML again. Reject malformed or ambiguous encodings. Preserve page titles and ordering in one document of one new project.
2. Build an intermediate page and cell index before resolving references. Allocate fresh UUIDs by source page and cell, retain the mapping during conversion and distinguish identical cell IDs on different pages. Resolve parent transforms, layer order, hidden and locked states, label offsets, waypoints, endpoints and cross-page targets in a second pass. Keep edge cells as connectors, including supported floating ends. A filled arrow shape remains a shape. Never join a missing endpoint to a nearby object.
3. Preview each page and list counts of exact, approximated, preserved-only and omitted objects with source page, cell ID, affected property and remedy. Count each object once by its worst outcome. Display plain localized labels and warning details. Confirm before saving, preserve current drafts and offer cancel without writing. Add insertion into an existing document separately, with explicit destination, collision tests, one undo step and a fresh revision check.
4. Evaluate SVG and PNG carriers independently against real fixtures. Extract only a recognized diagram payload from inert SVG metadata or the content attribute, or from supported PNG text chunks with validated length and checksum. Apply bounded decompression to compressed metadata too. Reject conflicting payloads and corrupt carriers. If an ordinary image lacks a source model, explain the separate artwork insertion option. Keep custom libraries and draw.io export outside this decision.

## Risk controls and stop conditions

| Risk | Required behavior and negative test |
| --- | --- |
| Active content and privacy | Reject DTDs, entity declarations and external resolution before parsing every XML layer. Keep imported content out of the live DOM. Never evaluate scripts, widgets, HTML, foreignObject, CSS or link actions. Allowlist text formatting, styles and local image types. Test remote URLs, unsafe schemes, event attributes, nested SVG and hostile labels. Capture network and navigation events during import, preview, export and reopen. Require zero source-triggered requests or execution. |
| Resource exhaustion | Set explicit ceilings before decoding for input, pages, cells, attributes, strings, XML depth, metadata, pixels, aggregate decoded bytes and processing time. Abort on the first excess, including cumulative excess across individually small pages. Test boundaries, truncation, high compression, nested encodings, cancellation and repeated imports. Keep the UI responsive and dispose of partial results. |
| Corrupt structure | Reject duplicate IDs within a page, cyclic parents, non-finite geometry and ambiguous references. Test missing endpoints, same IDs across pages, repeated titles and unsupported groups. Preserve an explicit free endpoint where representable. Report or block any other broken edge. Never silently omit a failed page. |
| Hidden loss or unsafe retention | Compare flattened group transforms and unsupported styling with references. Test unsupported fonts, stencils, links and embedded assets. Decide whether to retain inert versioned attributes, attach the original bytes with explicit consent or require the original to be kept separately. Count retained bytes against project limits and warn about sensitive hidden metadata. Never render retained source as trusted markup. |
| Overwriting work | Test cancel, concurrent destination edits, quota failure and interrupted save. Require the original file and previous project to remain unchanged, an actionable error, and any pending edits to remain recoverable. |

The current portable archive limits are 64 MiB each for archived and expanded data, 32 MiB per entry, 8 MiB per JSON entry, 4,096 entries, a compression ratio of 200, depth 64 and 1,000,000 JSON values. These limits apply to the converted project. Choose stricter independent parser and worker budgets using measured peak memory and boundary tests. Review the parser's provenance, license, browser and desktop support, cancellation and maintenance before adding a dependency.

## Acceptance evidence

- Use author-owned or licensed fixtures with an expected page and cell inventory and reference renders. Include single and multi-page files, mixed compressed and literal pages, bare XML, Unicode and right-to-left labels, nested and locked layers, groups, rotated nodes, style variations, embedded images, attached and free edges, and each image carrier both with and without source. Keep malformed cases separate.
- Compare every page title and position, editable node and connector count, endpoint UUID, layer state, label text and asset hash. Require all supported references to resolve, every fixture object to be accounted for and every known difference to appear in the report. Record coordinate deviations and visual differences at fixed fonts, viewport and scale. Agree on tolerances before scoring. Inspect text clipping and routing visually even when counts match.
- Offline in a browser and packaged desktop Studio, select a file by keyboard, review the summary, move a node, edit text, reroute a connector and undo. Save as `.koxora`, reopen on the other platform, repeat the edits and compare against expected changes. Verify preserved source stays inert and optional unknown extensions survive. Test English and German wording, screen reader announcements, keyboard focus and the locale catalog checks.
- Publish a support matrix by carrier and feature in the review, with fixture counts, conversion reports, measured time and memory, discrepancies and untested platforms. Decide separately on the supported shape subset, retention policy, safe limits, accepted visual tolerances and whether existing-project insertion or image carriers meet the same bar. Unresolved data loss or unsafe parsing blocks acceptance.

Consult the [draw.io file format](https://github.com/jgraph/drawio/wiki/File-Format), [save formats](https://www.drawio.com/docs/manual/editor/save-file-formats/) and [XML export options](https://www.drawio.com/docs/manual/export/export-to-xml/) when assembling reference fixtures.
