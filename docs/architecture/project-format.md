# Native project format specification

**Implemented v1.0.0 for Phase 2.1 review, 2026-10-21.** The Product Owner explicitly required a structured ZIP container. This specification and [ADR 0013](../adr/0013-project-storage.md) replace the rejected, never-released JSON draft. Acceptance and merge remain pending. The executable schema is `packages/project/src/schema.ts`, with public types in `types.ts`; no separate JSON Schema dialect is claimed.

## Container and archive layout

A `.koxora` file is a ZIP32 archive of UTF-8 JSON and binary resources. Browser downloads use `application/zip`; no vendor MIME registration is claimed. Required indexes exist even when empty.

```text
manifest.json
documents/index.json
documents/<document-uuid>.json
datasets/index.json
datasets/<dataset-uuid>.json
assets/index.json
assets/<sha256>
themes/index.json
themes/<theme-uuid>.json
templates/index.json
templates/<template-uuid>.json
previews/index.json
previews/<preview-uuid>
extensions/<owner-namespace>/<optional-resource>
```

Manifest fields: `format: "koxora-project"`, independent `formatVersion` and `schemaVersion`, `minReaderVersion`, `minSchemaReaderVersion`, `projectId`, `title`, `createdAt`, `updatedAt`, `locale`, `direction`, `requiredFeatures`, the six `<collection>Index` paths, `resources`, and `extensions`. Initial versions are `1.0.0`. Dates are canonical UTC ISO strings with milliseconds. Locale is a valid BCP 47 tag, independent of UI language; direction is `auto`, `ltr`, or `rtl`.

Each resource descriptor has `size` (uncompressed bytes), lowercase hex `sha256`, `mediaType`, `required`, and `extensions`. Every file except the manifest itself must have exactly one descriptor. Missing files, extra unlisted files, hash/size mismatches, and a recursive manifest descriptor fail import. Hashes detect corruption; they do not authenticate the author. Core JSON entry hashes are regenerated after edits. Optional opaque files retain their exact bytes and descriptor metadata. Empty directory entries carry no project semantics and are omitted on export.

Indexes have `schemaVersion`, `items`, and `extensions`. Each item has a unique `id`, canonical `path`, and `extensions`, plus optional future fields. Assets and previews store their complete descriptors in the index. Other indexes point to individual JSON records. Two asset identities may share the same content-addressed blob. Asset filenames omit a guessed extension; their media type is explicit. This refines the original illustrative `<hash>.<extension>` layout without changing its content-addressing intent.

## Domain schema

All entities with IDs use canonical lowercase UUIDs, versions 1–8 and RFC variant. The factory creates UUID v4 through an injected generator. IDs are globally unique within the modeled project, including template contents, dataset fields, styles and actions. References are checked by type and scope, not merely by UUID spelling. A copy import changes only the project ID; opaque embedded references to the original project cannot safely be rewritten automatically.

| Structure | Validated v1 fields and semantics |
| --- | --- |
| Document | `id`, `schemaVersion`, `type`, `title`, `locale`, nonempty `pages`, `styles`, `domainModels`, `actions`, `animations`, `extensions` |
| Page | `id`, `title`, positive `size.width/height`, `viewport.x/y/zoom`, nonempty `layers`, `nodes`, `connections`, `relationships`, `layout`, `presentation`, `extensions` |
| Layer | `id`, `title`, booleans `visible/locked`, optional same-page `parentId`; acyclic hierarchy |
| Node/shape | `id`, `kind`, same-page `layerId`, `geometry.x/y/width/height/rotation`, `content`, `metadata`, optional `styleId`, `assetIds`, `dataBindings`, `extensions` |
| Connection | `id`, same-page node `sourceId/targetId`, same-page `layerId`, `relationType`, numeric `waypoints`, optional `styleId`, `extensions` |
| Relationship | `id`, project node `sourceId/targetId`, `kind`, `metadata`, `extensions`; may span pages/documents |
| Dataset | `id`, `schemaVersion`, `title`, `fields`, `rows`, `source`, `extensions`; every row contains exactly the declared field IDs |
| Dataset field | `id`, `name`, `type` (`string`, `number`, `boolean`, `date`, `json`), boolean `nullable`, `extensions`; dates use valid `YYYY-MM-DD` |
| Data binding | `datasetId`, `fieldId`; field must belong to that dataset |
| Asset | `id`, `path: assets/<sha256>`, `sha256`, integer `size`, `mediaType`, `extensions`; bytes and manifest descriptor must agree |
| Style | `id`, `properties`, optional same-list `parentId`, `extensions`; acyclic inheritance |
| Theme | `id`, `schemaVersion`, `title`, `tokens`, `styles`, `extensions` |
| Template | `id`, `schemaVersion`, `title`, validated `document`, `extensions` |
| Preview | Asset descriptor plus existing `documentId`, `path: previews/<id>`, and image media type |
| Action | `id`, node `targetId`, `trigger` (`click`, `hover`, `focus`), allowlisted `operation`, `parameters`, `extensions` |
| Animation | `id`, node `targetId`, positive `duration` in milliseconds, supported `easing`, at least two strictly ordered `keyframes` within duration, `extensions` |

