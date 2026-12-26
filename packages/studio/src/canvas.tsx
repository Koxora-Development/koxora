import { NetworkPropertiesDialog } from './network-properties-dialog';
import { NetworkLayoutDialog } from './network-layout-dialog';
import {
  DrawingNavigation,
  Minimap,
  type MinimapHandle,
} from './drawing-navigation';
import { Icon } from '@koxora/ui';
import { ZoomControls, type ZoomHandler } from './zoom-controls';
import { useAi } from './ai-context';
import { DiagramEditor } from './diagram-editor';
import { useDocks, usePaneHost } from './docks';
import { InspectorDocks, type InspectorPane } from './inspector-tabs';
import {
  diagramView,
  type PageCode,
  diagramSource,
  type DiagramChange,
  type PageCodeCommit,
} from '@koxora/editor-core';
import {
  brushFor,
  eraseSweep,
  isEraser,
  paintDrawingOverlay,
  pointCommand,
  sampleInk,
  strokeHit,
  type InkTool,
} from './drawing';
import { WorkbenchControls } from './workbench-controls';
import { NavigationContext } from './navigation-context';
import { openExternalLink } from './external-links';
import { ContextMenu } from './context-menu';
import { Submenu } from './office-menu';
import { menuAnchor, type MenuAnchor } from './menu-anchor';
import { InlineText } from './inline-text';
import { CanvasTableEditor } from './canvas-table-editor';
import { FormatSelection } from './format-selection';
import {
  automaticLayoutActions,
  isAutomaticLayoutAction,
  type AutomaticLayoutAction,
} from './automatic-layout-actions';
import {
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type ReactNode,
} from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  DATA_CHART_KIND,
  type Page,
  type Style,
  type Node,
  type Project,
} from '@koxora/project';
import {
  transformActions,
  transformedGeometry,
  rotatedGeometries,
  shapeCenter,
  isSwimlane,
  snapSwimlaneMove,
  swimlaneContents,
  type TransformAction,
  elementLink,
  unionBounds,
  normalizeCamera,
  pageLinks,
  buildScene,
  freehandGeometry,
  inkOnly,
  clippedSegment,
  visibleBounds,
  brushExtension,
  editStroke,
  type StrokeEdit,
  type StrokePoint,
  MAX_FREEHAND_POINTS,
  FREEHAND_KEY,
  ELEMENT_KEY,
  textRegionAt,
  readTextRegions,
  type TextRegionTarget,
  freehandTextBox,
  rotatePoint,
  alignedGeometries,
  hierarchyGeometries,
  flowGeometries,
  tidyGeometries,
  type StackAction,
  copyElements,
  movedGeometries,
  marqueeSelection,
  toggleSelection,
  resizeGeometry,
  lineGeometry,
  lineEndpoints,
  isDrawing,
  transformScene,
  snapPoint,
  type Geometry,
  type Bounds,
  type ResizeHandle,
  type Alignment,
  DEFAULT_CONNECTION,
  assertEditableElement,
  connectionError,
  anchorPoint,
  readConnection,
  withBends,
  validConnectionPoint,
  hasConnectionDecorations,
  resolveAppearance,
  CONNECTION_KEY,
  type Anchor,
  screenToWorld,
  pickNode,
  layerStates,
  isShapeKind,
  initialShapeExtensions,
  type EditCommand,
  fitBounds,
  pan,
  pinch,
  readCanvas,
  wheelDelta,
  zoomAt,
  type Camera,
  type CanvasState,
  type Point,
} from '@koxora/editor-core';
import { SvgRenderer } from './svg-renderer';
import { ConnectionPorts, type Port } from './connection-ports';
import { parsePortAnchor } from './port-anchor';
import {
  editingShortcut,
  helpShortcut,
  PAN_KEYS,
  ZOOM_KEYS,
} from './shortcuts';
import { DiagramTools, ElementDialog, type DiagramTool } from './diagram-tools';
import type { ShapePaletteHandle } from './shape-palette';
type Arrangement = Alignment | 'tidy' | AutomaticLayoutAction;
export type CanvasCommand =
  | 'networkLayout'
  | 'networkProperties'
  | TransformAction
  | 'selectAll'
  | 'selectLaneContents'
  | 'followLink'
  | 'delete'
  | 'duplicate'
  | 'copy'
  | 'paste'
  | 'undo'
  | 'redo'
  | 'properties'
  | 'text'
  | 'forward'
  | 'backward'
  | 'front'
  | 'back'
  | Arrangement;
export type CanvasCommandState = {
  selected: number;
  selectedNodes: number;
  selectedLane: boolean;
  selectedChart: boolean;
  canPaste: boolean;
  propertiesVisible: boolean;
  objectsVisible: boolean;
};
type LinkEndpoint =
  { id: string; anchor: Anchor } | { point: Point; anchor: Anchor };