Geometry uses logical document units; rotation is in degrees. Page layout/presentation, shape content and style properties are inert extensible JSON dictionaries. They provide storage for future renderers, not an implemented drawing engine. Text and embedded bytes are never interpreted as HTML or executed. No remote resource, dataset source, URL, font or plugin is loaded during import.

Actions validate operation-specific parameters: `tooltip.text`, `navigate.pageId`, `expand.nodeId`, `filter.datasetId/fieldId/value`, or `url.url`. URL schemes are limited to HTTP, HTTPS and mailto, without URL credentials. Animation easing accepts `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, `step-start`, `step-end`. Neither actions nor animations are executed in this milestone. A later interpreter must independently enforce interaction and navigation permissions.

### Diagram-specific schemas

Each domain model has `namespace`, `schemaVersion`, `required`, `references`, `data`, and `extensions`. References must exist in the project. Known v1 namespaces validate these data structures:

- `org.koxora.mindmap`: `roots` and `parents` keyed by document node IDs; roots are the exact distinct null-parent entries; parents form an acyclic forest.
- `org.koxora.flowchart`: `starts` and `ends` containing document node references.
- `org.koxora.uml`: `classifiers` with document `nodeId`, `kind`, string `attributes` and `operations`.
- `org.koxora.er`: `entities` with document `nodeId` and fields (`id`, `name`, `dataType`, `primaryKey`, `nullable`); `relations` reference document connections and declared ER fields.

These validate a storage foundation, not all semantic rules of UML or a database engine. Future engine metadata fits in namespaced extensions. An unknown namespace or unsupported model major version is retained opaquely when optional and rejected when required. Its declared references still validate.

## Compatibility and preservation

Container, core schema, indexed component schemas and domain model schemas are independent of application versions. Readers accept major version 1 with additive minor/patch versions only when the manifest's minimum container and schema readers are no higher than `1.0.0`. Unsupported major versions, unknown required features or unknown required resources fail safely. The UI keeps the active project and source file untouched.

The initial core required feature labels are `documents`, `pages`, `nodes`, `connections`, `layers`, `relationships`, `datasets`, `assets`, `styles`, `themes`, `templates`, `actions`, `animations`, `previews`. Additional supported authoring profiles declare their own required labels in the sections below and linked development contracts, including `connection-ports-v1` for normalized anchors and junctions. Unsupported semantics must be declared required by writers; unknown optional fields must not redefine existing fields.

Every extensible record retains additional JSON fields. Extension keys use lowercase reverse-domain namespaces such as `org.example.plugin`; namespace ownership is not authenticated. Opaque plugin resources must be listed in the manifest with `required: false`. Unknown fields in indexes and resource descriptors also survive. A known field with an invalid value is rejected rather than reinterpreted as an extension.

Serialization sorts JSON object keys and archive paths, preserves array order, uses two-space JSON plus a newline, and emits STORE entries with fixed DOS timestamps (1980-01-01). Repeated exports of unchanged data are byte-identical. Imports accept STORE and raw DEFLATE, including data descriptors. Re-exporting compressed input changes compression, ZIP metadata, JSON formatting and hashes of normalized JSON; semantic values and opaque resource bytes remain intact. Finite binary64 numbers are supported, with safe integers only; high-precision values should be strings. Negative zero normalizes to zero.

## Migration

Normal file import accepts ZIP only. `importLegacyJson` is the explicit migration entry point for this PR's unreleased JSON draft. The migration preserves project/page/node/connection IDs, derives deterministic document/layer UUIDs, supplies required geometry/layout defaults, and retains the complete original parsed project in `org.koxora.legacy-source`. Local snapshots from the draft are detected and migrated in memory; the next save retains the original snapshot bytes as its previous value.

`migrate` operates on copies through explicit exact `from`/`to` steps, rejects missing or cyclic routes, and propagates errors. The caller validates the final target schema before persistence. No invented historical ZIP version is accepted, and no downgrade exporter silently drops data. New container/schema migrations must add real source/target fixtures and explicit validation before they are registered. `legacy-json-v1.json` and `migrated-json-v1.koxora` form the minimal migration pair; `legacy-rich-v1.json` and `migrated-rich-v1.koxora` also preserve a populated graph and unknown source metadata.

## Security and resource limits

The archive parser preflights the central directory and every local header before inflation. It rejects encryption, ZIP64, multiple disks, unsupported methods, links/devices, alternate-name extra fields, mismatched headers, overlap/hidden bytes, unsafe paths, duplicate/case-alias names, bad CRCs and size inconsistencies. Names are portable ASCII paths of at most 240 characters; Unicode belongs in JSON content, not generated archive paths. No entry is extracted to the filesystem. Streaming DEFLATE checks actual output against advertised and configured bounds, even when headers lie.

JSON rejects duplicate keys (including escaped aliases), unsafe prototype keys, malformed UTF-8, non-JSON runtime values, excessive nesting, invalid references and unsupported required semantics. Index identities are checked before parsing referenced payloads to prevent repeat-reference amplification. Hierarchy checks visit each parent chain only once.

| Default limit | Value | Reason |
| --- | --- | --- |
| Archive bytes | 64 MiB | Portable whole-file browser/desktop exchange; bounds file-input and native IPC allocation |
| Total expanded bytes | 64 MiB | Compressed input must not exceed the same document-data budget |
| Per-entry expanded bytes | 32 MiB | Prevents one binary object consuming the full project budget |
| Per-JSON entry bytes | 8 MiB | JSON objects/strings use substantially more heap than their UTF-8 bytes |
| Archive entries | 4,096 | Bounds headers, resource-table work and hash operations |
| Compression ratio | 200:1 | Rejects extreme compression amplification before inflation; configurable for trusted legitimate data |
| JSON depth | 64 | Bounds recursive schema and canonicalization work |
| Aggregate runtime JSON values | 1,000,000 | Bounds object graph complexity independently of file size |

These are explicit implementation budgets, not on-disk schema maxima or measured renderer capacity. Peak memory includes input bytes, inflated buffers, JSON objects, generated output, base64 snapshots and the previous save; it can be several times the archive limit. `ResourceLimits` options on import/export permit host-selected budgets; the application uses defaults. Rejecting a large project leaves its source intact. ZIP32 field bounds remain mandatory regardless of host configuration. Parsing currently runs on the calling thread; worker parsing and streaming persistence are future performance work. The native snapshot envelope is capped at 256 MiB to hold two base64-encoded 64 MiB archives plus metadata; an oversized recovery envelope fails without deleting its source.

## Verification and deferred features

`complete-v1.koxora` includes multiple documents/pages, every known domain model, a dataset/binding, PNG bytes, theme, template, preview, actions, animation, Unicode/RTL metadata and opaque future data. Unit and browser tests cover deterministic round trips, corruption, references, versions, migrations, limits and failure retention. See [project storage](../development/project-storage.md) for actual results and manual acceptance.

Interactive editors, rendering fidelity across export formats, CRDT logs, cloud integration, archive encryption, external asset licensing and a MIME registration remain separate decisions. They do not weaken the implemented container's preservation contract.

## Phase 2.2 portable view settings

[ADR 0014](../adr/0014-interactive-canvas.md) proposes the existing page viewport as a world-center camera: `screen = (world - {x,y}) * zoom + viewportSize / 2`, using CSS pixels. This defines previously unspecified semantics without changing ZIP/schema version 1.0.0. The optional `page.presentation["org.koxora.canvas"]` object contains `version: 1`, `visible`, `snap`, and `spacing` (1–1024 world units). Optional `manifest.extensions["org.koxora.workspace"]` contains `version: 1`, `documentId`, and `pageId`. Unknown sibling/subfields are retained; newer namespaces are never overwritten. Old files use default grid/view selection without mutation until an explicit change. Device pixel ratio, viewport dimensions, theme, language and expanded-window state are not stored in these fields. See the ADR for bounded display and invalid optional-field handling.

## Phase 2.3 basic diagram presentation

[ADR 0015](../adr/0015-shapes-text-connections.md) defines optional version-1 `org.koxora.element` and `org.koxora.connection` extension namespaces for basic appearance, text/edge labels, routing, arrowheads and local cardinal/automatic anchors. Existing node geometry/content, page layers, connection endpoints and styles remain authoritative; ZIP and schema versions remain 1.0.0. Label-only edits preserve unsupported style values, unknown fields, assets and unrelated domain models. Newer namespaces and unsupported connection payloads remain read-only rather than being silently normalized. An explicit routing-type change replaces the connection's retained waypoints. See the ADR for exact bounds and preservation rules.

## Phase 2.4 standalone lines and interactive editing

[ADR 0016](../adr/0016-interactive-editing-history.md) adds trusted node kinds `line` and `arrow`, using existing rotated geometry for a local horizontal segment. Optional `node.extensions["org.koxora.line"]` contains `version: 1`, `startArrow` and `endArrow` booleans. Drawing lines need no graph endpoints; semantic connections retain their existing endpoint identities. Older readers preserve the new kinds as unsupported previews; newer or invalid options are read-only. ZIP/schema versions remain 1.0.0. Selection, clipboard, gesture drafts and command history are session state, never serialized. Renaming only changes the manifest title/update time. Unknown compatible fields and binary resources retain the existing preservation contract.


### Phase 2.4 appearance and explicit ports

Line/Arrow interactions also create existing semantic connections with `org.koxora.connection` version 1, `arrow: false/true`, and explicit `sourceAnchor`/`targetAnchor` values `north`, `east`, `south`, `west` or `auto`. Cardinal anchors are local to the endpoint shape and follow its rotation, translation and resizing. UI port markers and draft previews do not enter the archive.

The existing element/connection `style` dictionary and shared style properties accept additive `fontFamily` tokens `sans`/`serif`/`mono`, `fontWeight` 400/700, `fontStyle` `normal`/`italic`, and `textDecoration` `none`/`underline`. Defaults are sans/400/normal/none. Fonts resolve only to trusted local fallback stacks; arbitrary imported CSS is never rendered. Size 8–96, text color, alignment and multiline text remain supported. These fields style the whole label, without a rich-text run model. Older readers preserve additive properties; unknown values survive unrelated edits. ZIP and schema remain 1.0.0. See ADR 0016 for history and inheritance behavior.

Symbol labels can use the optional appearance property `labelPosition` with `above`, `center` or `below`. Missing or unrecognized values render as `center`. Older readers render the centered label and preserve the optional property. The label remains part of its node with the existing rich-text and style data.

Isometric symbols can use the optional appearance property `deviceStyle` with `color` or `outline`. Missing or unrecognized values use the existing fill-driven rendering. Outline suppresses the colored surfaces while preserving the node kind, contour and stored fill. Older readers preserve the optional property and use the stored colors.

## Phase 2.5 workbook and rich text

[ADR 0018](../adr/0018-workbook-rich-text.md) retains the existing document/page arrays, UUIDs and per-page views. Navigator page/document order is array order. No ZIP or core-schema migration is required.

Optional node/connection extension `org.koxora.rich-text` version 1 contains `paragraphs`, each with `align` and `runs` of literal `text` and safe style overrides. The existing plain-text label is an exact newline-joined projection. Rich data never contains executable HTML, CSS declarations, URLs or ProseMirror runtime state. Unknown versions/fields and projection mismatches remain preserved and read-only. The trusted font-token catalog expands additively to 20 local family preferences; no font is fetched or embedded. See the ADR for bounds, older-reader behavior and exact fields.

Phase 2.5 feedback adds optional `org.koxora.freehand` normalized sample arrays on `freehand` nodes and `org.koxora.stacking` ordered UUIDs on pages. Text colors add the inert `auto` token. See ADR 0018 for bounds, validation, legacy rendering, identity remapping and history. No HTML, pressure device data or editor backdrop styles enter the portable format. Local project Trash is persistence-envelope metadata and is not exported.

## Phase 2.6 link interpretation

Studio authors a single explicit-click URL or page action per node using the existing action schema. Semantic connectors carry optional `extensions["org.koxora.link"]` with exactly `version: 1`, `type: "url"` and `url`, or `version: 1`, `type: "page"` and `pageId`. Older readers preserve but do not execute or enforce this extension; newer readers resolve the page UUID at activation and offer explicit relinking if missing. Unknown link payloads remain inert and preserved. This does not widen v1 `action.targetId`, introduce cross-project identities or change the schema version. The [interactive-links specification](../development/interactive-links.md) defines validation, copying, deletion, history and compatibility limits.

## Optional project and element link extension (2026-11-09)

The remaining Issue #24 milestone adds optional `org.koxora.link` version 2 on node/connection extensions for `{type:"element",pageId,elementId}` or `{type:"project",projectId,pageId?,elementId?}`. Every ID is a canonical UUID; `elementId` requires `pageId`. No paths, credentials, automatic searches or embedded access grants are part of this contract. The extension is inert in older readers and unknown versions/types/fields remain unsupported and preserved. Existing node URL/page actions and connector version 1 retain their format. Coexisting native link actions and node extensions are ambiguous. This is an additive optional extension, not a required core-schema bump.

Explicit conversion/removal retains nonempty opaque legacy-action metadata in inert `org.koxora.link-source` version 1 (`action`, `previous`); that backup never executes. Page duplication remaps known local element targets while foreign identities remain explicit; missing/deleted targets remain valid portable optional references with runtime missing-target feedback. The complete migration, authoring, navigation and acceptance contract is in [project and element navigation](../development/project-element-navigation.md). Interactive exports remain deferred.

## Rotation and reflection authoring (Issue #57)

[Element transforms](../development/element-transforms.md) add optional boolean node geometry fields `flipX` and `flipY`, applied in local axes before the existing rotation. Either field requires `node-reflection-v1` in `manifest.requiredFeatures`; absent fields mean no reflection. Existing width/height invariants and ZIP/schema versions remain unchanged. Existing projects need no migration. Older readers reject the unknown required feature without rewriting the original archive, rather than silently displaying reflected content incorrectly. The required-feature declaration remains conservative through undo and subsequent edits; removing a mirror is not a legacy downgrade. Glyphs are not reflected, semantic anchors follow the transformed geometry, and explicit connection waypoints remain in world coordinates. See the linked contract for exact interpretation and acceptance.

## Element text regions and table cells (2026-11-14)

The node extension `org.koxora.text-regions` adds version-1 structured text regions without changing ZIP/schema versions. A container stores `{version:1,type:"container",title:string}`; its body remains in the existing `content.text` and optional `org.koxora.rich-text` fields. A table stores `{version:1,type:"table",cells:string[][],headerRow:boolean}`. The payload type matches the node kind. Container titles are limited to 4,096 characters. Tables have 1–20 rows and 1–12 columns, form a nonempty rectangular matrix, and allow at most 1,024 characters per cell and 32,768 across all cells.

Every present payload requires `element-text-regions-v1` in `manifest.requiredFeatures`; this label is now supported alongside the existing feature labels. An older reader rejects the unknown required feature safely rather than silently losing the regions. The declaration remains conservative through undo and deletion. Supported version-1 payloads are validated strictly, while future positive integer versions under the known marker remain opaque and read-only. Compatible optional fields survive updates. Unknown required feature labels retain the existing rejection behavior.

Cells are the table's source of truth. Its `content.text` is a trimmed tab/newline fallback summary capped at 4,096 characters, not an independent editable label. Global table rich text is unsupported for authoring to avoid conflicting sources. A preexisting foreign `table` node without this payload remains valid opaque content and read-only, rather than being reinterpreted as the new profile. Existing container bodies are not migrated into titles. The [text-region implementation guide](../development/element-text-regions.md) documents authoring, compatibility, history and acceptance cases.

### Rich regions and merged cells

The follow-up keeps the text-region payload at version 1 and adds optional container `titleRichText`, table `cellRichText`, and table `merges` fields. The first two use the shared version-1 paragraph/run contract described above. `title` and each entry in `cells` remain exact plain-text projections of their corresponding rich value. `cellRichText`, when present, has the same dimensions as `cells` and uses `null` for cells without their own rich value. Table rich text remains per cell; it does not introduce a global table label.

Each merge is `{row,column,rowSpan,columnSpan}` with zero-based safe integer coordinates, positive spans and an area of at least two cells. Rectangles stay within the table and cannot overlap. The top-left cell owns the merged text; every covered cell has an empty plain string and, when a rich matrix exists, a `null` rich entry. This prevents hidden conflicting cell contents. Selection normalization includes whole preexisting spans. Merging combines nonempty cell paragraphs in row-major order while retaining their rich runs; it fails without changing the source if the resulting anchor exceeds the 1,024-character cell budget. Splitting removes the span and keeps all combined content in its anchor. A merge may cross the header boundary; its anchor row determines header styling. Resizing clips surviving spans to the new dimensions and removes one-cell span metadata while preserving surviving anchors. Compatible sibling JSON remains intact through these operations.

Any of the three advanced fields requires **both** `element-text-regions-v1` and `advanced-text-regions-v1` in `manifest.requiredFeatures`, including an empty merge list or an all-null rich matrix. Earlier text-region readers do not recognize the second label and reject safely rather than flattening styles or merged geometry. Writers retain required-feature declarations conservatively through history and later edits. Earlier plain version-1 regions remain supported without a forced conversion. The core `regionText` edit addresses a container title, container body or canonical table-cell anchor and commits one region update through the normal immutable history path. Selection, active cell, caret and canvas text-editor placement are session state and are never serialized.

## Freehand text profile

Freehand labels use the existing `content.text` and optional version-1 `org.koxora.rich-text` projection contract. Newly authored supported labels add `org.koxora.freehand-text: {version:1}` and require `freehand-text-v1` in `manifest.requiredFeatures`. A present profile belongs only to a `freehand` node and has a positive safe integer version; unsupported future versions are retained and made read-only by the editor. Required-feature declarations remain conservative through history and later edits. Previously valid opaque or legacy Freehand content without the profile remains accepted and preserved. The normalized stroke samples in `org.koxora.freehand` remain independent of the label.

## Floating connection endpoints

A connection stores exactly one representation per side: either `sourceId` or `sourcePoint`, and either `targetId` or `targetPoint`. IDs reference nodes on the same page. Each point contains finite `x` and `y` coordinates bounded to ±1,000,000,000; an ID and point cannot coexist on one side. A floating endpoint requires `floating-connection-endpoints-v1` in `manifest.requiredFeatures`. Both sides may float, and no hidden placeholder node is required. Existing connections with both node references retain their established representation.

Version-1 `org.koxora.connection` adds optional `startArrow`; the established `arrow` field still controls the target arrowhead. Enabling `startArrow` also requires `floating-connection-endpoints-v1` so earlier readers cannot omit it silently. An absent start flag means no source arrowhead. Endpoint updates replace only the selected side while retaining the remaining connection data. Duplication remaps attached node IDs and offsets floating points; page copies remap only IDs that exist. Editor validation continues to reject protected endpoints and invalid/degenerate authoring operations without rewriting their source data.

Live editing changes command timing rather than the file format. The explicit field/session grouping token used for bounded history is transient command metadata, not serialized project data. Valid edits still use immutable commands and normal persistence; incomplete UI input, caret/selection, editor placement and context-menu state remain outside the archive.


## Normalized connection ports and junctions (2026-11-17)

The [connection ports and junctions contract](../development/connection-ports-junctions.md) extends version-1 `org.koxora.connection` so `sourceAnchor` and `targetAnchor` accept either the existing `auto`/`north`/`east`/`south`/`west` strings or a normalized `{x:number,y:number}` object. Both numbers are finite and within `[0,1]`; the exact center `{x:0.5,y:0.5}` is invalid. For example, `sourceAnchor: {x:1,y:0.25}` defines a noncardinal direction from the element's center, projected onto its visible contour. The local direction scales with width/height, then follows local reflection before rotation. Candidate-port density is an editing affordance and does not change a stored anchor when an element is resized.

Any normalized anchor in the supported version-1 profile requires `connection-ports-v1` in `manifest.requiredFeatures`. A node of kind `junction` requires the same feature independently of whether it already has connections. Junctions use the ordinary node identity/geometry and pairwise connection model. All attached edges resolve to the junction's exact center using the legacy `auto` anchor; they do not need an otherwise invalid normalized center. There is no implicit hyperedge or automatic split of a preexisting edge. ZIP and core-schema versions remain unchanged.

Existing string anchors retain their meaning and are not rewritten merely by reading or ordinary editing. Known malformed normalized coordinates are rejected rather than converted to `auto`. Unsupported future connection extension versions, including version 2, remain opaque and read-only; their anchor-looking fields are not reinterpreted as version 1. Unknown sibling data survives, required features remain conservative through history, and older readers refuse projects requiring the new feature. Native archives preserve stable identities and attachments; copy/duplicate uses the existing identity-remapping rules for every included junction and branch.

## Visual swimlanes

The [swimlane editor](../development/swimlanes.md) adds `swimlane-horizontal` and `swimlane-vertical` node kinds. Both store their heading as ordinary node text and use the existing geometry and appearance fields. The renderer puts the band behind other elements within its own layer. A step's position determines containment, and ordinary connections retain their endpoint IDs.

Either lane kind requires `swimlanes-v1` in `manifest.requiredFeatures`, including when it occurs in an embedded template document. ZIP and schema version numbers remain at 1.0.0. Older readers reject the unknown required profile. Subsequent edits retain the marker, and projects with no lane data can use their existing features.

## Dataset charts

A `data-chart` node stores a nonblank title of up to 4,096 16-bit code units as `content.text`. Its `org.koxora.chart` extension version 1 stores `type` (`column` or `line`) and `palette` (`studio`, `ocean` or `warm`). Its two `dataBindings` entries identify the category field first and the numeric value field second. Both entries refer to distinct fields of the same project dataset. The category field can be a string, boolean, date or number. The chart resolves rows from the referenced project dataset as it renders.

The profile requires `data-charts-v1` in `manifest.requiredFeatures`, including for charts in embedded template documents. Older readers reject the unknown required feature. Future positive integer profile versions under the supported marker are preserved as read-only data, with the general project reference rules still applying. See [dataset charts](../development/data-charts.md) for authoring and display limits.

Area and pie charts store `type` as `area` or `pie` under version 2 of `org.koxora.chart`. They require both `data-charts-v1` and `data-chart-types-v2` in `manifest.requiredFeatures`. The palette, title and ordered scalar category and numeric value bindings have the same format as version 1. Column and line charts use version 1. Unrecognized version-2 profiles remain opaque and read-only. Typed cell edits update values in the existing dataset rows while retaining dataset and field IDs.

Scatter plots and histograms use version 3 of `org.koxora.chart` and require `data-charts-v1` and `data-chart-types-v3`. A `scatter` chart stores two distinct numeric bindings from the same dataset in X/Y order. A `histogram` chart stores one numeric sample binding. Numeric points and bin counts are calculated from the saved dataset when rendered. Unrecognized profile versions or version 3 types remain opaque and read-only. A project with both version 2 and version 3 charts requires both version-specific features.

Bubble and radar charts use version 4 of `org.koxora.chart` and require `data-charts-v1` and `data-chart-types-v4`, including in embedded templates. A `bubble` chart stores three distinct numeric bindings in X/Y/size order. A `radar` chart stores three to six distinct numeric bindings in displayed axis order. Each chart references one dataset. The stored profiles retain the palette and title contract and derive displayed values and row numbers from the dataset. Readers that predate `data-chart-types-v4` reject archives requiring it. Current readers preserve unrecognized type/version combinations as opaque data.

The box plot preview uses version 5 of `org.koxora.chart` with `type` set to `box`, the existing palette and title contract and exactly one numeric binding. Documents and embedded templates require `data-charts-v1` and `data-chart-types-v5`. The reader derives the five-number summary from the current dataset. Earlier readers reject this required feature. Required features are retained conservatively across undo and later changes of chart type. A [Markdown pipe table](../development/data-charts.md#import-a-markdown-table) alone uses the existing TSV snapshot format.

## Manual connection paths

Authoring two bends on a straight or orthogonal connection stores two absolute points in the existing `waypoints` array. The visible path follows those segments. Empty waypoints use automatic routing. Endpoint edits preserve manual points. Changing the route type or choosing **Reset path** clears the controls.

An explicitly shaped cubic Bézier requires `connection-curves-v1` in the manifest and `cubicControls: true` in version 1 of `org.koxora.connection`. Routing must be `curved` with exactly two finite waypoints inside the endpoint coordinate limit. The point order is source control, then target control. The label uses the midpoint at parameter 0.5. Readers without this feature reject the project. Without the flag, nonempty waypoints always retain their previous polyline meaning, even on an imported connection with a curved routing preference. The editor keeps unsupported waypoint data without offering destructive handle edits. This adds no ZIP or schema version.

Select one editable connection to drag its round handles. Square handles still attach or detach endpoints. The Format panel also accepts coordinates. A drag previews locally and commits one undoable command on release. The rectangle selection tests the actual route, including cubic subdivision, hit stroke at the current zoom and visible text runs. Independent straight Line and Arrow drawing objects keep their endpoint editing model.

## Variable-width freehand strokes

A pressure or tilt stroke keeps the existing normalized `org.koxora.freehand` centerline and requires `freehand-brushes-v1`. Its `org.koxora.brush` extension contains exactly `version: 1`, `brush` (either `pressure` or `tilt`) and `widths`. Each of the 1–8,192 samples has one finite width multiplier in the closed interval [0.1, 1]. The outline uses the node’s editable stroke width as its maximum. The project stores no hardware identity or raw device events. Readers validate the required feature and sample count before use, including during transfers.

Point edits preserve the node, label, style references, metadata and unrelated extension fields. They fit a new bounding box in the original axes and rotate and reflect the new center around the old pivot. Removing a sample also removes its width. Inserting a sample interpolates the adjacent widths. A one-point stroke is valid. Deleting its last point requires an explicit whole-stroke operation. Ordinary pen strokes keep their existing format.

### Disconnected freehand strokes

Studio 0.4.0 can store several pen lifts in one freehand node. The optional `org.koxora.freehand-parts` extension requires `freehand-parts-v1` in the manifest. Version 1 has exactly two fields, `version` and `starts`. The latter is a nonempty, strictly increasing array of zero-based integers greater than zero and smaller than the sample count. Sample zero always begins a path. Each listed index starts a new path, including a one-point dot. For example, `{"version":1,"starts":[3,7]}` separates samples 0–2, 3–6 and 7 onward. All parts share a transform, width, colour and optional brush profile. The 8,192-sample limit covers the entire element.

Single paths still use the original encoding. Older readers reject the unknown required feature before rendering. Erasing fits surviving pieces in the original axes and interpolates widths at cut boundaries. Moving or resizing keeps the breaks. Undo of the operation introducing the feature restores the previous feature list. No raw pressure, tilt, speed or hardware identity is saved.

## Physical network ports

The optional version-1 `org.koxora.network` extension on nodes and connections requires `network-ports-v1` in the manifest. The [network profile](../development/network-properties.md) defines field types, limits, page-code projection and examples. Devices own a local port namespace. A cable resolves each optional socket ID through its existing endpoint node, independently of `connection-ports-v1` contour anchors. Writers must preserve unrelated extensions and reject unresolved references, malformed profiles and unrecognized fields or versions. Readers lacking the required feature reject the project before editing. Files without these profiles require no migration. The ZIP format and schema version stay unchanged. A feature label may remain after deletion, as with other authoring profiles.