export interface CanvasHandle {
  hasPendingInput: () => boolean;
  prepare: () => boolean;
  run: (action: CanvasCommand) => void;
  tool: (tool: DiagramTool) => void;
  browseInsert: ShapePaletteHandle['browse'];
  zoom: ZoomHandler;
  toggleProperties: () => void;
  openPane: (name: InspectorPane) => void;
  toggleObjects: () => void;
  snapshot: () => CanvasState;
  insertionLayer: () => string;
  preview: (action: Arrangement | null) => void;
}
interface Props {
  project: Project;
  initialPane: InspectorPane | null;
  onChatVisibility: (visible: boolean) => void;
  focusTarget?: { id: string; nonce: number; selectOnly?: boolean } | null;
  onTargetApplied: () => void;
  onFollowPage: (pageId: string) => boolean;
  onNavigate: () => void;
  onShowHelp: () => void;
  navigatorOpen: boolean;
  expanded: boolean;
  onExpanded: (value: boolean) => void;
  page: Page;
  styles: Style[];
  onEdit: (command: EditCommand) => boolean;
  onEditChart: (id: string) => void;
  history: { undo: number; redo: number };
  onHistory: (direction: 'undo' | 'redo') => boolean;
  documentTitle: string;
  locale: string;
  projectDetails?: ReactNode;
  onPropertyDraft: (dirty: boolean) => void;
  onSourceDraft: (dirty: boolean) => void;
  onDiagramChange: (change: DiagramChange) => boolean;
  onPageCode: PageCodeCommit;
  onImportPage: (base: PageCode, text: string) => void;
  onExportPage: (base: PageCode) => Promise<boolean>;
  onLiveCode: (session: number | null) => void;
  sessionId: number;
  sourceVersion: number;
  onCommandState: (state: CanvasCommandState) => void;
  onCommit: (state: CanvasState) => void;
  onPending: (pending: boolean) => void;
  ref?: Ref<CanvasHandle>;
}
export function Canvas({
  project,
  initialPane,
  onChatVisibility,
  focusTarget,
  onTargetApplied,
  onFollowPage,
  onNavigate,
  onShowHelp,
  navigatorOpen,
  expanded,
  onExpanded: setExpanded,
  page,
  styles,
  onEdit: commitEdit,
  onEditChart,
  history,
  onHistory,
  documentTitle,
  locale,
  onCommit,
  onPending,
  projectDetails,
  onPropertyDraft,
  onSourceDraft,
  onDiagramChange,
  onPageCode,
  onImportPage,
  onExportPage,
  onLiveCode,
  sessionId,
  sourceVersion,
  onCommandState,
  ref,
}: Props) {
  const navigation = useContext(NavigationContext);
  const highlighted = useRef<string | null>(null);
  const t = (key: MessageKey) => translate(locale, key);
  const [initial] = useState(() => readCanvas(page));
  const state = useRef<CanvasState>(initial);
  const [grid, setGrid] = useState(initial.grid);
  const [revealRequest, requestReveal] = useState(0);
  const [minimap, setMinimap] = useState(false);
  const map = useRef<MinimapHandle>(null);
  const controls = useRef<{
    move: (point: Point, relative: boolean) => void;
    frame: (onlyOutside?: boolean) => void;
    hasPendingInput: () => boolean;
    target: (id: string) => boolean;
    camera: ZoomHandler;
    settings: () => void;
    refresh: () => void;
    preview: (geometries: Record<string, Geometry> | null) => void;
    focus: () => void;
  } | null>(null);
  const palette = useRef<ShapePaletteHandle>(null);
  const focusCanvas = () => controls.current?.focus();
  const [tool, setTool] = useState<DiagramTool>('select');
  const [repeat, setRepeat] = useState(false);
  const [inkTool, setInkTool] = useState<InkTool>('pen');
  const [activePoint, setActivePoint] = useState({ id: '', index: 0 });
  const [pen, setPen] = useState({ stroke: '#7c3aed', strokeWidth: 3 });
  const [marker, setMarker] = useState({ stroke: '#facc15', strokeWidth: 18 });
  const [combine, setCombine] = useState(true);
  const [diameter, setDiameter] = useState(18);
  const lastStroke = useRef<string | null>(null);
  const ink = inkTool === 'highlighter' && tool === 'freehand' ? marker : pen;
  const [selected, setSelectedState] = useState<string[]>([]);
  const selection = useRef<string[]>([]);
  const clipboard = useRef<ReturnType<typeof copyElements> | null>(null);
  const [hasClipboard, setHasClipboard] = useState(false);
  const [feedback, setFeedback] = useState<MessageKey | null>(null);
  const [contextMenu, setContextMenu] = useState<MenuAnchor | null>(null);
  const [, setFormatting] = useState<string[] | null>(null);
  const [networkProperties, setNetworkProperties] = useState<{
    base: Page;
    id?: string;
  } | null>(null);
  const [networkPreview, setNetworkPreview] = useState<{
    base: Page;
    ids: string[];
  } | null>(null);
  const [objectsOpen, setObjectsOpen] = useState(false);
  const [textEdit, setTextEdit] = useState<{
    id: string;
    target: 'panel' | 'floating' | 'table';
    region: TextRegionTarget | null;
    selection: 'all' | 'end';
  } | null>(null);
  const [editorHost, setEditorHost] = usePaneHost();
  const [chatHost, setChatHost] = usePaneHost();
  const previewZoom = useRef<ZoomHandler>(null);
  const fitAfterDiagram = useRef(false);
  const [projection, setProjection] = useState<HTMLDivElement | null>(null);
  const sourceDraft = useRef(false);
  const [sourceDirty, setSourceDirty] = useState(false);
  const reportSourceDraft = useCallback(
    (dirty: boolean) => {
      sourceDraft.current = dirty;
      setSourceDirty(dirty);
      onSourceDraft(dirty);
    },
    [onSourceDraft],
  );
  const [pane, setPane] = useState<InspectorPane | null>(initialPane);
  const lastPane = useRef<InspectorPane>('properties');
  const ai = useAi();
  const docks = useDocks(
    pane === 'chat' && !ai?.active && sourceDirty
      ? 'editor'
      : (pane ?? 'properties'),
    pane !== null,
    Boolean(ai?.active),
  );
  const inspectorOpen = docks.groups.length > 0;
  const objects = objectsOpen && docks.control.layout.objects !== 'hidden';
  function toggleObjects() {
    // Like the navigator, a hidden panel can be restored from Quick access.
    if (docks.control.layout.objects === 'hidden') {
      docks.control.apply({ ...docks.control.layout, objects: 'top' });
      setObjectsOpen(true);
    } else setObjectsOpen((value) => !value);
  }
  const [nativeCode, setNativeCode] = useState(() => {
    const saved = diagramSource(page);
    return !saved || !diagramView(project, page, saved.format).live;
  });
  const liveCodeVisible = docks.visible('editor');
  const useTextPanel = inspectorOpen && !liveCodeVisible;
  useEffect(() => {
    onLiveCode(liveCodeVisible && pane === 'editor' ? sessionId : null);
  }, [liveCodeVisible, onLiveCode, pane, sessionId]);
  // A separate chat dock can remain visible while another group has focus.
  const chatVisible = docks.visible('chat');
  useEffect(() => {
    onChatVisibility(chatVisible);
  }, [chatVisible, onChatVisibility]);
  useEffect(() => {
    const shell = document.querySelector('.studio-shell');
    if (!shell) return;
    const collapse = () => {
      if (
        shell.getAttribute('data-ui-narrow') === 'true' &&
        !sourceDraft.current
      ) {
        setTextEdit((edit) => (edit?.target === 'panel' ? null : edit));
        setPane(chatVisible ? 'chat' : null);
      }
    };
    const observer = new MutationObserver(collapse);
    observer.observe(shell, {
      attributes: true,
      attributeFilter: ['data-ui-narrow'],
    });
    return () => observer.disconnect();
  }, [chatVisible]);
  const propertyDraft = useRef(false);
  const propertyRoot = useRef<HTMLElement>(null);
  const [propertyDirty, setPropertyDirty] = useState(false);
  const [propertyReset, setPropertyReset] = useState(0);
  const reportPropertyDraft = useCallback(
    (dirty: boolean) => {
      propertyDraft.current = dirty;
      setPropertyDirty(dirty);
      onPropertyDraft(dirty);
    },
    [onPropertyDraft],
  );
  function select(ids: string[]) {
    if (
      propertyDraft.current &&
      ids.join(',') !== selection.current.join(',')
    ) {
      prepare();
      return;
    }
    if (!ids.includes(highlighted.current ?? '')) highlighted.current = null;
    if (ids.length !== 1 || ids[0] !== selection.current[0]) closeEditing();
    selection.current = ids;
    setSelectedState(ids);
    controls.current?.refresh();
  }
  const cancelInput = useRef<() => boolean>(() => false);
  const spaceHeld = useRef(false);
  const [editError, setEditError] = useState<MessageKey | null>(null);
  const [source, setSourceState] = useState<string | null>(null);
  const sourceRef = useRef<string | null>(null);
  const sourceAnchor = useRef<Anchor>('auto');
  function setSource(id: string | null, anchor: Anchor = 'auto') {
    sourceAnchor.current = anchor;
    sourceRef.current = id;
    setSourceState(id);
    controls.current?.refresh();
  }
  const inline =
    textEdit?.target === 'floating' || textEdit?.target === 'table';
  const editing = inline ? textEdit.id : null;
  const textRegion = textEdit?.region ?? null;
  const [textAnchor, setTextAnchor] = useState({ x: 120, y: 240 });
  function closeEditing() {
    setTextEdit(null);
  }
  function beginText(
    id: string,
    region: TextRegionTarget | null,
    selection: 'all' | 'end' = 'end',
  ) {
    if (useTextPanel && region?.type !== 'table-cell') {
      docks.reveal('properties');
      setPane('properties');
    }
    const target =
      region?.type === 'table-cell'
        ? 'table'
        : useTextPanel
          ? 'panel'
          : 'floating';
    setTextEdit({ id, target, region, selection });
  }
  function switchPane(next: InspectorPane) {
    if (
      propertyDraft.current ||
      controls.current?.hasPendingInput() ||
      sourceRef.current
    ) {
      if (propertyDraft.current) prepare();
      return false;
    }
    closeEditing();
    docks.reveal(next);
    setPane(next);
    return true;
  }
  function toggleProperties() {
    if (!prepare()) return;
    closeEditing();
    if (inspectorOpen) {
      if (pane && docks.visible(pane)) lastPane.current = pane;
      setPane(null);
      return;
    }
    const next = docks.available.includes(lastPane.current)
      ? lastPane.current
      : (docks.available[0] ?? 'properties');
    docks.reveal(next);
    setPane(next);
  }

  function prepare() {
    if (sourceDraft.current) {
      docks.reveal('editor');
      setPane('editor');
      requestAnimationFrame(() =>
        propertyRoot.current?.querySelector('textarea')?.focus(),
      );
      return false;
    }
    if (!propertyDraft.current) return true;
    setPane('properties');
    setFeedback('office.applyOrDiscard');
    requestAnimationFrame(() => {
      const root = propertyRoot.current;
      const action =
        root?.querySelector<HTMLButtonElement>(
          '.dialog-actions .primary:not(:disabled)',
        ) ??
        root?.querySelector<HTMLButtonElement>(
          '.dialog-actions button:not(:disabled)',
        );
      action?.focus();
    });
    return false;
  }
  function onEdit(command: EditCommand) {
    return prepare() && commitEdit(command);
  }
  function resetProperties() {
    reportPropertyDraft(false);
    setPropertyReset((n) => n + 1);
    closeEditing();
    requestAnimationFrame(() => controls.current?.focus());
  }
  const [options, setOptions] = useState(DEFAULT_CONNECTION);
  const [layerId, setLayerId] = useState(
    () =>
      page.layers.find((l) => layerStates(page.layers).get(l.id)?.editable)
        ?.id ?? '',
  );
  const content = useMemo(
    () => ({
      id: page.id,
      nodes: page.nodes,
      connections: page.connections,
      layers: page.layers,
      extensions: page.extensions,
    }),
    [page.id, page.nodes, page.connections, page.layers, page.extensions],
  );
  const baseScene = useMemo(
    () =>
      buildScene(
        {
          nodes: page.nodes,
          connections: page.connections,
          layers: page.layers,
          extensions: page.extensions,
        },
        styles,
        project.datasets,
        { assets: project.assets, files: project.files },
      ),
    [
      page.nodes,
      page.connections,
      page.layers,
      page.extensions,
      styles,
      project.datasets,
      project.assets,
      project.files,
    ],
  );
  const scene = baseScene;
  const directTable =
    textEdit?.target === 'table'
      ? page.nodes.find(
          (node) => node.id === textEdit.id && node.kind === 'table',
        )
      : undefined;
  const directTableRegions = directTable ? readTextRegions(directTable) : null;
  const pointTarget =
    tool === 'freehand' && inkTool === 'points' && selected.length === 1
      ? scene.nodes.find(
          (entry) =>
            entry.id === selected[0] && entry.editable && entry.strokePoints,
        )
      : undefined;
  const pointCount = pointTarget?.strokePoints?.length ?? 0;
  const pointIndex =
    pointTarget && activePoint.id === pointTarget.id
      ? Math.min(activePoint.index, pointCount - 1)
      : 0;
  function choosePoint(index: number) {
    if (pointTarget)
      setActivePoint({
        id: pointTarget.id,
        index: Math.max(0, Math.min(index, pointCount - 1)),
      });
  }
  function changePoint(action: 'remove' | 'insert' | Point) {
    if (!pointTarget || propertyDraft.current) return;
    const edit = pointCommand(pointTarget, pointIndex, action);
    if (edit && onEdit({ type: 'strokePoint', id: pointTarget.id, edit }))
      choosePoint(edit.type === 'insert' ? edit.index + 1 : edit.index);
  }
  function activate(next: DiagramTool, pen: InkTool = 'pen') {
    if (propertyDraft.current && next !== 'pan') {
      prepare();
      return;
    }
    cancelInput.current();
    if (next !== 'select' && next !== 'pan') closeEditing();
    setTool(next);
    lastStroke.current = null;
    if (next === 'freehand') setInkTool(pen);
    if (isDrawing(next))
      setOptions((previous) => ({ ...previous, arrow: next === 'arrow' }));
    setSource(null);
    setEditError(null);
    setContextMenu(null);
  }
  const revealObject = useRef<string | null>(null);
  useEffect(() => {
    // Opening the inspector changes the available drawing width.
    const id = revealObject.current;
    revealObject.current = null;
    if (id && selected.length === 1 && selected[0] === id)
      controls.current?.frame(true);
  }, [selected]);
  function pick(
    id: string,
    direct = false,
    point?: Point,
    fromList: false | 'search' | 'list' = false,
  ) {
    if (!prepare()) return;
    if (
      !direct &&
      !(fromList && liveCodeVisible && nativeCode) &&
      !(fromList === 'search' && docks.narrow)
    ) {
      docks.reveal('properties');
      setPane('properties');
    }
    const item =
      page.nodes.find((n) => n.id === id) ??
      page.connections.find((e) => e.id === id);
    if (!item) return;
    if (!layerStates(page.layers).get(item.layerId)?.editable) {
      setEditError('diagram.error.layer');
      return;
    }
    try {
      assertEditableElement(item);
    } catch {
      setEditError('diagram.error.unsupported');
      return;
    }
    setEditError(null);
    if (fromList) revealObject.current = id;
    select([id]);
    if (!direct) {
      closeEditing();
      return;
    }
    if (item.kind === DATA_CHART_KIND) {
      closeEditing();
      setContextMenu(null);
      onEditChart(id);
      return;
    }
    const structured = item.kind === 'container' || item.kind === 'table';
    const sceneNode = scene.nodes.find((n) => n.id === id);
    beginText(
      id,
      structured
        ? ((point && sceneNode ? textRegionAt(sceneNode, point) : null) ??
            (item.kind === 'table'
              ? { type: 'table-cell', row: 0, column: 0 }
              : { type: 'container-body' }))
        : null,
    );
    if (useTextPanel || item.kind === 'table') return;
    const box = host.current?.getBoundingClientRect();
    if (box) {
      const n = scene.nodes.find((n) => n.id === id);
      const e = scene.connections.find((e) => e.id === id);
      const p = point ?? (n ? n.geometry : e?.labelPoint);
      if (p)
        setTextAnchor({
          x:
            box.left +
            box.width / 2 +
            (p.x - state.current.camera.x) * state.current.camera.zoom,
          y:
            box.top +
            box.height / 2 +
            (p.y - state.current.camera.y) * state.current.camera.zoom -
            100,
        });
    }
  }
  function connectEndpoints(start: LinkEndpoint, target: LinkEndpoint) {
    if (!isDrawing(tool)) return;
    const sourceId = 'id' in start ? start.id : undefined;
    const targetId = 'id' in target ? target.id : undefined;
    const requested = {
      ...options,
      sourceAnchor: start.anchor,
      targetAnchor: target.anchor,
    };
    const error = connectionError(page, sourceId, targetId, layerId, requested);
    if (error) {
      setEditError(`diagram.error.${error}`);
      return;
    }
    const edgeId = crypto.randomUUID();
    if (
      onEdit({
        type: 'connect',
        id: edgeId,
        layerId,
        ...(sourceId
          ? { sourceId }
          : { sourcePoint: 'point' in start ? start.point : undefined }),
        ...(targetId
          ? { targetId }
          : { targetPoint: 'point' in target ? target.point : undefined }),
        options: requested,
      })
    ) {
      setSource(null);
      setEditError(null);
      select([edgeId]);
      controls.current?.focus();
      if (!repeat) activate('select');
    } else setEditError('diagram.error.invalid');
  }
  function link(id: string | null, anchor: Anchor = 'auto', from?: Port) {
    if (!isDrawing(tool)) return;
    if (!id) {
      setSource(null);
      return;
    }
    const start = sourceRef.current
      ? { id: sourceRef.current, anchor: sourceAnchor.current }
      : from;
    if (start) {
      connectEndpoints(start, { id, anchor });
      return;
    }
    const error = connectionError(page, id, null, layerId, options);
    if (error) {
      setEditError(`diagram.error.${error}`);
      return;
    }
    setEditError(null);
    setSource(id, anchor);
  }
  const candidates = useMemo(() => {
    if (!isDrawing(tool) || !layerStates(page.layers).get(layerId)?.editable)
      return [];
    // Other ports and connector types may still be available on a linked
    // shape. Check the actual pair only after both ends are known.
    return scene.nodes
      .filter(
        (n) =>
          n.editable &&
          !isDrawing(n.kind) &&
          n.kind !== 'freehand' &&
          !isSwimlane(n.kind) &&
          n.id !== source,
      )
      .map((n) => n.id);
  }, [scene, source, tool, page.layers, layerId]);
  function drawStroke(points: StrokePoint[]) {
    const previous =
      combine &&
      selection.current.length === 1 &&
      selection.current[0] === lastStroke.current
        ? scene.nodes.find(
            (n) =>
              n.id === lastStroke.current &&
              n.editable &&
              n.style.stroke === ink.stroke &&
              n.style.strokeWidth === ink.strokeWidth,
          )
        : undefined;
    if (
      previous?.strokePoints &&
      previous.strokePoints.length + points.length <= MAX_FREEHAND_POINTS
    ) {
      onEdit({ type: 'appendStroke', id: previous.id, points });
      return;
    }
    const id = crypto.randomUUID();
    if (
      onEdit({
        type: 'freehand',
        id,
        layerId,
        points,
        brush: brushFor(inkTool),
        highlighter: inkTool === 'highlighter',
        ...ink,
      })
    ) {
      lastStroke.current = id;
      select([id]);
    }
  }
  function insertAt(point: Point, geometry?: Geometry, snap?: boolean) {
    if (tool === 'freehand') return;
    if (
      isDrawing(tool) &&
      (options.routing !== 'straight' || hasConnectionDecorations(options))
    ) {
      const endpoints = geometry
        ? lineEndpoints(geometry)
        : [
            { x: point.x - 80, y: point.y },
            { x: point.x + 80, y: point.y },
          ];
      connectEndpoints(
        { point: endpoints[0], anchor: 'auto' },
        { point: endpoints[1], anchor: 'auto' },
      );
      return;
    }
    if (isShapeKind(tool)) {
      const id = crypto.randomUUID();
      function nextClassName() {
        const used = new Set(
          page.nodes.map(
            (node) => String(node.content.text ?? '').split('\n')[0],
          ),
        );
        const prefix = t('diagram.newClass');
        let i = 1;
        while (used.has(prefix + i)) i++;
        return prefix + i;
      }
      if (
        onEdit({
          type: 'insert',
          id,
          kind: tool,
          position: point,
          layerId,
          geometry,
          snap,
          text: isSwimlane(tool)
            ? t('swimlane.newTitle')
            : tool === 'uml-class'
              ? nextClassName()
              : tool === 'uml-object'
                ? t(`shape.${tool}`)
                : tool === 'text'
                  ? t('diagram.newText')
                  : '',
          ...(isDrawing(tool)
            ? {
                startArrow: options.startArrow ?? false,
                endArrow: options.arrow,
              }
            : {}),
        })
      ) {
        select([id]);
        if (!repeat) activate('select');
        if (tool === 'text') beginText(id, null, 'all');
      }
    }
  }
  const editableNodeIds = useMemo(
    () =>
      new Set(
        scene.nodes.filter((node) => node.editable).map((node) => node.id),
      ),
    [scene.nodes],
  );
  const editableConnectionIds = useMemo(
    () =>
      new Set(
        scene.connections
          .filter((edge) => edge.editable)
          .map((edge) => edge.id),
      ),
    [scene.connections],
  );
  const canEditSelected = (id: string) =>
    editableNodeIds.has(id) || editableConnectionIds.has(id);
  const editableSelection = selected.filter(canEditSelected);
  const selectedLane =
    editableSelection.length === 1 &&
    scene.nodes.some(
      (n) => n.id === editableSelection[0] && isSwimlane(n.kind),
    );
  const selectedChart =
    editableSelection.length === 1 &&
    scene.nodes.some(
      (n) => n.id === editableSelection[0] && n.kind === DATA_CHART_KIND,
    );
  const selectedNodes = editableSelection.filter((id) =>
    editableNodeIds.has(id),
  ).length;
  const propertyId =
    !inline && editableSelection.length === 1 ? editableSelection[0] : null;
  const propertyItem = [...page.nodes, ...page.connections].find(
    (item) => item.id === propertyId,
  );
  useEffect(() => {
    onCommandState({
      selected: editableSelection.length,
      selectedNodes,
      selectedLane,
      selectedChart,
      canPaste: hasClipboard,
      propertiesVisible: inspectorOpen,
      objectsVisible: objects,
    });
  }, [
    onCommandState,
    editableSelection.length,
    selectedNodes,
    selectedLane,
    selectedChart,
    hasClipboard,
    inspectorOpen,
    objects,
  ]);
  const links = useMemo(() => pageLinks(project, page), [project, page]);
  const selectedLink =
    selected.length === 1
      ? (links.get(selected[0]) ?? { state: 'none' as const })
      : { state: 'none' as const };
  const descriptions = useMemo(() => {
    const names = new Map(
      project.documents.flatMap((d) =>
        d.pages.map(
          (p) => [p.id, { document: d.title, page: p.title }] as const,
        ),
      ),
    );
    return new Map(
      [...links].map(([id, link]) => {
        let description = '';
        if (link.state === 'unsupported')
          description = translate(locale, 'links.unsupported');
        if (link.state === 'ready') {
          if (link.target.type === 'url')
            description = translate(locale, 'links.externalTarget', {
              url: link.target.url,
            });
          else if (link.target.type === 'project')
            description = translate(locale, 'links.projectTarget', {
              project:
                navigation?.projects.find(
                  (p) =>
                    link.target.type === 'project' &&
                    p.id === link.target.projectId,
                )?.title ?? link.target.projectId,
            });
          else {
            const name = names.get(link.target.pageId);
            description = name
              ? translate(locale, 'links.pageTarget', name)
              : translate(locale, 'links.missing');
          }
        }
        return [id, description];
      }),
    );
  }, [links, project.documents, locale, navigation?.projects]);
  const linkDescription = (id: string) => descriptions.get(id) ?? '';
  function followLink(id: string) {
    if (navigation?.busy) return;
    if (
      ![...scene.nodes, ...scene.connections].some(
        (item) => item.id === id && item.editable,
      )
    )
      return;
    const link = elementLink(project, id);
    if (link.state !== 'ready') {
      setFeedback('links.unsupported');
      return;
    }
    if (link.target.type === 'page') {
      if (!onFollowPage(link.target.pageId)) setFeedback('links.missing');
    } else if (link.target.type === 'url') {
      void openExternalLink(link.target.url)
        .then(() => setFeedback('links.opened'))
        .catch(() => setFeedback('links.failed'));
    } else navigation?.follow(link.target);
  }
  const linkTitles = useRef<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    linkTitles.current = new Map(
      [...descriptions].map(([id, description]) => [
        id,
        `${description} — ${translate(locale, 'links.help')}`,
      ]),
    );
    controls.current?.refresh();
  }, [descriptions, locale]);
  function automaticLayout(action: AutomaticLayoutAction) {
    const arrange = action.startsWith('hierarchy.')
      ? hierarchyGeometries
      : flowGeometries;
    const direction = action.endsWith('left-right') ? 'left-right' : 'top-down';
    return arrange(scene, page, selection.current, direction);
  }
  const previewing = useRef(false);
  function previewArrangement(action: Arrangement | null) {
    if (action === null && !previewing.current) return;
    let geometries: Record<string, Geometry> | null = null;
    if (action !== null) {
      if (isAutomaticLayoutAction(action)) {
        const result = automaticLayout(action);
        if (result.ok && Object.keys(result.geometries).length)
          geometries = result.geometries;
      } else if (action === 'tidy') {
        geometries = tidyGeometries(scene, selection.current);
      } else {
        geometries = alignedGeometries(scene, selection.current, action);
      }
    }
    previewing.current = geometries !== null;
    controls.current?.preview(geometries);
    if (geometries) setFeedback('editing.preview');
    else
      setFeedback((current) =>
        current === 'editing.preview' ? null : current,
      );
  }
  function command(action: CanvasCommand) {
    if (sourceDraft.current) {
      prepare();
      return;
    }
    if (propertyDraft.current && action !== 'properties') {
      prepare();
      return;
    }
    closeEditing();
    previewArrangement(null);
    cancelInput.current();
    if (action !== 'properties') controls.current?.focus();
    setSource(null);
    setContextMenu(null);
    setFeedback(null);
    const ids = selection.current.filter(canEditSelected);
    try {
      if (action === 'networkProperties') {
        setNetworkProperties({ base: page, id: selection.current[0] });
      } else if (action === 'networkLayout') {
        setNetworkPreview({ base: page, ids: [...selection.current] });
      } else if (transformActions.includes(action as TransformAction)) {
        const nodes = page.nodes.filter((n) => ids.includes(n.id));
        if (nodes.length)
          onEdit({
            type: 'transform',
            geometries: Object.fromEntries(
              nodes.map((n) => [
                n.id,
                transformedGeometry(n.geometry, action as TransformAction),
              ]),
            ),
          });
      } else if (action === 'selectAll') {
        select(
          [...scene.nodes, ...scene.connections]
            .filter((item) => item.editable)
            .map((item) => item.id),
        );
      } else if (action === 'selectLaneContents') {
        if (ids.length !== 1) return;
        const steps = swimlaneContents(scene, ids[0]);
        if (steps.length) select([ids[0], ...steps]);
        else setFeedback('swimlane.noContents');
      } else if (action === 'followLink') {
        if (selection.current.length === 1) followLink(selection.current[0]);
      } else if (action === 'undo' || action === 'redo') {
        if (!onHistory(action)) setFeedback('editing.noHistory');
        else if (
          !pointTarget &&
          !(
            combine &&
            lastStroke.current &&
            selection.current[0] === lastStroke.current
          )
        )
          select([]);
      } else if (action === 'text') {
        if (ids.length === 1) pick(ids[0], true);
      } else if (['forward', 'backward', 'front', 'back'].includes(action)) {
        if (ids.length)
          onEdit({ type: 'stack', ids, action: action as StackAction });
      } else if (action === 'properties') {
        if (ids.length === 1) pick(ids[0]);
        else if (ids.length > 1) {
          setPane('properties');
          setFormatting(ids);
        }
      } else if (action === 'delete') {
        if (ids.length && onEdit({ type: 'delete', ids })) select([]);
      } else if (action === 'copy') {
        clipboard.current = copyElements(page, ids, project);
        setHasClipboard(true);
        setFeedback('editing.copied');
      } else if (action === 'duplicate' || action === 'paste') {
        const content =
          action === 'paste'
            ? clipboard.current
            : copyElements(page, ids, project);
        if (!content) return;
        const idMap = Object.fromEntries(
          [...content.nodes, ...content.connections, ...content.actions].map(
            (n) => [n.id, crypto.randomUUID()],
          ),
        );
        const offset = {
          x: state.current.grid.spacing,
          y: state.current.grid.spacing,
        };
        if (
          onEdit(
            action === 'paste'
              ? { type: 'paste', ...content, idMap, offset, layerId }
              : { type: 'duplicate', ids, idMap, offset },
          )
        )
          select(
            [...content.nodes, ...content.connections].map((n) => idMap[n.id]),
          );
      } else if (isAutomaticLayoutAction(action)) {
        const result = automaticLayout(action);
        if (!result.ok)
          setFeedback(
            result.reason === 'structure'
              ? action.startsWith('hierarchy.')
                ? 'arrange.hierarchy.structure'
                : 'arrange.flow.structure'
              : `arrange.automatic.${result.reason}`,
          );
        else if (Object.keys(result.geometries).length)
          onEdit({ type: 'transform', geometries: result.geometries });
        else setFeedback('arrange.automatic.unchanged');
      } else {
        const geometries =
          action === 'tidy'
            ? tidyGeometries(scene, ids)
            : alignedGeometries(scene, ids, action as Alignment);
        if (Object.keys(geometries).length)
          onEdit({ type: 'transform', geometries });
      }
    } catch {
      setEditError('diagram.error.unsupported');
    }
  }
  function handleStack(event: React.MouseEvent<HTMLButtonElement>) {
    command(event.currentTarget.dataset.stack as StackAction);
  }
  const [limited, setLimited] = useState(false);
  const stage = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null),
    drawing = useRef<SVGGElement>(null),
    inkOverlay = useRef<SVGGElement>(null),
    pattern = useRef<SVGPatternElement>(null),
    gridRect = useRef<SVGRectElement>(null),
    portRoot = useRef<HTMLDivElement>(null),
    percent = useRef<HTMLOutputElement>(null);
  const interaction = useRef<{
    tool: DiagramTool;
    options: typeof options;
    drawStroke: typeof drawStroke;
    canErase: (node: Node) => boolean;
    inkTool: InkTool;
    diameter: number;
    pointIndex: number;
    pointCount: number;
    changePoint: typeof changePoint;
    choosePoint: typeof choosePoint;
    ink: typeof ink;
    insertAt: typeof insertAt;
    link: typeof link;
    connectEndpoints: typeof connectEndpoints;
    candidates: string[];
    activate: typeof activate;
    source: string | null;
    command: typeof command;
    select: typeof select;
    editText: (id: string, point: Point) => void;
    onEdit: typeof onEdit;
  }>(null!);
  useEffect(() => {
    interaction.current = {
      tool,
      options,
      drawStroke,
      canErase: (node) => inkOnly(node, project),
      ink,
      inkTool,
      diameter,
      pointIndex,
      pointCount,
      changePoint,
      choosePoint,
      insertAt,
      link,
      connectEndpoints,
      candidates,
      activate,
      source,
      command,
      select,
      editText: (id, point) => pick(id, true, point),
      onEdit,
    };
  });
  useEffect(() => {
    // Undo of an entire handwriting element can remove the selected node.
    if (
      lastStroke.current &&
      selection.current[0] === lastStroke.current &&
      !scene.nodes.some((n) => n.id === lastStroke.current)
    )
      interaction.current.select([]);
  }, [scene]);
  const callbacks = useRef({ onCommit, onPending, prepare });
  useEffect(() => {
    callbacks.current = { onCommit, onPending, prepare };
  });
  useImperativeHandle(ref, () => ({
    hasPendingInput: () =>
      sourceDraft.current ||
      propertyDraft.current ||
      !!textEdit ||
      !!sourceRef.current ||
      !!controls.current?.hasPendingInput(),
    preview: previewArrangement,
    snapshot: () => state.current,
    insertionLayer: () => layerId,
    prepare,
    run: command,
    tool: (next) => {
      if (!prepare()) return;
      activate(next);
      focusCanvas();
    },
    browseInsert: (mode) => {
      if (prepare()) palette.current?.browse(mode);
    },
    zoom: (action) => {
      if (previewZoom.current) previewZoom.current(action);
      else controls.current?.camera(action);
    },
    toggleProperties,
    openPane: (name) => {
      switchPane(name);
    },
    toggleObjects,
  }));
  const patternId = useId().replace(/:/g, '');
  useEffect(() => {
    const element = host.current!,
      output = percent.current!;
    const renderer = new SvgRenderer(
      drawing.current!,
      pattern.current!,
      gridRect.current!,
      locale,
    );

    const ports = new ConnectionPorts(
      portRoot.current!,
      locale,
      content.connections,
    );
    let cursorPoint: Point | null = null;
    const writableLayer = layerStates(content.layers).get(layerId)?.editable;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    };
    let size = measure();
    let frame = 0,
      timer = 0,
      pending = false;
    let lastLimited = false;
    const pointers = new Map<number, Point>();
    const captures = new Set<number>();
    let pendingMove: PointerEvent | null = null;
    let preview = scene;
    let marquee: Bounds | null = null;
    let snapping = false;
    const render = () => {
      if (pendingMove) {
        const move = pendingMove;
        pendingMove = null;
        updateGesture(move);
      }
      frame = 0;
      const active = interaction.current;
      const pendingSource = sourceRef.current
        ? { id: sourceRef.current, anchor: sourceAnchor.current }
        : gesture?.kind === 'link' && gesture.moved
          ? (gesture.linkStart ?? null)
          : null;
      const origin =
        pendingSource && scene.nodes.find((n) => n.id === pendingSource.id);
      const validSource =
        origin?.editable && !isDrawing(origin.kind) && writableLayer;
      const cursorWorld =
        cursorPoint && screenToWorld(cursorPoint, state.current.camera, size);
      const linkPreview =
        validSource && origin && cursorWorld && pendingSource
          ? {
              start: anchorPoint(
                origin,
                cursorWorld,
                pendingSource.anchor,
                origin.style.cornerRadius,
              ),
              end: cursorWorld,
              arrow: active.options.arrow,
              startArrow: active.options.startArrow,
            }
          : null;
      const endpointCandidates =
        gesture?.kind === 'endpoint'
          ? scene.nodes
              .filter(
                (node) =>
                  node.editable &&
                  !isDrawing(node.kind) &&
                  node.kind !== 'freehand' &&
                  !isSwimlane(node.kind),
              )
              .map((node) => node.id)
          : [];
      ports.render(
        scene,
        state.current,
        size,
        gesture?.kind === 'endpoint'
          ? endpointCandidates
          : isDrawing(active.tool)
            ? active.candidates
            : [],
        validSource ? pendingSource : null,
        cursorPoint,
      );
      const nextLimited = renderer.render(
        preview,
        state.current,
        size,
        sourceRef.current,
        isDrawing(active.tool) ||
          (active.tool === 'freehand' && active.inkTool === 'points')
          ? []
          : selection.current,
        marquee,
        snapping,
        sourceRef.current ? active.candidates : [],
        linkPreview,
        linkTitles.current,
        highlighted.current,
        gesture?.moved && (gesture.kind === 'move' || gesture.kind === 'resize')
          ? Object.keys(gesture.geometries)
          : undefined,
      );
      const pointEdit = gesture?.pointEdit;
      paintDrawingOverlay(
        inkOverlay.current!,
        active.tool === 'freehand' ? active.inkTool : null,
        active.tool === 'freehand' && active.inkTool === 'points'
          ? preview.nodes.find(
              (n) =>
                n.id ===
                (pointEdit?.id ??
                  (selection.current.length === 1
                    ? selection.current[0]
                    : null)),
            )
          : undefined,
        pointEdit?.index ?? active.pointIndex,
        cursorPoint,
        state.current.camera,
        size,
        active.diameter,
      );
      if (nextLimited !== lastLimited) {
        lastLimited = nextLimited;
        setLimited(nextLimited);
      }
      output.value = new Intl.NumberFormat(locale, {
        style: 'percent',
        maximumFractionDigits: 0,
      }).format(state.current.camera.zoom);
      map.current?.update(state.current.camera, size);
      element.setAttribute('data-snapping', String(snapping));
      element.setAttribute('data-selection', JSON.stringify(selection.current));
      element.setAttribute('data-camera', JSON.stringify(state.current.camera));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };
    const commit = () => {
      window.clearTimeout(timer);
      if (pending) {
        pending = false;
        callbacks.current.onCommit(state.current);
        callbacks.current.onPending(false);
      }
    };
    const change = (camera: Camera) => {
      state.current = { ...state.current, camera };
      if (!pending) {
        pending = true;
        callbacks.current.onPending(true);
      }
      schedule();
    };
    const center = () => ({ x: size.width / 2, y: size.height / 2 });
    const zoom = (factor: number, anchor = center()) =>
      change(
        zoomAt(
          state.current.camera,
          state.current.camera.zoom * factor,
          anchor,
          size,
        ),
      );
    controls.current = {
      move(point, relative) {
        if (gesture || pointers.size || keyboardStroke) return;
        const { x, y, zoom } = state.current.camera;
        change(
          normalizeCamera(
            relative
              ? {
                  x: x + (point.x * size.width) / (3 * zoom),
                  y: y + (point.y * size.height) / (3 * zoom),
                  zoom,
                }
              : { ...point, zoom },
          ),
        );
        commit();
      },
      frame(onlyOutside = false) {
        if (gesture || pointers.size || keyboardStroke) return;
        const ids = new Set(selection.current);
        const box = unionBounds(
          [...scene.nodes, ...scene.connections]
            .filter((n) => ids.has(n.id))
            .map((n) => ('visualBounds' in n && n.visualBounds) || n.bounds),
        );
        if (!box) return;
        size = measure();
        const view = visibleBounds(state.current.camera, size);
        const overlay = element
          .querySelector('.drawing-minimap')
          ?.getBoundingClientRect();
        // Keep a revealed selection above the map, including a result that
        // was in the viewport but hidden by the overlay.
        const reserve = overlay
          ? Math.max(0, element.getBoundingClientRect().bottom - overlay.top)
          : 0;
        const available = {
          width: size.width,
          height: Math.max(1, size.height - reserve),
        };
        if (
          onlyOutside &&
          box.x >= view.x &&
          box.y >= view.y &&
          box.x + box.width <= view.x + view.width &&
          box.y + box.height <=
            view.y + available.height / state.current.camera.zoom
        )
          return;
        const framed = fitBounds(
          box,
          available,
          Math.min(48, available.width / 6, available.height / 6),
        );
        const zoom = Math.min(
          framed.zoom,
          onlyOutside ? state.current.camera.zoom : 2,
        );
        change(
          normalizeCamera({
            ...framed,
            y: framed.y + reserve / (2 * zoom),
            zoom,
          }),
        );
        commit();
      },
      hasPendingInput: () =>
        !!gesture || !!pointers.size || !!keyboardStroke || pending,
      target(id) {
        const item = [...scene.nodes, ...scene.connections].find(
          (item) => item.id === id,
        );
        if (!item) return false;
        interaction.current.select(item.editable ? [id] : []);
        highlighted.current = id;
        const b = ('visualBounds' in item && item.visualBounds) || item.bounds;
        change(
          fitBounds(
            {
              x: b.x - 60,
              y: b.y - 60,
              width: Math.max(1, b.width) + 120,
              height: Math.max(1, b.height) + 120,
            },
            size,
          ),
        );
        commit();
        element.setAttribute('data-navigation-target', id);
        element.focus({ preventScroll: true });
        schedule();
        return true;
      },
      refresh: schedule,
      preview(geometries) {
        preview = geometries
          ? transformScene(scene, content, geometries)
          : scene;
        schedule();
      },
      focus: () => element.focus({ preventScroll: true }),
      camera(action) {
        if (action === 'fit') change(fitBounds(scene.bounds, size));
        else if (action === 'reset')
          change(zoomAt(state.current.camera, 1, center(), size));
        else zoom(action === 'in' ? 1.25 : 0.8);
        commit();
      },
      settings() {
        schedule();
        callbacks.current.onCommit(state.current);
      },
    };
    const local = (event: { clientX: number; clientY: number }): Point => {
      const rect = element.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const wheel = (event: WheelEvent) => {
      if (
        (event.target as Element).closest(
          '[data-direct-table], .drawing-minimap',
        )
      )
        return;
      event.preventDefault();
      cancelGesture();
      const delta = wheelDelta(
        { x: event.deltaX, y: event.deltaY },
        event.deltaMode,
        size,
      );
      if (event.ctrlKey || event.metaKey)
        zoom(
          Math.exp(-Math.max(-500, Math.min(500, delta.y)) * 0.002),
          local(event),
        );
      else
        change(
          pan(
            state.current.camera,
            event.shiftKey
              ? { x: -delta.y - delta.x, y: 0 }
              : { x: -delta.x, y: -delta.y },
          ),
        );
      window.clearTimeout(timer);
      timer = window.setTimeout(commit, 180);
    };
    type Gesture = {
      id: number;
      kind:
        | 'move'
        | 'resize'
        | 'rotate'
        | 'marquee'
        | 'insert'
        | 'link'
        | 'bend'
        | 'endpoint'
        | 'freehand'
        | 'erase'
        | 'point';
      points?: StrokePoint[];
      stylus?: boolean;
      lastSampleTime?: number;
      erasing?: {
        from: Point;
        changes: Map<string, StrokePoint[]>;
        visible: typeof scene;
      };
      pointEdit?: { id: string; index: number; edit?: StrokeEdit };
      start: Point;
      screen: Point;
      origin: { x: number; y: number };
      moved: boolean;
      originals: Node[];
      base: string[];
      handle?: string;
      pivot?: Point;
      edgeId?: string;
      grip?: number;
      endpoint?: 'source' | 'target';
      linkStart?: Port;
      single?: string;
      tableCell?: boolean;
      geometries: Record<string, Geometry>;
      geometry?: Geometry;
      snap?: boolean;
    };
    let gesture: Gesture | null = null;
    // Pointer capture can retarget dblclick to the canvas. Use the actual hits
    // of both completed clicks, so a drag or a different element cannot edit.
    let previousHit: string | undefined;
    let lastHit: string | undefined;
    let keyboardStroke: StrokePoint[] | null = null;
    const world = (p: Point) => screenToWorld(p, state.current.camera, size);
    const connectionNodeAt = (point: Point) =>
      pickNode(
        scene,
        point,
        6 / state.current.camera.zoom,
        false,
        (node) =>
          !isSwimlane(node.kind) &&
          node.kind !== 'freehand' &&
          !isDrawing(node.kind),
      );
    const endpointAt = (screen: Point, loose = world(screen)): LinkEndpoint => {
      const port = ports.hit(screen);
      if (port) return { ...port };
      // Snapping is only for free ends. Snapped coordinates can lie off the
      // shape under the pointer, or inside a completely different shape.
      const node = connectionNodeAt(world(screen));
      return node
        ? { id: node.id, anchor: 'auto' }
        : { point: loose, anchor: 'auto' };
    };
    const freehandFieldContains = (
      node: (typeof scene.nodes)[number],
      point: Point,
    ) => {
      if (node.kind !== 'freehand') return false;
      const local = rotatePoint(
        point,
        shapeCenter(node.geometry),
        -node.geometry.rotation,
      );
      const box = freehandTextBox(node.geometry);
      return (
        local.x >= node.geometry.x + box.x &&
        local.x <= node.geometry.x + box.x + box.width &&
        local.y >= node.geometry.y + box.y &&
        local.y <= node.geometry.y + box.y + box.height
      );
    };
    const resetPreview = () => {
      pendingMove = null;
      preview = scene;
      marquee = null;
      snapping = false;
      schedule();
    };
    const cancelGesture = () => {
      keyboardStroke = null;
      gesture = null;
      resetPreview();
    };
    const down = (event: PointerEvent) => {
      // A resting palm can generate a second pointer before the pen lifts.
      if (gesture?.stylus && gesture.id !== event.pointerId) {
        event.preventDefault();
        return;
      }
      previousHit = lastHit;
      lastHit = undefined;
      if (
        (event.target as Element).closest(
          '[data-direct-table], .drawing-minimap',
        )
      )
        return;
      if (event.button !== 0 && event.button !== 1) return;
      event.preventDefault();
      element.focus({ preventScroll: true });
      element.setPointerCapture(event.pointerId);
      captures.add(event.pointerId);
      size = measure();
      const point = local(event),
        start = world(point),
        active = interaction.current;
      if (event.pointerType === 'touch') pointers.set(event.pointerId, point);
      if (pointers.size > 1) {
        cancelGesture();
        element.classList.add('panning');
        return;
      }
      if (active.tool === 'pan' || spaceHeld.current || event.button === 1) {
        cancelGesture();
        pointers.set(event.pointerId, point);
        element.classList.add('panning');
        return;
      }
      if (active.tool === 'freehand') {
        if (
          !writableLayer &&
          active.inkTool !== 'points' &&
          !isEraser(active.inkTool)
        )
          return;
        keyboardStroke = null;
        const rect = element.getBoundingClientRect();
        const base = {
          id: event.pointerId,
          stylus: event.pointerType === 'pen',
          start,
          screen: point,
          origin: { x: rect.x, y: rect.y },
          moved: false,
          originals: [],
          base: [...selection.current],
          geometries: {},
        };
        const visibleInk = () => ({
          ...scene,
          nodes: scene.nodes.filter(
            (n) => n.strokePoints && renderer.hasNode(n.id),
          ),
        });
        if (isEraser(active.inkTool)) {
          gesture = {
            ...base,
            kind: 'erase',
            erasing: { from: start, changes: new Map(), visible: visibleInk() },
          };
          updateGesture(event);
        } else if (active.inkTool === 'points') {
          const hit = strokeHit(
            visibleInk(),
            start,
            state.current.camera.zoom,
            selection.current.length === 1 ? selection.current[0] : undefined,
          );
          if (!hit) {
            active.select([]);
            return;
          }
          gesture = { ...base, kind: 'point', pointEdit: hit };
          updateGesture(event);
          schedule();
        } else {
          const points = [sampleInk(active.inkTool, start, event)];
          gesture = {
            ...base,
            kind: 'freehand',
            points,
            lastSampleTime: event.timeStamp,
          };
          inkPreview(points);
        }
        return;
      }
      const target = event.target as Element;
      const handle = target.closest('[data-resize-id]');
      const grip = target.closest('[data-connection-grip-id]');
      const gripEdge =
        grip &&
        scene.connections.find(
          (e) =>
            e.editable &&
            e.grips &&
            e.id === grip.getAttribute('data-connection-grip-id'),
        );
      const endpointHandle = target.closest('[data-connection-endpoint-id]');
      const endpointEdge = scene.connections.find(
        (edge) =>
          edge.editable &&
          edge.id ===
            endpointHandle?.getAttribute('data-connection-endpoint-id'),
      );
      const rotationHandle = target.closest('[data-rotate-id]');
      const rotationNode = scene.nodes.find(
        (n) =>
          n.id === rotationHandle?.getAttribute('data-rotate-id') && n.editable,
      );
      let node = pickNode(scene, start, 6 / state.current.camera.zoom);
      const targetNodeId = target
        .closest('[data-node-id]')
        ?.getAttribute('data-node-id');
      const targetNode = scene.nodes.find(
        (entry) => entry.id === targetNodeId && entry.editable,
      );
      if (
        targetNode &&
        (isSwimlane(targetNode.kind) || target.closest('text,foreignObject')) &&
        (!node || targetNode.paintOrder > node.paintOrder)
      )
        node = targetNode;
      const selectedFreehandField = scene.nodes.find(
        (entry) =>
          entry.editable &&
          selection.current.includes(entry.id) &&
          freehandFieldContains(entry, start),
      );
      if (!node && selectedFreehandField) node = selectedFreehandField;
      const edgeId = target
        .closest('[data-connection-id]')
        ?.getAttribute('data-connection-id');
      const edge = scene.connections.find((e) => e.id === edgeId && e.editable);
      if (edge && node && edge.paintOrder > node.paintOrder) node = undefined;
      const hit = node?.id ?? edge?.id;
      const laneMarquee = event.shiftKey && !!node && isSwimlane(node.kind);
      const port = isDrawing(active.tool) ? ports.hit(point) : undefined;
      const drawingHit = isDrawing(active.tool)
        ? connectionNodeAt(start)
        : undefined;
      let kind: Gesture['kind'] =
        isDrawing(active.tool) && (port || drawingHit || sourceRef.current)
          ? 'link'
          : isShapeKind(active.tool)
            ? 'insert'
            : hit && !laneMarquee
              ? 'move'
              : 'marquee';
      let originals: Node[] = [];
      if (active.tool === 'select') {
        if (gripEdge) {
          kind = 'bend';
          active.select([gripEdge.id]);
        } else if (endpointEdge) {
          kind = 'endpoint';
          active.select([endpointEdge.id]);
        } else if (rotationNode) {
          kind = 'rotate';
          originals = content.nodes.filter(
            (n) =>
              selection.current.includes(n.id) &&
              scene.nodes.some((s) => s.id === n.id && s.editable),
          );
        } else if (handle) {
          const n = content.nodes.find(
            (n) => n.id === handle.getAttribute('data-resize-id'),
          );
          if (n && scene.nodes.some((s) => s.id === n.id && s.editable)) {
            kind = 'resize';
            originals = [n];
          }
        } else if (hit && !laneMarquee) {
          if (event.shiftKey)
            active.select(toggleSelection(selection.current, hit, true));
          else if (!selection.current.includes(hit)) active.select([hit]);
          originals = content.nodes.filter(
            (n) =>
              selection.current.includes(n.id) &&
              scene.nodes.some((s) => s.id === n.id && s.editable),
          );
          if (!selection.current.includes(hit)) {
            pointers.delete(event.pointerId);
            return;
          }
        } else if (!event.shiftKey) active.select([]);
      }
      gesture = {
        id: event.pointerId,
        kind,
        start,
        screen: point,
        origin: {
          x: element.getBoundingClientRect().x,
          y: element.getBoundingClientRect().y,
        },
        moved: false,
        originals,
        base: [...selection.current],
        handle: handle?.getAttribute('data-handle') ?? undefined,
        pivot: rotationNode ? shapeCenter(rotationNode.geometry) : undefined,
        edgeId: gripEdge?.id ?? endpointEdge?.id ?? edge?.id,
        grip: gripEdge
          ? Number(grip?.getAttribute('data-grip-index'))
          : undefined,
        endpoint:
          endpointHandle?.getAttribute('data-connection-endpoint') === 'source'
            ? 'source'
            : 'target',
        linkStart:
          port ??
          (drawingHit ? { id: drawingHit.id, anchor: 'auto' } : undefined),
        single: !event.shiftKey || laneMarquee ? hit : undefined,
        tableCell:
          node?.kind === 'table' &&
          textRegionAt(node, start)?.type === 'table-cell',
        geometries: {},
      };
    };
    const inkPreview = (points: StrokePoint[]) => {
      const stroke = freehandGeometry(points);
      const temporary: Node = {
        id: 'preview',
        kind: 'freehand',
        layerId,
        geometry: stroke.geometry,
        content: { text: '' },
        metadata: {},
        assetIds: [],
        dataBindings: [],
        extensions: {
          [FREEHAND_KEY]: stroke.extension,
          ...brushExtension(points, brushFor(interaction.current.inkTool)),
          [ELEMENT_KEY]: {
            version: 1,
            style: {
              ...interaction.current.ink,
              fill: 'none',
              ...(interaction.current.inkTool === 'highlighter'
                ? { opacity: 0.35 }
                : {}),
            },
          },
        },
      };
      const addition = buildScene(
        { ...content, nodes: [temporary], connections: [] },
        styles,
      );
      preview = {
        ...scene,
        nodes: [
          ...scene.nodes,
          ...addition.nodes.map((n) => ({
            ...n,
            paintOrder:
              Math.max(
                -1,
                ...[...scene.nodes, ...scene.connections]
                  .filter((item) => item.layerOrder <= n.layerOrder)
                  .map((item) => item.paintOrder),
              ) + 0.5,
          })),
        ],
      };
      schedule();
    };
    const appendInk = (points: StrokePoint[], point: StrokePoint) => {
      const last = points.at(-1)!;
      if (
        Math.hypot(point.x - last.x, point.y - last.y) *
          state.current.camera.zoom <
        0.5
      )
        return true;
      if (points.length >= MAX_FREEHAND_POINTS) {
        cancelGesture();
        setEditError('freehand.limit');
        return false;
      }
      points.push(point);
      return true;
    };
    const updateGesture = (event: PointerEvent) => {
      if (!gesture || gesture.id !== event.pointerId) return false;
      const rect = element.getBoundingClientRect();
      if (
        Math.abs(rect.x - gesture.origin.x) > 0.5 ||
        Math.abs(rect.y - gesture.origin.y) > 0.5
      ) {
        cancelGesture();
        return false;
      }
      if (gesture.erasing) {
        const erasing = gesture.erasing;
        let changed = false;
        for (const sample of [...(event.getCoalescedEvents?.() ?? []), event]) {
          const next = world(local(sample));
          // Pointer capture continues outside the canvas. Never erase off-screen content.
          const segment = clippedSegment(
            erasing.from,
            next,
            visibleBounds(state.current.camera, size),
          );
          if (segment)
            try {
              if (
                eraseSweep(
                  erasing.visible,
                  segment[0],
                  segment[1],
                  state.current.camera.zoom,
                  erasing.changes,
                  interaction.current.diameter,
                  interaction.current.inkTool === 'strokeEraser',
                )
              )
                changed = true;
            } catch {
              cancelGesture();
              setEditError('freehand.limit');
              return true;
            }
          erasing.from = next;
        }
        if (changed) {
          for (const [id, points] of erasing.changes) {
            if (points.length) continue;
            const sourceNode = content.nodes.find((n) => n.id === id);
            if (sourceNode && !interaction.current.canErase(sourceNode)) {
              erasing.changes.delete(id);
              setEditError('ink.eraserProtected');
            }
          }
          preview = {
            ...scene,
            nodes: scene.nodes.flatMap((node) => {
              const points = erasing.changes.get(node.id);
              return !points
                ? [node]
                : points.length
                  ? [{ ...node, strokePoints: points }]
                  : [];
            }),
          };
        }
        cursorPoint = local(event);
        schedule();
        return true;
      }
      if (gesture.pointEdit) {
        const hit = gesture.pointEdit;
        const p = local(event);
        if (Math.hypot(p.x - gesture.screen.x, p.y - gesture.screen.y) > 2)
          gesture.moved = true;
        if (!gesture.moved && !hit.edit) return true;
        const edit: StrokeEdit = {
          type: hit.edit?.type === 'insert' ? 'insert' : 'move',
          index: hit.edit?.type === 'insert' ? hit.index - 1 : hit.index,
          point: world(p),
        };
        const node = content.nodes.find((n) => n.id === hit.id);
        if (!node) return true;
        try {
          const next = editStroke(node, edit);
          const [replacement] = buildScene(
            { ...content, nodes: [next], connections: [] },
            styles,
          ).nodes;
          if (!replacement) throw new Error('Invalid point');
          preview = {
            ...scene,
            nodes: scene.nodes.map((n) =>
              n.id === node.id
                ? { ...replacement, paintOrder: n.paintOrder }
                : n,
            ),
          };
          hit.edit = edit;
          schedule();
        } catch {
          cancelGesture();
          setEditError('diagram.error.invalid');
        }
        return true;
      }
      if (gesture.kind === 'freehand' && gesture.points) {
        const points = gesture.points;
        for (const sample of [...(event.getCoalescedEvents?.() ?? []), event]) {
          const length = points.length;
          if (
            !appendInk(
              points,
              sampleInk(
                interaction.current.inkTool,
                world(local(sample)),
                sample,
                points.at(-1),
                sample.timeStamp -
                  (gesture.lastSampleTime ?? sample.timeStamp - 16),
                state.current.camera.zoom,
              ),
            )
          )
            return true;
          if (points.length > length) gesture.lastSampleTime = sample.timeStamp;
        }
        inkPreview(points);
        return true;
      }
      const p = local(event),
        raw = world(p);
      if (Math.hypot(p.x - gesture.screen.x, p.y - gesture.screen.y) > 3)
        gesture.moved = true;
      if (!gesture.moved) return true;
      const grid = state.current.grid,
        snap = grid.snap && !event.altKey;
      const point = snapPoint(raw, grid.spacing, snap);
      snapping =
        snap &&
        ['move', 'resize', 'insert', 'endpoint', 'bend'].includes(gesture.kind);
      gesture.snap = snap;
      if (
        gesture.kind === 'bend' &&
        gesture.edgeId &&
        gesture.grip !== undefined
      ) {
        const { edgeId, grip } = gesture;
        const grips = scene.connections.find((e) => e.id === edgeId)?.grips;
        if (!grips || !grips[grip] || !validConnectionPoint(point)) {
          gesture.points = undefined;
          preview = scene;
          return true;
        }
        const points = grips.map((p, i) => (i === grip ? point : p));
        gesture.points = points;
        preview = buildScene(
          {
            ...content,
            connections: content.connections.map((edge) =>
              edge.id === edgeId ? withBends(edge, points) : edge,
            ),
          },
          styles,
          project.datasets,
          { assets: project.assets, files: project.files },
        );
      } else if (
        gesture.kind === 'endpoint' &&
        gesture.edgeId &&
        gesture.endpoint
      ) {
        const edge = content.connections.find(
          (entry) => entry.id === gesture!.edgeId,
        );
        if (edge) {
          const endpoint = endpointAt(p, point);
          const updated = { ...edge };
          if (gesture.endpoint === 'source') {
            delete updated.sourceId;
            delete updated.sourcePoint;
            if ('id' in endpoint) updated.sourceId = endpoint.id;
            else updated.sourcePoint = { ...endpoint.point };
          } else {
            delete updated.targetId;
            delete updated.targetPoint;
            if ('id' in endpoint) updated.targetId = endpoint.id;
            else updated.targetPoint = { ...endpoint.point };
          }
          updated.extensions = {
            ...edge.extensions,
            [CONNECTION_KEY]: {
              ...readConnection(edge),
              version: 1,
              [gesture.endpoint === 'source' ? 'sourceAnchor' : 'targetAnchor']:
                endpoint.anchor,
            },
          };
          preview = buildScene(
            {
              ...content,
              connections: content.connections.map((entry) =>
                entry.id === updated.id ? updated : entry,
              ),
            },
            styles,
            project.datasets,
            { assets: project.assets, files: project.files },
          );
        }
      } else if (gesture.kind === 'move') {
        const delta = {
          x: raw.x - gesture.start.x,
          y: raw.y - gesture.start.y,
        };
        const join =
          !event.altKey &&
          gesture.originals.some((node) => isSwimlane(node.kind));
        gesture.geometries = movedGeometries(
          gesture.originals,
          delta,
          grid.spacing,
          snap && !join,
        );
        if (join) {
          // Judge the seam from the pointer's proposed placement, before grid rounding.
          const joined = snapSwimlaneMove(
            scene,
            gesture.geometries,
            8 / state.current.camera.zoom,
          );
          if (joined) {
            gesture.geometries = joined;
            snapping = true;
          } else if (snap) {
            gesture.geometries = movedGeometries(
              gesture.originals,
              delta,
              grid.spacing,
              true,
            );
          }
        }
      } else if (gesture.kind === 'rotate' && gesture.pivot) {
        const c = gesture.pivot;
        let degrees =
          ((Math.atan2(raw.y - c.y, raw.x - c.x) -
            Math.atan2(gesture.start.y - c.y, gesture.start.x - c.x)) *
            180) /
          Math.PI;
        if (event.shiftKey) degrees = Math.round(degrees / 15) * 15;
        gesture.geometries = rotatedGeometries(
          gesture.originals,
          degrees,
          true,
        );
      } else if (gesture.kind === 'resize' && gesture.originals[0]) {
        const n = gesture.originals[0];
        if (isDrawing(n.kind)) {
          const [a, b] = lineEndpoints(n.geometry);
          gesture.geometries = {
            [n.id]: {
              ...n.geometry,
              ...lineGeometry(
                gesture.handle === 'start' ? point : a,
                gesture.handle === 'end' ? point : b,
                gesture.handle === 'start' ? 'end' : 'start',
              ),
              ...(n.geometry.flipX !== undefined ? { flipX: false } : {}),
            },
          };
        } else
          gesture.geometries = {
            [n.id]: resizeGeometry(
              n.geometry,
              gesture.handle as ResizeHandle,
              point,
              event.shiftKey,
            ),
          };
      } else if (gesture.kind === 'marquee' || gesture.kind === 'insert') {
        const a =
          gesture.kind === 'insert'
            ? snapPoint(gesture.start, grid.spacing, snap)
            : gesture.start;
        const b = gesture.kind === 'insert' ? point : raw;
        marquee = {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          width: Math.abs(b.x - a.x),
          height: Math.abs(b.y - a.y),
        };
        if (
          gesture.kind === 'insert' &&
          isShapeKind(interaction.current.tool)
        ) {
          const tool = interaction.current.tool;
          gesture.geometry = isDrawing(tool)
            ? lineGeometry(a, b)
            : {
                ...marquee,
                width: Math.max(8, marquee.width),
                height: Math.max(8, marquee.height),
                rotation: 0,
              };
          if (event.shiftKey && !isDrawing(tool))
            gesture.geometry.height = gesture.geometry.width;
          const lane = isSwimlane(tool);
          const temporary: Node = {
            id: 'preview',
            kind: tool,
            layerId,
            geometry: gesture.geometry,
            content: {
              text: lane ? translate(locale, 'swimlane.newTitle') : '',
            },
            metadata: {},
            assetIds: [],
            dataBindings: [],
            extensions: initialShapeExtensions(tool),
          };
          const addition = buildScene(
            { ...content, nodes: [temporary], connections: [] },
            styles,
          );
          preview = {
            ...scene,
            nodes: [
              ...scene.nodes,
              ...addition.nodes.map((n) => ({
                ...n,
                paintOrder:
                  Math.max(
                    -1,
                    ...[...scene.nodes, ...scene.connections]
                      .filter(
                        (item) =>
                          item.layerOrder < n.layerOrder ||
                          (item.layerOrder === n.layerOrder &&
                            (!lane ||
                              ('kind' in item && isSwimlane(item.kind)))),
                      )
                      .map((item) => item.paintOrder),
                  ) + 0.5,
              })),
            ],
          };
          marquee = null;
        }
      }
      if (Object.keys(gesture.geometries).length)
        preview = transformScene(scene, content, gesture.geometries);
      schedule();
      return true;
    };
    const move = (event: PointerEvent) => {
      if (gesture?.stylus && gesture.id !== event.pointerId) return;
      cursorPoint = local(event);
      if (
        isDrawing(interaction.current.tool) ||
        (interaction.current.tool === 'freehand' &&
          isEraser(interaction.current.inkTool))
      )
        schedule();
      if (gesture?.id === event.pointerId) {
        if (gesture.kind === 'freehand' || gesture.kind === 'erase') {
          updateGesture(event);
          if (pointers.has(event.pointerId))
            pointers.set(event.pointerId, local(event));
          return;
        }
        pendingMove = event;
        schedule();
        if (pointers.has(event.pointerId))
          pointers.set(event.pointerId, local(event));
        return;
      }
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const before = [...pointers.values()],
        point = local(event);
      pointers.set(event.pointerId, point);
      const after = [...pointers.values()];
      if (before.length === 2)
        change(
          pinch(
            state.current.camera,
            [before[0], before[1]],
            [after[0], after[1]],
            size,
          ),
        );
      else if (before.length === 1)
        change(
          pan(state.current.camera, {
            x: point.x - previous.x,
            y: point.y - previous.y,
          }),
        );
    };
    const up = (event: PointerEvent) => {
      captures.delete(event.pointerId);
      if (gesture && gesture.id !== event.pointerId) {
        pointers.delete(event.pointerId);
        return;
      }
      pendingMove = null;
      if (event.type === 'pointerup') updateGesture(event);
      const done = gesture?.id === event.pointerId ? gesture : null;
      const selectionBounds = marquee;
      gesture = null;
      pointers.delete(event.pointerId);
      if (element.hasPointerCapture(event.pointerId))
        element.releasePointerCapture(event.pointerId);
      if (done && event.type === 'pointerup') {
        commit();
        if (done.erasing) {
          const changes = done.erasing.changes;
          if (
            changes.size &&
            interaction.current.onEdit({
              type: 'eraseInk',
              changes: [...changes].map(([id, points]) => ({ id, points })),
            })
          )
            interaction.current.select(
              selection.current.filter((id) => changes.get(id)?.length !== 0),
            );
        } else if (done.pointEdit) {
          const { id, index, edit } = done.pointEdit;
          if (
            !edit ||
            interaction.current.onEdit({ type: 'strokePoint', id, edit })
          ) {
            interaction.current.select([id]);
            setActivePoint({ id, index });
          }
        } else if (done.kind === 'freehand' && done.points)
          interaction.current.drawStroke(done.points);
        else if (
          done.kind === 'bend' &&
          done.edgeId &&
          done.moved &&
          done.points
        )
          interaction.current.onEdit({
            type: 'bends',
            id: done.edgeId,
            points: done.points,
          });
        else if (
          done.kind === 'endpoint' &&
          done.moved &&
          done.edgeId &&
          done.endpoint
        ) {
          const edge = content.connections.find(
            (entry) => entry.id === done.edgeId,
          );
          if (edge) {
            const p = local(event);
            const point = snapPoint(
              world(p),
              state.current.grid.spacing,
              state.current.grid.snap && !event.altKey,
            );
            const endpoint = endpointAt(p, point);
            const connectionOptions = readConnection(edge);
            interaction.current.onEdit({
              type: 'updateConnection',
              id: edge.id,
              options: {
                ...connectionOptions,
                [done.endpoint === 'source' ? 'sourceAnchor' : 'targetAnchor']:
                  endpoint.anchor,
              },
              style: resolveAppearance(edge, styles, CONNECTION_KEY),
              [done.endpoint]:
                'id' in endpoint
                  ? { nodeId: endpoint.id }
                  : { point: endpoint.point },
            });
          }
        } else if (
          (done.kind === 'move' ||
            done.kind === 'resize' ||
            done.kind === 'rotate') &&
          done.moved &&
          Object.keys(done.geometries).length
        )
          interaction.current.onEdit({
            type: 'transform',
            geometries: done.geometries,
          });
        else if (done.kind === 'marquee') {
          if (done.moved && selectionBounds)
            interaction.current.select([
              ...new Set([
                ...done.base,
                ...marqueeSelection(
                  scene,
                  selectionBounds,
                  state.current.camera.zoom,
                  (id, box) => renderer.labelIntersects(id, box),
                ),
              ]),
            ]);
          else if (!done.moved && done.single)
            interaction.current.select(
              toggleSelection(done.base, done.single, true),
            );
        } else if (done.kind === 'move' && !done.moved && done.single) {
          interaction.current.select([done.single]);
          if (
            !event.shiftKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            if (done.tableCell)
              interaction.current.editText(done.single, world(local(event)));
            else lastHit = done.single;
          }
        } else if (done.kind === 'insert') {
          const end = endpointAt(local(event));
          if (
            done.moved &&
            isDrawing(interaction.current.tool) &&
            'id' in end
          ) {
            const point = snapPoint(
              done.start,
              state.current.grid.spacing,
              state.current.grid.snap && !event.altKey,
            );
            interaction.current.connectEndpoints(
              { point, anchor: 'auto' },
              end,
            );
          } else
            interaction.current.insertAt(
              done.start,
              done.geometry,
              state.current.grid.snap && !event.altKey,
            );
        } else if (done.kind === 'link') {
          const p = local(event);
          const target = endpointAt(
            p,
            snapPoint(
              world(p),
              state.current.grid.spacing,
              state.current.grid.snap && !event.altKey,
            ),
          );
          const start = sourceRef.current
            ? { id: sourceRef.current, anchor: sourceAnchor.current }
            : done.linkStart;
          if (done.moved) {
            if (start) interaction.current.connectEndpoints(start, target);
            else interaction.current.link(null);
          } else if ('id' in target)
            interaction.current.link(target.id, target.anchor);
          else if (sourceRef.current)
            interaction.current.connectEndpoints(
              { id: sourceRef.current, anchor: sourceAnchor.current },
              target,
            );
          else interaction.current.link(null);
        }
      }
      if (event.type === 'pointercancel') interaction.current.link(null);
      resetPreview();
      if (!pointers.size) {
        element.classList.remove('panning');
        commit();
      }
    };
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        (event.target as Element).closest(
          '[data-direct-table], .drawing-minimap',
        )
      )
        return;
      if (helpShortcut(event)) {
        // Changing focus would discard the transient drawing in progress.
        if (gesture || pointers.size || keyboardStroke) event.preventDefault();
        return;
      }
      if (propertyDraft.current && event.key === 'Tab') return;
      if (
        propertyDraft.current &&
        !ZOOM_KEYS.includes(event.key) &&
        event.key !== ' ' &&
        !(
          (interaction.current.tool === 'pan' || spaceHeld.current) &&
          event.key in PAN_KEYS
        )
      ) {
        event.preventDefault();
        callbacks.current.prepare();
        return;
      }
      const active = interaction.current;
      if (ports.key(event)) return;
      if (
        event.target instanceof HTMLButtonElement &&
        event.target.dataset.portNode &&
        ['Enter', ' '].includes(event.key)
      ) {
        event.preventDefault();
        active.link(
          event.target.dataset.portNode,
          parsePortAnchor(event.target.dataset.portAnchor),
        );
        schedule();
        return;
      }
      if (
        event.key === 'Enter' &&
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        active.tool === 'select'
      ) {
        event.preventDefault();
        active.command('followLink');
        return;
      }
      const modifier = event.ctrlKey || event.metaKey;
      if (
        modifier &&
        event.altKey &&
        ['ArrowUp', 'ArrowDown'].includes(event.key)
      ) {
        event.preventDefault();
        active.command(
          event.key === 'ArrowUp'
            ? event.shiftKey
              ? 'front'
              : 'forward'
            : event.shiftKey
              ? 'back'
              : 'backward',
        );
        return;
      }
      const shortcut = editingShortcut(event);
      if (shortcut) {
        event.preventDefault();
        if (shortcut === 'selectAll') {
          cancelGesture();
          active.select(
            [...scene.nodes, ...scene.connections]
              .filter((n) => n.editable)
              .map((n) => n.id),
          );
        } else active.command(shortcut);
        return;
      }
      if (modifier || (event.altKey && !Object.hasOwn(PAN_KEYS, event.key)))
        return;
      if (
        active.tool === 'freehand' &&
        (active.inkTool === 'points' || isEraser(active.inkTool))
      ) {
        const remove = event.key === 'Delete' || event.key === 'Backspace';
        if (isEraser(active.inkTool) && remove) {
          event.preventDefault();
          const ids = scene.nodes
            .filter(
              (n) =>
                n.editable &&
                n.strokePoints &&
                renderer.hasNode(n.id) &&
                selection.current.includes(n.id),
            )
            .map((n) => n.id);
          if (ids.length && active.onEdit({ type: 'delete', ids }))
            active.select([]);
          return;
        }
        if (active.inkTool === 'points' && !modifier) {
          const direction: Point | undefined = Object.hasOwn(
            PAN_KEYS,
            event.key,
          )
            ? PAN_KEYS[event.key as keyof typeof PAN_KEYS]
            : undefined;
          if (
            remove ||
            direction ||
            ['Insert', 'Enter', 'PageUp', 'PageDown', 'Home', 'End'].includes(
              event.key,
            )
          ) {
            event.preventDefault();
            if (gesture) return;
            if (!active.pointCount) {
              if (event.key === 'Enter') {
                const first = scene.nodes.find(
                  (n) => n.editable && n.strokePoints && renderer.hasNode(n.id),
                );
                if (first) active.select([first.id]);
              }
            } else if (remove) active.changePoint('remove');
            else if (event.key === 'Insert') active.changePoint('insert');
            else if (direction) {
              const step = event.shiftKey ? 10 : 1;
              active.changePoint({
                x: direction.x * step,
                y: direction.y * step,
              });
            } else if (event.key === 'Home') active.choosePoint(0);
            else if (event.key === 'End')
              active.choosePoint(active.pointCount - 1);
            else
              active.choosePoint(
                (active.pointIndex +
                  (event.key === 'PageUp' ? -1 : 1) +
                  active.pointCount) %
                  active.pointCount,
              );
            return;
          }
        }
        if (remove || event.key === 'Enter') {
          event.preventDefault();
          return;
        }
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        active.command('delete');
        return;
      }
      if (event.key === 'Enter' && active.tool === 'freehand') {
        event.preventDefault();
        if (keyboardStroke) {
          const points = keyboardStroke;
          keyboardStroke = null;
          active.drawStroke(points);
          resetPreview();
        } else {
          keyboardStroke = [
            { x: state.current.camera.x, y: state.current.camera.y },
          ];
          inkPreview(keyboardStroke);
        }
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        commit();
        if (isShapeKind(active.tool)) {
          if (isDrawing(active.tool) && sourceRef.current)
            active.connectEndpoints(
              { id: sourceRef.current, anchor: sourceAnchor.current },
              endpointAt(center(), state.current.camera),
            );
          else if (!sourceRef.current) active.insertAt(state.current.camera);
        } else active.command('properties');
        return;
      }
      const directions: Record<string, Point> = PAN_KEYS;
      if (directions[event.key]) {
        event.preventDefault();
        const direction = directions[event.key];
        if (active.tool === 'freehand' && keyboardStroke) {
          const last = keyboardStroke.at(-1)!;
          const step = event.shiftKey ? 10 : 1;
          if (
            appendInk(keyboardStroke, {
              x: last.x + direction.x * step,
              y: last.y + direction.y * step,
            })
          )
            inkPreview(keyboardStroke);
          return;
        }
        const nodes = content.nodes.filter(
          (n) =>
            selection.current.includes(n.id) &&
            scene.nodes.some((s) => s.id === n.id && s.editable),
        );
        if (nodes.length && active.tool === 'select') {
          const distance =
            (state.current.grid.snap && !event.altKey
              ? state.current.grid.spacing
              : 1) * (event.shiftKey ? 10 : 1);
          active.onEdit({
            type: 'move',
            ids: nodes.map((n) => n.id),
            delta: { x: direction.x * distance, y: direction.y * distance },
            spacing: state.current.grid.spacing,
            snap: state.current.grid.snap && !event.altKey,
          });
        } else {
          const distance = event.shiftKey ? 160 : 40;
          change(
            pan(state.current.camera, {
              x: -direction.x * distance,
              y: -direction.y * distance,
            }),
          );
          commit();
        }
      } else if (ZOOM_KEYS.includes(event.key)) {
        event.preventDefault();
        controls.current?.camera(
          event.key === '-'
            ? 'out'
            : event.key === '0'
              ? 'reset'
              : event.key === 'Home'
                ? 'fit'
                : 'in',
        );
      } else if (event.key === ' ') {
        event.preventDefault();
        spaceHeld.current = true;
        element.classList.add('hand-ready');
      }
    };
    const spaceDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        event.key === ' ' &&
        !(
          event.target instanceof Element &&
          event.target.closest(
            'input, textarea, select, .drawing-minimap, [role=listbox], dialog, [contenteditable="true"]',
          )
        )
      )
        spaceHeld.current = true;
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.key === ' ') {
        spaceHeld.current = false;
        element.classList.remove('hand-ready');
      }
    };
    const blur = () => {
      const active = !!gesture || !!pointers.size || !!keyboardStroke;
      cancelGesture();
      element.classList.remove('hand-ready', 'panning');
      const captured = [...captures];
      captures.clear();
      pointers.clear();
      for (const id of captured)
        if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
      commit();
      return active;
    };
    cancelInput.current = blur;
    const windowBlur = () => {
      spaceHeld.current = false;
      blur();
      interaction.current.link(null);
    };
    const doubleClick = (event: MouseEvent) => {
      if (
        interaction.current.tool !== 'select' ||
        event.button !== 0 ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !lastHit ||
        lastHit !== previousHit ||
        (event.target as Element).closest(
          '[data-direct-table], .drawing-minimap',
        )
      )
        return;
      interaction.current.editText(lastHit, world(local(event)));
    };
    const portClick = (event: MouseEvent) => {
      const button = (event.target as Element).closest<HTMLButtonElement>(
        '[data-port-node]',
      );
      if (button && event.detail === 0)
        interaction.current.link(
          button.dataset.portNode!,
          parsePortAnchor(button.dataset.portAnchor),
        );
    };
    element.addEventListener('click', portClick);
    element.addEventListener('dblclick', doubleClick);
    const observer = new ResizeObserver(() => {
      const next = measure();
      // A resized surface changes local pointer coordinates; end the old gesture.
      if (next.width !== size.width || next.height !== size.height) blur();
      size = next;
      schedule();
    });
    observer.observe(element);
    element.addEventListener('wheel', wheel, { passive: false });
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    element.addEventListener('lostpointercapture', up);
    element.addEventListener('keydown', key);
    element.addEventListener('keyup', keyup);
    element.addEventListener('blur', blur);
    window.addEventListener('keydown', spaceDown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', windowBlur);
    render();
    return () => {
      blur();
      element.removeEventListener('click', portClick);
      element.removeEventListener('dblclick', doubleClick);
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      controls.current = null;
      cancelInput.current = () => false;
      element.removeEventListener('wheel', wheel);
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
      element.removeEventListener('lostpointercapture', up);
      element.removeEventListener('keydown', key);
      element.removeEventListener('keyup', keyup);
      element.removeEventListener('blur', blur);
      window.removeEventListener('keydown', spaceDown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', windowBlur);
      renderer.clear();
      ports.clear();
    };
    // Content transactions replace the scene; navigation retains the current scene.
  }, [
    content,
    scene,
    locale,
    layerId,
    styles,
    project.datasets,
    project.assets,
    project.files,
  ]);
  useEffect(() => {
    if (minimap && objects) controls.current?.refresh();
  }, [minimap, objects]);
  useEffect(() => {
    // controls.current now belongs to the new scene. A queued animation
    // frame may still see the previous scene during a dock resize.
    if (!fitAfterDiagram.current) return;
    fitAfterDiagram.current = false;
    controls.current?.camera('fit');
  }, [scene, sourceVersion]);
  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.selectOnly) {
      interaction.current.activate('select');
      interaction.current.select([focusTarget.id]);
      controls.current?.focus();
    } else if (!controls.current?.target(focusTarget.id)) {
      setFeedback('links.missing');
    }
    onTargetApplied();
  }, [focusTarget, onTargetApplied]);
  useEffect(() => {
    if (!expanded) return;
    const root =
      stage.current!.closest<HTMLElement>('.canvas-workbook') ?? stage.current!;
    const previous = document.activeElement as HTMLElement | null;
    const hidden: { element: HTMLElement; inert: boolean }[] = [];
    let branch: HTMLElement = root;
    while (branch.parentElement) {
      for (const sibling of branch.parentElement.children)
        if (sibling !== branch && sibling instanceof HTMLElement) {
          hidden.push({ element: sibling, inert: sibling.inert });
          sibling.inert = true;
        }
      branch = branch.parentElement;
    }
    if (!root.contains(document.activeElement))
      root
        .querySelector<HTMLElement>(
          '.expanded-workbench-tools button:not(:disabled)',
        )
        ?.focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('dialog[open]')
      )
        return;
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        if (
          cancelInput.current() ||
          interaction.current.tool !== 'select' ||
          selection.current.length
        ) {
          interaction.current.select([]);
          interaction.current.activate('select');
          return;
        }
        setExpanded(false);
      }
      if (event.key !== 'Tab') return;
      const focusable = [
        ...root.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [contenteditable="true"], [tabindex="0"]',
        ),
      ].filter(
        (element) =>
          (element.tabIndex >= 0 ||
            (element.isContentEditable && !element.hasAttribute('tabindex'))) &&
          element.getClientRects().length &&
          element.checkVisibility() &&
          !element.closest('[inert]'),
      );
      const first = focusable[0],
        last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    root.addEventListener('keydown', keydown);
    return () => {
      root.removeEventListener('keydown', keydown);
      for (const item of hidden) item.element.inert = item.inert;
      if (!root.classList.contains('canvas-workbook-expanded')) {
        const trigger = document.querySelector<HTMLElement>(
          '.office-quickbar [data-workbench-control="expand"]:not(:disabled)',
        );
        if (trigger) trigger.focus({ preventScroll: true });
        else if (previous?.isConnected) previous.focus();
      }
    };
  }, [expanded, setExpanded]);
  useEffect(() => {
    controls.current?.refresh();
  }, [source, tool, candidates, inkTool, pointIndex, pointTarget]);
  function updateGrid(next: typeof grid) {
    state.current = { ...state.current, grid: next };
    setGrid(next);
    controls.current?.settings();
  }
  const inEditor =
    sourceDirty || docks.visible('editor') || docks.visible('chat');
  // A chat beside the canvas must not turn a saved diagram into a preview.
  const liveEditor =
    !nativeCode &&
    (sourceDirty || (pane === 'editor' && docks.visible('editor')));
  const editingItem =
    page.nodes.find((node) => node.id === editing) ??
    page.connections.find((edge) => edge.id === editing);
  return (
    <div
      id={`sheet-page-${page.id}`}
      role="tabpanel"
      aria-label={page.title}
      className={`office-canvas-layout ${expanded ? 'expanded-workbench' : ''} ${inspectorOpen ? '' : 'properties-hidden'} ${inEditor ? 'source-open' : ''}`}
      onKeyDown={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest(
            'dialog, .source-editor, .source-chat, .inspector-tabs',
          )
        )
          return;
        if (event.key === 'Escape' && previewing.current) {
          event.preventDefault();
          event.stopPropagation();
          previewArrangement(null);
          const details = (event.target as HTMLElement).closest('details');
          if (details) details.open = false;
          return;
        }
        if (
          event.key === 'Escape' &&
          !inline &&
          (cancelInput.current() ||
            tool !== 'select' ||
            selected.length ||
            contextMenu)
        ) {
          event.preventDefault();
          event.stopPropagation();
          activate('select');
          select([]);
        }
      }}
    >
      {networkProperties && (
        <NetworkPropertiesDialog
          {...networkProperties}
          locale={locale}
          apply={onEdit}
          close={() => setNetworkProperties(null)}
        />
      )}
      {networkPreview && (
        <NetworkLayoutDialog
          {...networkPreview}
          project={project}
          locale={locale}
          apply={onEdit}
          close={() => setNetworkPreview(null)}
        />
      )}
      {expanded && (
        <div
          className="expanded-workbench-tools"
          role="toolbar"
          aria-label={t('office.workbenchTools')}
        >
          <WorkbenchControls
            locale={locale}
            expanded
            navigator={navigatorOpen}
            properties={inspectorOpen}
            objects={objects}
            onNavigator={onNavigate}
            onProperties={toggleProperties}
            onObjects={toggleObjects}
            onExpand={() => {
              if (prepare()) setExpanded(false);
            }}
          />
          <span className="expanded-workbench-title" dir="auto">
            {documentTitle} / {page.title}
          </span>
          <button className="button compact" onClick={onShowHelp}>
            {t('canvas.help')}
          </button>
        </div>
      )}
      <section
        ref={stage}
        inert={sourceDirty}
        className={`canvas-stage interactive-stage ${expanded ? 'canvas-expanded' : ''}`}
        aria-label={t('workspace.canvas')}
      >
        <div className="canvas-toolbar">
          {expanded && (
            <button className="button compact" onClick={onNavigate}>
              {t('office.navigation')}
            </button>
          )}
          <span>
            <span dir="auto">{documentTitle}</span>
            <span className="breadcrumb-separator">/</span>
            <span dir="auto">{page.title}</span>
          </span>
          <div className="canvas-header-actions">
            <button className="button compact" onClick={onShowHelp}>
              {t('canvas.help')}
            </button>
            <button
              className="button compact"
              aria-pressed={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {t(expanded ? 'canvas.restore' : 'canvas.expand')}
            </button>
          </div>
        </div>
        <DiagramTools
          portNodes={scene.nodes}
          paletteRef={palette}
          focusCanvas={focusCanvas}
          page={page}
          locale={locale}
          tool={tool}
          source={source}
          candidates={candidates}
          layerId={layerId}
          setLayer={(id) => {
            cancelInput.current();
            setSource(null);
            lastStroke.current = null;
            setLayerId(id);
          }}
          activate={activate}
          link={link}
          options={options}
          setOptions={setOptions}
          repeat={repeat}
          setRepeat={setRepeat}
          inkTool={inkTool}
          inkOptions={{
            combine,
            diameter,
            resize: setDiameter,
            toggle: () => {
              lastStroke.current = null;
              setCombine(!combine);
            },
            separate: () => {
              if (tool !== 'freehand' || inkTool === 'points')
                activate('freehand');
              lastStroke.current = null;
              select([]);
              focusCanvas();
            },
          }}
          pointControls={
            pointTarget
              ? {
                  index: pointIndex,
                  count: pointCount,
                  canInsert: !!pointCommand(pointTarget, pointIndex, 'insert'),
                  pick: choosePoint,
                  insert: () => changePoint('insert'),
                  remove: () => changePoint('remove'),
                }
              : undefined
          }
          ink={ink}
          setInk={(next) => {
            lastStroke.current = null;
            (tool === 'freehand' && inkTool === 'highlighter'
              ? setMarker
              : setPen)(next);
          }}
        />
        <div
          className="editing-toolbar"
          role="group"
          aria-label={t('editing.actions')}
        >
          <button
            className="button compact"
            disabled={!history.undo}
            title={t('editing.undoHelp')}
            onClick={() => command('undo')}
          >
            {t('editing.undo')}
          </button>
          <button
            className="button compact"
            disabled={!history.redo}
            title={t('editing.redoHelp')}
            onClick={() => command('redo')}
          >
            {t('editing.redo')}
          </button>
          <span className="selection-count" role="status">
            {translate(locale, 'editing.selected', {
              count: editableSelection.length,
            })}
          </span>
          {selectedLink.state !== 'none' && (
            <button
              className="button compact"
              title={linkDescription(selected[0])}
              disabled={
                navigation?.busy ||
                selectedLink.state !== 'ready' ||
                editableSelection.length !== 1
              }
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => command('followLink')}
            >
              {t('links.open')}
            </button>
          )}
          {!!editableSelection.length && (
            <>
              <button
                className="button compact"
                onClick={() => command('properties')}
              >
                {t('diagram.properties')}
              </button>
              {editableSelection.length === 1 && (
                <button
                  className="button compact"
                  onClick={() => pick(editableSelection[0], true)}
                >
                  {t(selectedChart ? 'chart.edit' : 'rich.edit')}
                </button>
              )}
              <button
                className="button compact"
                disabled={!editableSelection.length}
                onClick={() => command('duplicate')}
              >
                {t('editing.duplicate')}
              </button>
              <button
                className="button compact"
                disabled={!editableSelection.length}
                onClick={() => command('delete')}
              >
                {t('editing.delete')}
              </button>
            </>
          )}
          <button
            className="button compact"
            onClick={toggleObjects}
            aria-expanded={objects}
          >
            {t('format.objects')}
          </button>
          <button
            className="button compact"
            disabled={!hasClipboard}
            onClick={() => command('paste')}
          >
            {t('editing.paste')}
          </button>
          {selectedNodes >= 2 && (
            <details
              className="selection-align"
              onToggle={(e) => {
                if (!e.currentTarget.open) previewArrangement(null);
              }}
            >
              <summary>{t('format.align')}</summary>
              <div>
                <p className="arrange-help">{t('arrange.alignHelp')}</p>
                <fieldset>
                  <legend>{t('arrange.align')}</legend>
                  {(
                    [
                      'left',
                      'center',
                      'right',
                      'top',
                      'middle',
                      'bottom',
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode}
                      className="button compact"
                      onMouseEnter={() => previewArrangement(mode)}
                      onMouseLeave={() => previewArrangement(null)}
                      onFocus={() => previewArrangement(mode)}
                      onBlur={() => previewArrangement(null)}
                      onClick={() => command(mode)}
                    >
                      {t(`editing.align.${mode}`)}
                    </button>
                  ))}
                </fieldset>
                <fieldset>
                  <legend>{t('arrange.distribute')}</legend>
                  <p className="arrange-help">{t('arrange.distributeHelp')}</p>
                  {(['horizontal', 'vertical'] as const).map((mode) => (
                    <button
                      key={mode}
                      className="button compact"
                      disabled={selectedNodes < 3}
                      onMouseEnter={() => previewArrangement(mode)}
                      onMouseLeave={() => previewArrangement(null)}
                      onFocus={() => previewArrangement(mode)}
                      onBlur={() => previewArrangement(null)}
                      onClick={() => command(mode)}
                    >
                      {t(`editing.align.${mode}`)}
                    </button>
                  ))}
                </fieldset>
                <fieldset>
                  <legend>{t('arrange.tidy')}</legend>
                  <p className="arrange-help">{t('arrange.tidyHelp')}</p>
                  <button
                    className="button compact"
                    onMouseEnter={() => previewArrangement('tidy')}
                    onMouseLeave={() => previewArrangement(null)}
                    onFocus={() => previewArrangement('tidy')}
                    onBlur={() => previewArrangement(null)}
                    onClick={() => command('tidy')}
                  >
                    {t('arrange.tidy')}
                  </button>
                </fieldset>
                <fieldset>
                  <legend>{t('arrange.automatic')}</legend>
                  <p className="arrange-help">{t('arrange.automaticHelp')}</p>
                  {automaticLayoutActions.map((action) => (
                    <button
                      key={action}
                      className="button compact"
                      onMouseEnter={() => previewArrangement(action)}
                      onMouseLeave={() => previewArrangement(null)}
                      onFocus={() => previewArrangement(action)}
                      onBlur={() => previewArrangement(null)}
                      onClick={() => command(action)}
                    >
                      {t(`arrange.${action}`)}
                    </button>
                  ))}
                </fieldset>
              </div>
            </details>
          )}
          {editableSelection.length > 0 && (
            <details className="selection-stack">
              <summary>{t('stack.heading')}</summary>
              <div>
                <p className="field-help">{t('stack.help')}</p>
                {(['forward', 'backward', 'front', 'back'] as const).map(
                  (action) => (
                    <button
                      key={action}
                      className="button compact"
                      onClick={() => {
                        command(action);
                      }}
                    >
                      {t(`stack.${action}`)}
                    </button>
                  ),
                )}
              </div>
            </details>
          )}
          <button
            className="button compact"
            aria-label={t('editing.more')}
            onClick={(e) => setContextMenu(menuAnchor(e.currentTarget))}
          >
            {'⋯'}
          </button>
        </div>
        {objects && (
          <DrawingNavigation
            scene={scene}
            page={page}
            selected={selected}
            locale={locale}
            pick={(id, source) => pick(id, false, undefined, source)}
            showCode={() => {
              if (prepare() && switchPane('editor')) {
                setNativeCode(true);
                requestReveal((n) => n + 1);
              }
            }}
            fit={() => {
              if (prepare()) controls.current?.frame();
            }}
            minimap={minimap}
            toggle={() => setMinimap((value) => !value)}
          />
        )}
        {feedback && (
          <p className="diagram-guidance" role="status">
            {t(feedback)}
          </p>
        )}
        {editError && (
          <p className="canvas-disclosure" role="alert">
            {t(editError)}
          </p>
        )}
        {editing &&
          textEdit?.target === 'floating' &&
          editingItem &&
          !useTextPanel && (
            <InlineText
              key={`${editing}:${JSON.stringify(textRegion)}`}
              item={editingItem}
              styles={styles}
              locale={locale}
              anchor={textAnchor}
              focusRequest={textEdit}
              region={textRegion}
              onApply={onEdit}
              onClose={(restoreFocus) => {
                closeEditing();
                if (restoreFocus) focusCanvas();
              }}
            />
          )}
        {directTable && directTableRegions?.type === 'table' && (
          <CanvasTableEditor
            key={directTable.id}
            item={directTable}
            value={directTableRegions}
            base={resolveAppearance(directTable, styles)}
            locale={locale}
            host={host}
            initialCell={
              textRegion?.type === 'table-cell'
                ? textRegion
                : { row: 0, column: 0 }
            }
            onEdit={onEdit}
            onClose={closeEditing}
            onHistory={onHistory}
          />
        )}
        <div
          ref={host}
          onPointerDownCapture={(event) => {
            if (propertyDraft.current && tool !== 'pan' && !spaceHeld.current) {
              event.preventDefault();
              event.stopPropagation();
              prepare();
            }
          }}
          onContextMenu={(event) => {
            if (
              (event.target as Element).closest(
                '[data-direct-table], .drawing-minimap',
              )
            )
              return;
            event.preventDefault();
            if (!prepare()) return;
            const id =
              (event.target as Element)
                .closest('[data-node-id],[data-connection-id]')
                ?.getAttribute('data-node-id') ??
              (event.target as Element)
                .closest('[data-connection-id]')
                ?.getAttribute('data-connection-id');
            cancelInput.current();
            if (id && !selection.current.includes(id)) select([id]);
            else if (!id) select([]);
            setContextMenu(menuAnchor(event.currentTarget, event));
          }}
          onKeyDown={(event) => {
            if ((event.target as Element).closest('.drawing-minimap')) return;
            if (
              event.key === 'ContextMenu' ||
              (event.shiftKey && event.key === 'F10')
            ) {
              event.preventDefault();
              setContextMenu(menuAnchor(event.currentTarget));
            }
          }}
          className={`interactive-canvas ${tool === 'select' ? 'select-active' : tool !== 'pan' ? 'tool-active' : ''}`}
          tabIndex={0}
          role="region"
          aria-label={t('canvas.navigation')}
          aria-describedby={`${patternId}-hint`}
        >
          <svg className="canvas-svg" aria-hidden="true">
            <defs>
              <pattern
                ref={pattern}
                id={patternId}
                patternUnits="userSpaceOnUse"
                width={24}
                height={24}
              >
                <circle cx={1} cy={1} r={1} className="grid-dot" />
              </pattern>
            </defs>
            <rect
              ref={gridRect}
              width="100%"
              height="100%"
              fill={`url(#${patternId})`}
            />
            <g ref={drawing} />
            <g ref={inkOverlay} className="ink-overlay" />
          </svg>
          <div
            ref={portRoot}
            className="connection-ports"
            role="group"
            aria-label={t('ports.heading')}
          />
          {(tool === 'select' || tool === 'pan') &&
            !page.nodes.length &&
            !page.connections.length && (
              <div className="canvas-welcome">
                <h2>{t('canvas.emptyTitle')}</h2>
                <p>{t('canvas.emptyDescription')}</p>
              </div>
            )}
          {objects && minimap && (
            <Minimap
              ref={map}
              scene={scene}
              selected={selected}
              locale={locale}
              move={(target, relative) => {
                if (prepare()) controls.current?.move(target, relative);
              }}
              close={() => {
                setMinimap(false);
                focusCanvas();
              }}
            />
          )}
          <p
            className={`canvas-hint ${page.nodes.length ? 'with-content' : ''}`}
            id={`${patternId}-hint`}
          >
            {t('canvas.hint')}
          </p>
        </div>
        {contextMenu && (
          <ContextMenu
            anchor={contextMenu}
            label={t('editing.actions')}
            onClose={() => {
              previewArrangement(null);
              setContextMenu(null);
            }}
          >
            {!editableSelection.length && (
              <button
                role="menuitem"
                disabled={
                  !scene.nodes.some((item) => item.editable) &&
                  !scene.connections.some((item) => item.editable)
                }
                onClick={() => command('selectAll')}
              >
                {t('office.selectAll')}
              </button>
            )}
            {selectedLink.state !== 'none' && (
              <button
                role="menuitem"
                disabled={
                  navigation?.busy ||
                  selectedLink.state !== 'ready' ||
                  editableSelection.length !== 1
                }
                title={linkDescription(selected[0])}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => command('followLink')}
              >
                {t('links.open')}
              </button>
            )}
            {editableSelection.length === 1 && (
              <button role="menuitem" onClick={() => command('text')}>
                {t(selectedChart ? 'chart.edit' : 'rich.edit')}
              </button>
            )}
            {selectedLane && (
              <button
                role="menuitem"
                onClick={() => command('selectLaneContents')}
              >
                {t('swimlane.selectContents')}
              </button>
            )}
            {(['properties', 'duplicate', 'delete', 'copy', 'paste'] as const)
              .filter((action) =>
                action === 'paste'
                  ? hasClipboard
                  : editableSelection.length > 0,
              )
              .map((action) => (
                <button
                  key={action}
                  role="menuitem"
                  onClick={() => {
                    command(action);
                  }}
                >
                  {t(
                    action === 'properties'
                      ? 'diagram.properties'
                      : `editing.${action}`,
                  )}
                </button>
              ))}
            {editableSelection.some((id) =>
              scene.nodes.some((n) => n.id === id),
            ) && (
              <Submenu label={t('transform.heading')}>
                {transformActions.map((action) => (
                  <button
                    key={action}
                    role="menuitem"
                    onClick={() => command(action)}
                  >
                    {t(`transform.${action}`)}
                  </button>
                ))}
              </Submenu>
            )}
            {editableSelection.length > 0 && <div role="separator" />}
            {editableSelection.length > 0 && (
              <Submenu label={t('stack.heading')}>
                {(['forward', 'backward', 'front', 'back'] as const).map(
                  (action) => (
                    <button
                      key={action}
                      role="menuitem"
                      data-stack={action}
                      onClick={handleStack}
                    >
                      {t(`stack.${action}`)}
                    </button>
                  ),
                )}
              </Submenu>
            )}
            {selectedNodes >= 2 && (
              <>
                <button role="menuitem" onClick={() => command('tidy')}>
                  {t('arrange.tidy')}
                </button>
                <Submenu label={t('arrange.automatic')}>
                  {automaticLayoutActions.map((action) => (
                    <button
                      key={action}
                      role="menuitem"
                      onMouseEnter={() => previewArrangement(action)}
                      onMouseLeave={() => previewArrangement(null)}
                      onFocus={() => previewArrangement(action)}
                      onBlur={() => previewArrangement(null)}
                      onClick={() => command(action)}
                    >
                      {t(`arrange.${action}`)}
                    </button>
                  ))}
                </Submenu>
              </>
            )}
          </ContextMenu>
        )}
        <div className="canvas-navigation canvas-options">
          <ZoomControls
            locale={locale}
            output={percent}
            onZoom={(action) => controls.current?.camera(action)}
          />
          <div className="canvas-grid-controls">
            <button
              className="button compact"
              aria-pressed={grid.visible}
              disabled={!initial.writable}
              onClick={() => updateGrid({ ...grid, visible: !grid.visible })}
            >
              {t('canvas.grid')}
            </button>
            <button
              className="button compact"
              aria-pressed={grid.snap}
              title={t('canvas.snapHelp')}
              disabled={!initial.writable}
              onClick={() => updateGrid({ ...grid, snap: !grid.snap })}
            >
              {t('canvas.snap')}
            </button>
            <label className="canvas-spacing" title={t('canvas.spacing')}>
              <span>
                <Icon name="spacing" />
                <span>{t('canvas.spacing')}</span>
              </span>
              <input
                aria-label={t('canvas.spacing')}
                type="number"
                min={1}
                max={1024}
                step={1}
                value={grid.spacing}
                disabled={!initial.writable}
                onChange={(event) => {
                  const spacing = event.currentTarget.valueAsNumber;
                  if (spacing >= 1 && spacing <= 1024)
                    updateGrid({ ...grid, spacing });
                }}
              />
            </label>
          </div>
        </div>
        {limited && (
          <p className="canvas-disclosure" role="status">
            {t('canvas.limited')}
          </p>
        )}
        {(!initial.writable || initial.adjusted) && (
          <p className="canvas-disclosure" role="status">
            {t(initial.writable ? 'canvas.adjusted' : 'canvas.future')}
          </p>
        )}
      </section>
      <div ref={setProjection} className="source-projection" />
      <InspectorDocks
        locale={locale}
        docks={docks}
        onSelect={switchPane}
        dirty={sourceDirty}
        propertyDirty={propertyDirty}
        propertyRoot={propertyRoot}
        onClose={toggleProperties}
        onFinish={focusCanvas}
        editor={setEditorHost}
        chat={setChatHost}
      >
        {sourceDirty && !docks.visible('editor') && (
          <button
            className="button source-return"
            onClick={() => switchPane('editor')}
          >
            {t('source.pending')}
          </button>
        )}
        {propertyDirty && (
          <p className="office-draft-note" role="status">
            {t('office.unapplied')}
          </p>
        )}
        <div className="office-property-scroll" inert={sourceDirty}>
          {selectedLink.state !== 'none' && (
            <button
              className="button compact"
              title={linkDescription(selected[0])}
              disabled={
                propertyDirty ||
                navigation?.busy ||
                selectedLink.state !== 'ready' ||
                editableSelection.length !== 1
              }
              onClick={() => command('followLink')}
            >
              {t('links.open')}
            </button>
          )}
          {propertyId && propertyItem ? (
            <ElementDialog
              portNodes={scene.nodes}
              panel
              project={project}
              key={`${propertyId}:${propertyReset}`}
              page={page}
              styles={styles}
              id={propertyId}
              focusText={
                textEdit?.target === 'panel' && textEdit.id === propertyId
                  ? textEdit
                  : undefined
              }
              grips={scene.connections.find((e) => e.id === propertyId)?.grips}
              locale={locale}
              onApply={commitEdit}
              onCancel={resetProperties}
              onDraftChange={reportPropertyDraft}
              onEditChart={() => pick(propertyId, true)}
            />
          ) : !inline && editableSelection.length > 1 ? (
            <FormatSelection
              panel
              ids={editableSelection}
              page={page}
              styles={styles}
              locale={locale}
              onApply={onEdit}
              onClose={() => {
                setFormatting(null);
                setPane(null);
              }}
            />
          ) : (
            <>
              <p className="office-property-hint">
                {t(inline ? 'office.inlineEditing' : 'office.selectElement')}
              </p>
              {projectDetails}
            </>
          )}
        </div>
      </InspectorDocks>
      {(inEditor || ai?.active) && (
        <DiagramEditor
          version={sourceVersion}
          locale={locale}
          busy={Boolean(
            navigation?.busy || propertyDirty || textEdit || source,
          )}
          page={page}
          project={project}
          editor={editorHost}
          chat={chatHost}
          preview={liveEditor ? projection : null}
          previewZoom={previewZoom}
          nativeCode={nativeCode}
          onNativeCode={setNativeCode}
          showPageCode={liveCodeVisible}
          revealRequest={revealRequest}
          selected={selected.length === 1 ? selected[0] : null}
          onImportPage={onImportPage}
          onExportPage={onExportPage}
          onPageCode={(base, text, group) => {
            if (
              propertyDraft.current ||
              textEdit ||
              sourceRef.current ||
              controls.current?.hasPendingInput()
            )
              throw new Error('conflict');
            return onPageCode(base, text, group);
          }}
          onChangePane={() => switchPane('editor')}
          onDirty={reportSourceDraft}
          onApply={(change, fit) => {
            if (propertyDraft.current || !onDiagramChange(change)) return false;
            reportSourceDraft(false);
            if (change.live || change.schedule) {
              fitAfterDiagram.current = !!fit;
              return true;
            }
            setPane('properties');
            select([]);
            fitAfterDiagram.current = change.destination === 'current';
            return true;
          }}
        />
      )}
    </div>
  );
}
