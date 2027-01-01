import { DraftContext, DraftSession } from './draft-session';
import { AiRecoveryDialog } from './ai-recovery';
import { desktopRecovery, useBatchReceipts } from './ai-receipts';
import { useAi } from './ai-context';
import { AiChat } from './ai-chat';
import { LibraryDock } from './inspector-tabs';
import { usePaneHost } from './docks';
import {
  useWorkspaceLayout,
  LayoutContext,
  viewBars,
  labels as barLabels,
} from './workspace-layout';
import { PanelDivider } from './panel-divider';
import { KeyboardShortcuts } from './keyboard-shortcuts';
import {
  editingShortcut,
  shortcutKey,
  helpShortcut,
  fieldShortcutTarget,
  isMacPlatform,
} from './shortcuts';
import { InfoDisclosure } from './info-disclosure';
import {
  canPickProjectFile,
  projectFilename,
  savePickedProject,
} from './browser-save';
import { StartPage } from './start-page';
import { receipt, newer, type Receipt } from './marketplace-revisions';
import { MarketplaceBrowser } from './marketplace-browser';
import {
  languagePacks,
  parseLanguagePack,
  PackError,
  readLanguageFile,
} from './language-packs';
import {
  installedThemes,
  installTheme,
  selectedTheme,
  themeName,
  removeTheme,
  type InstalledTheme,
} from './palette-library';
import { type PersonalPalette } from './interface-colors';
import {
  downloadOffer,
  languageIdentity,
  parseAppearanceFile,
  projectTemplateSource,
  type Offer,
} from './marketplace';
import { WorkbenchControls } from './workbench-controls';
import { WorkbookTabs } from './workbook-tabs';
import { StorageSettings } from './storage-settings';
import { OfficeMenubar, type OfficeMenuItem } from './office-menu';
import type { PaletteControl } from './interface-palette-picker';
import { OfficeSettings } from './office-settings';
import { LicenseDialog } from './license-dialog';
import { DesktopUpdateSettings } from './desktop-update-settings';
import { useDesktopUpdates, type UpdateStatus } from './desktop-updates';
import { WebUpdateNotice } from './web-update-notice';
import type { GuiScale, Theme } from './preferences';
import { NativeOpen } from './native-open';
import { NavigationContext, type AssistantTool } from './navigation-context';
import { orderedProjects, useProjectOrder } from './project-order';
import { ProjectTree, type ProjectAction } from './project-tree';
import {
  applyLibraryBatch,
  draftLocation,
  resolveDrop,
  validateSelection,
  type LibraryActions,
  type LibraryRow,
} from './library-batch';
import type { EmptyTrashActions } from './empty-trash';
import { ProjectData } from './project-data';
import { ChartInsertDialog, ChartSettingsDialog } from './chart-settings';
import { importArtwork } from './artwork-import';
import {
  DiagramExportDialog,
  type DiagramExportSelection,
} from './diagram-export-dialog';
import { DrawioDialog } from './drawio-dialog';
import { SqlImportDialog } from './sql-import-dialog';
import { DiagramTextDialog } from './diagram-text-dialog';
import { PdfExportDialog } from './pdf-export-dialog';
import { HtmlExportDialog } from './html-export-dialog';
import {
  createHtmlExport,
  type HtmlExportScope,
  type HtmlExportOptions,
} from './html-export';
import { clearPrintDocument, printStudioDocument } from './print-document';
import type { PrintSelection } from './print-layout';
import {
  createDiagramExport,
  diagramExportFilename,
  DiagramExportError,
  planDiagramExport,
  type DiagramExportPlan,
} from './diagram-export';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  locales,
  packByteLimit,
  translate,
  type MessageKey,
} from '@koxora/i18n';
import { Dialog, Icon } from '@koxora/ui';
import { ProjectNameField } from './project-title';
import {
  Canvas,
  type CanvasHandle,
  type CanvasCommand,
  type CanvasCommandState,
} from './canvas';
import { automaticLayoutActions } from './automatic-layout-actions';
import {
  activePageId,
  copyTemplateProject,
  DatasetCsvError,
  DatasetRefreshError,
  exportDatasetCsv,
  layerStates,
  buildScene,
  readChartSettings,
  type ChartSettings,
  type LinkTarget,
  StudioHistory,
  WorkbookError,
  type WorkbookCommand,
  applyWorkbook,
  renameProject,
  EditError,
  type EditCommand,
  selectPage,
  writeCanvas,
  type CanvasState,
  type DiagramOutput,
  type DiagramChange,
  type PageCode,
  samePageContent,
  exportPageCode,
  type PageCodeCommit,
  type AssistantPlan,
} from '@koxora/editor-core';
import {
  createProject,
  MAX_BYTES,
  importProject,
  exportProject,
  ProjectError,
  type Document as ProjectDocument,
  type Page,
  type Project,
} from '@koxora/project';
import {
  IndexedDbStore,
  LocalTemplateRepository,
  marketplaceTemplateStatus,
  type MarketplaceTemplateSource,
  NativeStore,
  ProjectRepository,
  type LocalTemplateSummary,
  type ProjectSummary,
  PartialTransferError,
  PendingTransferDraftError,
  PartialBatchError,
  type BatchReceipt,
} from '@koxora/persistence';
import { native as nativeCore } from './native-core';
const native = nativeCore;
type Operation = 'loading' | 'opening' | 'saving' | 'importing' | 'exporting';
type ProjectDataMode = 'import' | 'export';

function menuTools(
  items: OfficeMenuItem[],
  parentDisabled = false,
): AssistantTool[] {
  return items.flatMap((item) => {
    const disabled = parentDisabled || !!item.disabled;
    if (item.children) return menuTools(item.children, disabled);
    const { assistant, action } = item;
    if (!assistant || !action) return [];
    return [
      {
        id: assistant,
        label: item.assistantLabel ?? item.label,
        run: () => action(),
        disabled,
      },
    ];
  });
}
const templateChangeKey = 'koxora.templates.changed';
function notifyTemplateChange() {
  // Only an invalidation token crosses tabs. The repository owns the data.
  try {
    localStorage.setItem(templateChangeKey, crypto.randomUUID());
  } catch {
    // Storage events are optional. The insert itself is guarded by IndexedDB.
  }
}
type PageExportSource = {
  project: Project;
  document: ProjectDocument;
  page: Page;
  loadVersion: number;
};

function downloadFile(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

export function Projects({
  serviceWorker,
  locale,
  localePreference,
  theme,
  palette,
  guiScale,
  accessibility,
  updateStatus,
  checkForUpdatesOnStartup,
  onAccessibility,
  onCheckForUpdatesOnStartup,
  onGuiScale,
  onLocale,
  onTheme,
}: {
  serviceWorker?: ServiceWorkerContainer;
  locale: string;
  localePreference: string;
  theme: Theme;
  palette: PaletteControl;
  guiScale: GuiScale;
  accessibility: boolean;
  updateStatus: UpdateStatus | null;
  checkForUpdatesOnStartup: boolean;
  onAccessibility: (enabled: boolean) => void;
  onCheckForUpdatesOnStartup: (enabled: boolean) => void;
  onGuiScale: (scale: GuiScale) => void;
  onLocale: (locale: string) => void;
  onTheme: (theme: Theme) => void;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const [repository] = useState(
    () =>
      new ProjectRepository(
        native
          ? new NativeStore(native.invoke, () =>
              setError('source.cleanupFailed'),
            )
          : new IndexedDbStore(),
      ),
  );
  const recovery = useBatchReceipts();
  const [savingBatch, showBatch] = useState<{
    current: number;
    total: number;
    stop: () => void;
  } | null>(null);
  const [recoverBatch, setRecoverBatch] = useState(false);
  const [hideRecovery, setHideRecovery] = useState(false);
  const [templateRepository] = useState(() => new LocalTemplateRepository());
  const [localTemplates, setLocalTemplates] = useState<LocalTemplateSummary[]>(
    [],
  );
  const [localTemplatesLoading, setLocalTemplatesLoading] = useState(false);
  const [templateListFailed, setTemplateListFailed] = useState(false);
  const [templateError, setTemplateError] = useState<MessageKey | null>(null);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [templateSaveError, setTemplateSaveError] = useState<MessageKey | null>(
    null,
  );
  const [project, setProjectState] = useState<Project | null>(null),
    [saved, setSaved] = useState<Project | null>(null),
    [token, setToken] = useState<string | null>(null);
  const projectRef = useRef<Project | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const vectorInput = useRef<HTMLInputElement>(null);
  const [pendingArtwork, setPendingArtwork] = useState(0);
  const setProject = useCallback(
    (next: Project | null | ((current: Project | null) => Project | null)) => {
      const value =
        typeof next === 'function' ? next(projectRef.current) : next;
      projectRef.current = value;
      setProjectState(value);
    },
    [],
  );
  const [trash, setTrash] = useState<ProjectSummary[]>([]);
  const navigationLock = useRef(false);
  const [navigationBusy, setNavigationBusy] = useState(false);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const projectOrder = useProjectOrder();
  const [items, setItems] = useState<ProjectSummary[]>([]),
    [operation, setOperation] = useState<Operation | null>('loading');
  const [branchVersion, setBranchVersion] = useState(0);
  const [view, setView] = useState<'dashboard' | 'workspace' | 'marketplace'>(
      'dashboard',
    ),
    [pageId, setPageId] = useState<string | null>(null);
  const [dropped, setDropped] = useState<File[]>([]);
  const dropRunning = useRef(false);
  const [dropFailed, setDropFailed] = useState(false);
  const [dropCopy, setDropCopy] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState<
    'general' | 'updates' | 'workspace' | 'ai' | null
  >(null);
  const settingsOpen = settingsCategory !== null;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const showShortcuts = () => setShortcutsOpen(true);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const manualWebCheck = useRef<() => void>(() => {});
  const updates = useDesktopUpdates(
    native?.invoke,
    checkForUpdatesOnStartup,
    updateStatus,
  );
  const updateVersion =
    'version' in updates.state ? updates.state.version : null;
  const updateInstalling =
    updates.state.phase === 'installing' ||
    updates.state.phase === 'restarting';
  const [dataTarget, setDataTarget] = useState<{
    projectId: string;
    loadVersion: number;
    initialMode?: ProjectDataMode;
  } | null>(null);
  const [pageImageTarget, setPageImageTarget] = useState<{
    projectId: string;
    pageId: string;
    loadVersion: number;
    plan: DiagramExportPlan | null;
    planError: MessageKey | null;
  } | null>(null);
  const [printTarget, setPrintTarget] = useState<PageExportSource | null>(null);
  const ai = useAi();
  // Only the chat follows the user between the library and individual pages.
  const [chatVisible, setChatVisible] = useState(false);
  const [chatHost, setChatHost] = usePaneHost();
  const [graphDialog, setGraphDialog] = useState<
    PageExportSource | 'import' | 'drawio' | 'sql' | null
  >(null);
  const [htmlTarget, setHtmlTarget] = useState<PageExportSource | null>(null);
  const savedLayout = useWorkspaceLayout();
  const { layout, displayed } = savedLayout;
  const hasInspector =
    layout.properties !== 'hidden' ||
    layout.editor !== 'hidden' ||
    (!!ai?.active && layout.chat !== 'hidden');
  const showChat = !!ai?.active && chatVisible && layout.chat !== 'hidden';
  const chatOpen = showChat && view === 'dashboard';
  const [navigatorVisible, setNavigatorVisible] = useState(
    () => layout.navigator !== 'hidden' && window.innerWidth >= 1000,
  );
  useEffect(() => {
    const media = window.matchMedia(
      `(max-width: ${(1000 * guiScale) / 100 - 0.01}px)`,
    );
    const collapse = () => {
      if (media.matches) {
        setNavigatorVisible(false);
        setNavigatorOpen(false);
      }
    };
    collapse();
    media.addEventListener('change', collapse);
    return () => media.removeEventListener('change', collapse);
  }, [guiScale]);
  const workspace: typeof savedLayout = {
    ...savedLayout,
    apply(next) {
      if (!next || next.navigator !== layout.navigator)
        setNavigatorVisible(
          next?.navigator !== 'hidden' &&
            window.innerWidth >= (1000 * guiScale) / 100,
        );
      savedLayout.apply(next);
    },
  };
  function toggleNavigator() {
    if (layout.navigator === 'hidden') {
      savedLayout.apply({ ...layout, navigator: 'left' });
      setNavigatorVisible(true);
    } else setNavigatorVisible((value) => !value);
  }
  const [pendingProperties, setPropertyDraft] = useState(false);
  const [liveCodeSession, setLiveCodeSession] = useState<number | null>(null);
  const [pendingSource, setPendingSource] = useState(false);
  const [sourceVersion, setSourceVersion] = useState(0);
  const propertyDraft = pendingProperties || pendingSource;
  const [commandState, setCommandState] = useState<CanvasCommandState>(() => ({
    selected: 0,
    selectedNodes: 0,
    selectedLane: false,
    selectedChart: false,
    canPaste: false,
    propertiesVisible: window.innerWidth >= 1000,
    objectsVisible: false,
  }));
  const [dialogOpen, setDialogOpen] = useState(false);
  useEffect(() => {
    const update = () =>
      setDialogOpen(
        !!document.querySelector('dialog[open]:not([data-live-editor])'),
      );
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    });
    update();
    return () => observer.disconnect();
  }, []);
  const [importing, setImporting] = useState(false),
    [asCopy, setAsCopy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null),
    [blockedPage, setBlockedPage] = useState<string>(),
    [errorPath, setErrorPath] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    message: MessageKey;
    action: () => void;
    title?: MessageKey;
    confirmLabel?: MessageKey;
    values?: Record<string, string>;
  } | null>(null);
  const [focusVersion, setFocusVersion] = useState(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const session = useRef(0);
  const [history] = useState(() => new StudioHistory());
  // Match a background proposal to the precise archive sent for this turn,
  // even when a refresh has loaded another version with the same project ID.
  const [assistantRevisions] = useState(() => new WeakMap<Project, string>());
  const [loadVersion, setLoadVersion] = useState(0);
  const drafts = useMemo(() => new DraftSession(loadVersion), [loadVersion]);
  const canvasRef = useRef<CanvasHandle>(null);
  const [queuedExport, setQueuedExport] = useState<string | null>(null);
  const [pickerFailure, setPickerFailure] = useState<string | null>(null);
  const [pickingFile, setPickingFile] = useState(false);
  const pickerAvailable = !native && canPickProjectFile(window);
  const projectSaveLabel =
    native || pickerAvailable ? 'export.saveAs' : 'export.download';
  const [queuedFollow, setQueuedFollow] = useState<{
    sourceId: string;
    target: Exclude<LinkTarget, { type: 'url' } | { type: 'page' }>;
  } | null>(null);
  const [focusTarget, setFocusTarget] = useState<{
    id: string;
    nonce: number;
    selectOnly?: boolean;
  } | null>(null);
  const [chartInsertTarget, setChartInsertTarget] = useState<{
    pageId: string;
    loadVersion: number;
  } | null>(null);
  const [chartEditor, setChartEditor] = useState<{
    nodeId: string;
    pageId: string;
    loadVersion: number;
  } | null>(null);
  const [missingTarget, setMissingTarget] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const dirty = project !== saved || pendingNavigation,
    busy = operation !== null;
  const activeDocument =
    project?.documents.find((doc) =>
      doc.pages.some((page) => page.id === pageId),
    ) ?? project?.documents[0];
  const activePage =
    activeDocument?.pages.find((page) => page.id === pageId) ??
    activeDocument?.pages[0];
  const workspacePageId = view === 'workspace' ? activePage?.id : undefined;
  // Grants last for this chat session only. A single-project grant must
  // never travel with the chat to a different project or the library.
  useLayoutEffect(() => {
    const access = ai?.conversation.access;
    if (!ai || !access) return;
    const changed = access.ids.some(
      (id) =>
        id !== project?.manifest.projectId &&
        !items.some((item) => item.id === id && item.title !== null),
    );
    if (
      changed ||
      (access.mode === 'current' &&
        (!workspacePageId || access.ids[0] !== project?.manifest.projectId))
    ) {
      ai.conversation.pending?.stop();
      ai.update((old) => ({
        ...old,
        access: undefined,
        error: changed ? 'ai.accessChanged' : null,
      }));
    }
  }, [ai, workspacePageId, project, items]);
  function revokeBeforeReplacement(id: string) {
    if (!ai?.conversation.access?.ids.includes(id)) return;
    ai.conversation.pending?.stop();
    ai.update((old) => ({
      ...old,
      access: undefined,
      error: 'ai.accessChanged',
    }));
  }
  const workspacePageRef = useRef(workspacePageId);
  useLayoutEffect(() => {
    workspacePageRef.current = workspacePageId;
  }, [workspacePageId]);
  const pageImageOpen =
    pageImageTarget?.pageId === workspacePageId &&
    pageImageTarget?.loadVersion === loadVersion &&
    pageImageTarget.projectId === project?.manifest.projectId;
  const printOpen =
    printTarget?.page.id === workspacePageId &&
    printTarget?.loadVersion === loadVersion &&
    printTarget.project.manifest.projectId === project?.manifest.projectId;
  const htmlOpen =
    htmlTarget?.page.id === workspacePageId &&
    htmlTarget?.loadVersion === loadVersion &&
    htmlTarget.project.manifest.projectId === project?.manifest.projectId;
  useEffect(() => {
    if (printOpen) return clearPrintDocument;
  }, [printOpen]);
  const dataOpen =
    view === 'workspace' &&
    dataTarget?.loadVersion === loadVersion &&
    dataTarget.projectId === project?.manifest.projectId;
  const insertingChart =
    view === 'workspace' &&
    chartInsertTarget?.loadVersion === loadVersion &&
    chartInsertTarget.pageId === activePage?.id;
  const editingChartNode =
    view === 'workspace' &&
    chartEditor?.loadVersion === loadVersion &&
    chartEditor.pageId === activePage?.id
      ? activePage?.nodes.find((node) => node.id === chartEditor.nodeId)
      : undefined;
  const editingChart = editingChartNode && readChartSettings(editingChartNode);
  const styleSources = [
    ...(project?.themes.map((theme) => theme.styles) ?? []),
    ...(project?.documents.map((doc) => doc.styles) ?? []),
  ];
  const [styleCache, setStyleCache] = useState(() => ({
    sources: styleSources,
    styles: styleSources.flat(),
  }));
  if (
    styleSources.length !== styleCache.sources.length ||
    styleSources.some((source, i) => source !== styleCache.sources[i])
  ) {
    setStyleCache({ sources: styleSources, styles: styleSources.flat() });
  }
  const renderStyles = styleCache.styles;
  const snapshot = useCallback(() => {
    const project = projectRef.current;
    if (!project || !activeDocument || !activePage || view !== 'workspace')
      return project;
    const state = canvasRef.current?.snapshot();
    const next = state
      ? writeCanvas(project, activeDocument.id, activePage.id, state)
      : project;
    if (next !== project) setProject(next);
    return next;
  }, [activeDocument, activePage, view, setProject]);
  const commitCanvas = useCallback(
    (state: CanvasState) => {
      if (navigationLock.current) return;
      const projectId = project?.manifest.projectId;
      const documentId = activeDocument?.id,
        id = activePage?.id;
      setProject((current) =>
        current &&
        session.current === loadVersion &&
        current.manifest.projectId === projectId &&
        documentId &&
        id
          ? writeCanvas(current, documentId, id, state)
          : current,
      );
    },
    [
      project?.manifest.projectId,
      activeDocument?.id,
      activePage?.id,
      loadVersion,
      setProject,
    ],
  );
  function edit(command: EditCommand): boolean {
    if (navigationLock.current) return false;
    if (
      !project ||
      !activeDocument ||
      !activePage ||
      session.current !== loadVersion
    )
      return false;
    try {
      const current = snapshot() ?? project;
      const next = history.execute(
        current,
        activeDocument.id,
        activePage.id,
        command,
        new Date().toISOString(),
      );
      setProject(next);
      setError(null);
      setPendingNavigation(false);
      return true;
    } catch (error) {
      setError(
        `diagram.error.${error instanceof EditError ? error.code : 'invalid'}`,
      );
      setErrorPath(null);
      return false;
    }
  }
  function openProjectData(initialMode?: ProjectDataMode) {
    if (!project || !canvasRef.current?.prepare()) return;
    setChartInsertTarget(null);
    setDataTarget({
      projectId: project.manifest.projectId,
      loadVersion,
      initialMode,
    });
  }
  function beginChartInsert() {
    if (activePage && canvasRef.current?.prepare())
      setChartInsertTarget({ pageId: activePage.id, loadVersion });
  }
  function createChart(settings: ChartSettings): boolean {
    const canvas = canvasRef.current;
    if (!insertingChart || !canvas?.prepare()) return false;
    const { x, y } = canvas.snapshot().camera;
    const id = crypto.randomUUID();
    if (
      !edit({
        type: 'insertChart',
        id,
        layerId: canvas.insertionLayer(),
        position: { x, y },
        settings,
      })
    )
      return false;
    setFocusTarget({ id, nonce: Date.now(), selectOnly: true });
    return true;
  }
  async function updateProjectData(
    update: (
      current: Project,
      now: string,
      canCommit: () => boolean,
    ) => Project | Promise<Project>,
    conflictIssue: MessageKey = 'data.error.project',
  ): Promise<MessageKey | null> {
    if (
      !dataOpen ||
      projectRef.current?.manifest.projectId !== dataTarget?.projectId ||
      navigationLock.current ||
      session.current !== loadVersion ||
      (canvasRef.current && !canvasRef.current.prepare())
    )
      return 'data.error.project';
    try {
      const current = snapshot();
      if (!current) return 'data.error.project';
      const canCommit = () =>
        projectRef.current === current &&
        !navigationLock.current &&
        session.current === loadVersion;
      const next = await update(current, new Date().toISOString(), canCommit);
      if (!canCommit()) return conflictIssue;
      if (next !== current) {
        setProject(next);
        setError(null);
        setErrorPath(null);
        setPendingNavigation(false);
      }
      return null;
    } catch (error) {
      if (error instanceof DatasetRefreshError)
        return 'data.error.refreshSchema';
      if (error instanceof WorkbookError) {
        if (error.code === 'historyLimit') return 'data.error.historyLimit';
        if (error.code === 'references') return 'data.error.inUse';
      }
      if (error instanceof ProjectError && error.reason === 'datasetReference')
        return 'data.error.inUse';
      if (error instanceof ProjectError && error.code === 'tooLarge')
        return 'data.error.limit';
      if (error instanceof ProjectError && error.code === 'conflict')
        return conflictIssue;
      return 'data.error.project';
    }
  }
  function travel(direction: 'undo' | 'redo'): boolean {
    if (!workspacePageId) return false;
    if (canvasRef.current && !canvasRef.current.prepare()) return false;
    if (navigationLock.current) return false;
    if (
      !project ||
      !activeDocument ||
      !activePage ||
      session.current !== loadVersion
    )
      return false;
    try {
      const current = snapshot() ?? project;
      const next = history.travel(
        current,
        activeDocument.id,
        activePage.id,
        direction,
        new Date().toISOString(),
      );
      if (next === current) return false;
      setSourceVersion((n) => n + 1);
      setProject(next);
      setFocusTarget(null);
      setPageId(activePageId(next));
      setError(null);
      setPendingNavigation(false);
      return true;
    } catch {
      setError('diagram.error.invalid');
      return false;
    }
  }
  function switchPage(documentId: string, id: string) {
    if (canvasRef.current && !canvasRef.current.prepare()) return false;
    if (navigationLock.current) return false;
    setFocusTarget(null);
    setView('workspace');
    setNavigatorOpen(false);
    const current = snapshot();
    if (current) setProject(selectPage(current, documentId, id));
    setPageId(id);
    // The failed transfer wrote neither project. Visiting the affected page
    // must allow its selection to autosave without clearing storage errors.
    setError((message) => (message === 'tree.transferDraft' ? null : message));
    setPendingNavigation(false);
    return true;
  }
  const changePageCode: PageCodeCommit = (base, text, group) => {
    if (
      navigationLock.current ||
      pendingProperties ||
      session.current !== loadVersion ||
      workspacePageRef.current !== base.page.id ||
      !activeDocument ||
      !project ||
      (busy && operation !== 'saving')
    )
      throw new ProjectError('conflict');
    const current = snapshot();
    if (!current || current.manifest.projectId !== project.manifest.projectId)
      throw new ProjectError('conflict');
    const result = history.pageCode(
      current,
      activeDocument.id,
      base,
      text,
      () => crypto.randomUUID(),
      new Date().toISOString(),
      group,
    );
    if (result.project !== current) {
      setProject(result.project);
      setError(null);
      setPendingNavigation(false);
    }
    return result.code;
  };
  function checkedPageProject(base: PageCode) {
    const current = projectRef.current;
    const target = current?.documents
      .find((doc) => doc.id === activeDocument?.id)
      ?.pages.find((value) => value.id === base.page.id);
    if (
      !current ||
      current.manifest.projectId !== project?.manifest.projectId ||
      navigationLock.current ||
      pendingProperties ||
      session.current !== loadVersion ||
      workspacePageRef.current !== base.page.id ||
      !target ||
      !samePageContent(target, base.page) ||
      (busy && operation !== 'saving')
    )
      throw new ProjectError('conflict');
    return current;
  }
  function importJsonPage(base: PageCode, text: string) {
    const current = checkedPageProject(base);
    if (!activeDocument || (canvasRef.current && !canvasRef.current.prepare()))
      throw new ProjectError('conflict');
    const next = history.importPage(
      snapshot() ?? current,
      activeDocument.id,
      base,
      text,
      () => crypto.randomUUID(),
      new Date().toISOString(),
    );
    setFocusTarget(null);
    setProject(next);
    setPageId(activePageId(next));
    setSourceVersion((n) => n + 1);
    setPendingNavigation(false);
    setError(null);
  }
  async function exportJsonPage(base: PageCode) {
    checkedPageProject(base);
    return saveDiagramFile(
      {
        filename: diagramExportFilename(base.page.title, 'json'),
        bytes: exportPageCode(
          base,
          () => crypto.randomUUID(),
          new Date().toISOString(),
        ),
        mimeType: 'application/json',
      },
      'pagejson',
      base.page.title,
    );
  }
  function changeDiagram(change: DiagramChange): boolean {
    if (
      navigationLock.current ||
      pendingProperties ||
      session.current !== loadVersion ||
      workspacePageRef.current !== change.pageId ||
      !project ||
      (busy && operation !== 'saving')
    )
      return false;
    const current = snapshot();
    if (!current || current.manifest.projectId !== project.manifest.projectId)
      return false;
    try {
      const next = history.diagram(
        current,
        change,
        () => crypto.randomUUID(),
        new Date().toISOString(),
      );
      setFocusTarget(null);
      setProject(next);
      setPageId(activePageId(next));
      setSourceVersion((n) => n + 1);
      setPendingNavigation(false);
      setError(null);
      return true;
    } catch {
      return false;
    }
  }
  function workbook(command: WorkbookCommand): boolean {
    if (canvasRef.current && !canvasRef.current.prepare()) return false;
    if (navigationLock.current) return false;
    const current = snapshot();
    if (!current) return false;
    try {
      const next = history.workbook(
        current,
        command,
        () => crypto.randomUUID(),
        new Date().toISOString(),
      );
      setFocusTarget(null);
      setProject(next);
      setPageId(activePageId(next));
      setPendingNavigation(false);
      setError(null);
      return true;
    } catch (error) {
      setError(
        `tabs.error.${error instanceof WorkbookError ? error.code : 'invalid'}`,
      );
      setErrorPath(null);
      return false;
    }
  }
  function renameActive(title: string): boolean {
    if (navigationLock.current) return false;
    if (!project) return false;
    try {
      setProject(
        renameProject(snapshot() ?? project, title, new Date().toISOString()),
      );
      setError(null);
      return true;
    } catch {
      setError('editing.invalidName');
      return false;
    }
  }
  async function renameStored(id: string, title: string): Promise<boolean> {
    if (project?.manifest.projectId === id) {
      if (!renameActive(title)) return false;
      setItems((items) =>
        items.map((item) =>
          item.id === id ? { ...item, title: title.trim() } : item,
        ),
      );
      return true;
    }
    setOperation('saving');
    try {
      const opened = await repository.open(id);
      const next = renameProject(
        opened.project,
        title,
        new Date().toISOString(),
      );
      await repository.save(next, opened.token);
      await refresh();
      setError(null);
      return true;
    } catch (error) {
      report(error);
      return false;
    } finally {
      setOperation(null);
    }
  }
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  function report(error: unknown) {
    if (error instanceof PendingTransferDraftError) {
      setError('tree.transferDraft');
      setErrorPath(null);
      return;
    }
    if (error instanceof PartialBatchError) {
      setError('ai.partialSave');
      setErrorPath(null);
      return;
    }
    if (
      error instanceof PartialTransferError ||
      error instanceof WorkbookError
    ) {
      setError(
        error instanceof PartialTransferError
          ? 'tree.transferPartial'
          : error.code === 'references'
            ? 'tree.transferBlocked'
            : `tabs.error.${error.code}`,
      );
      setErrorPath(null);
      return;
    }
    setError(
      `project.error.${error instanceof ProjectError ? error.code : 'storage'}`,
    );
    setErrorPath(
      error instanceof ProjectError && error.path !== '$' ? error.path : null,
    );
  }
  const refresh = useCallback(async () => {
    const listed = await repository.list();
    setItems(
      listed.sort((a, b) =>
        (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
      ),
    );
    setTrash(await repository.list(true));
  }, [repository]);
  useEffect(() => {
    let active = true;
    void repository
      .list()
      .then(async (items) => {
        const deleted = await repository.list(true);
        if (active) setTrash(deleted);
        if (active)
          setItems(
            items.sort((a, b) =>
              (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
            ),
          );
      })
      .catch((error) => {
        if (active) report(error);
      })
      .finally(() => {
        if (active) setOperation(null);
      });
    return () => {
      active = false;
    };
  }, [repository]);
  useEffect(() => {
    if (focusVersion > 0) (nameRef.current ?? titleRef.current)?.focus();
  }, [focusVersion]);
  useEffect(() => {
    if (!dirty && !propertyDraft) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, propertyDraft]);
  // Confirmation saves the draft itself. Do not start a timed save between
  // pointer down and submit, which could disable and swallow the confirmation.
  const [choosingTarget, setChoosingTarget] = useState(false);
  const [autosaving, setAutosaving] = useState(false);
  const save = useCallback(async () => {
    if (
      !project ||
      operation ||
      navigationLock.current ||
      pendingProperties ||
      (!pendingSource && canvasRef.current && !canvasRef.current.prepare())
    )
      return;
    const current = snapshot();
    if (!current) return;
    // This timer runs outside React. Publish the busy state before serialization
    // so an immediate link activation queues instead of writing the same revision.
    flushSync(() => {
      setAutosaving(true);
      setOperation('saving');
      setError(null);
    });
    try {
      const acknowledge = drafts.capture();
      const next = await repository.save(current, token);
      acknowledge();
      setToken(next);
      setSaved(current);
      await refresh();
    } catch (error) {
      report(error);
    } finally {
      setAutosaving(false);
      setOperation(null);
    }
  }, [
    project,
    operation,
    repository,
    token,
    refresh,
    snapshot,
    pendingProperties,
    pendingSource,
    drafts,
  ]);
  useEffect(() => {
    if (
      !dirty ||
      choosingTarget ||
      pendingNavigation ||
      !project ||
      busy ||
      error ||
      confirmation ||
      importing ||
      templateName !== null ||
      pendingProperties
    )
      return;
    const timer = window.setTimeout(() => void save(), 600);
    return () => window.clearTimeout(timer);
  }, [
    dirty,
    choosingTarget,
    pendingNavigation,
    project,
    busy,
    error,
    save,
    confirmation,
    importing,
    templateName,
    pendingProperties,
  ]);
  function replace(action: () => void) {
    if (canvasRef.current && !canvasRef.current.prepare()) return;
    const current = snapshot();
    if (dirty || current !== saved)
      setConfirmation({ message: 'project.discard', action });
    else action();
  }
  function enter(next: Project) {
    setFocusTarget(null);
    setChartInsertTarget(null);
    setPageImageTarget(null);
    setPrintTarget(null);
    setHtmlTarget(null);
    setGraphDialog(null);
    history.clear();
    session.current += 1;
    setLoadVersion(session.current);
    setProject(next);
    setPageId(activePageId(next));
    setPendingNavigation(false);
    setView('workspace');
    setFocusVersion((n) => n + 1);
    setNotice(null);
  }
  function create() {
    const next = createProject(
      t('project.untitled'),
      () => crypto.randomUUID(),
      new Date().toISOString(),
    );
    enter(next);
    setSaved(null);
    setToken(null);
    setError(null);
  }
  function showMarketplace() {
    if (busy || propertyDraft || navigationLock.current) return;
    if (canvasRef.current && !canvasRef.current.prepare()) return;
    snapshot();
    setTemplateError(null);
    void loadLocalTemplates();
    setView('marketplace');
    if (window.innerWidth < 1000 * (guiScale / 100)) setNavigatorVisible(false);
    setFocusVersion((n) => n + 1);
  }
  const templateRequest = useRef(0);
  const loadLocalTemplates = useCallback(async () => {
    const request = ++templateRequest.current;
    setLocalTemplatesLoading(true);
    setTemplateListFailed(false);
    try {
      const templates = await templateRepository.list();
      if (request === templateRequest.current) setLocalTemplates(templates);
    } catch {
      if (request !== templateRequest.current) return;
      setLocalTemplates([]);
      setTemplateListFailed(true);
    } finally {
      if (request === templateRequest.current) setLocalTemplatesLoading(false);
    }
  }, [templateRepository]);
  useEffect(() => {
    if (view !== 'marketplace') return;
    function refreshTemplates(event: StorageEvent) {
      if (event.key === templateChangeKey) void loadLocalTemplates();
    }
    window.addEventListener('storage', refreshTemplates);
    return () => window.removeEventListener('storage', refreshTemplates);
  }, [view, loadLocalTemplates]);
  function beginSaveTemplate() {
    if (busy || propertyDraft || navigationLock.current) return;
    if (canvasRef.current && !canvasRef.current.prepare()) return;
    const current = snapshot();
    if (!current) return;
    setTemplateSaveError(null);
    setTemplateName(current.manifest.title);
  }
  async function saveTemplate(name: string) {
    if (busy) return;
    const current = snapshot();
    if (!current) return;
    setOperation('saving');
    setTemplateSaveError(null);
    try {
      const now = new Date().toISOString();
      const renamed = renameProject(current, name, now);
      await templateRepository.save(
        copyTemplateProject(renamed, () => crypto.randomUUID(), now),
      );
      notifyTemplateChange();
      setTemplateName(null);
      setNotice(t('templates.saved'));
    } catch (error) {
      setTemplateSaveError(
        error instanceof EditError
          ? 'editing.invalidName'
          : error instanceof ProjectError && error.code === 'tooLarge'
            ? 'project.error.tooLarge'
            : 'templates.storageError',
      );
    } finally {
      setOperation(null);
    }
  }
  async function addTemplate(
    source: Project,
    showAdded?: () => void,
    origin?: MarketplaceTemplateSource,
  ) {
    if (busy || navigationLock.current) return;
    setOperation('saving');
    try {
      const copy = (id: string, timestamp: string) =>
        copyTemplateProject(source, () => id, timestamp);
      let inserted = true;
      if (origin)
        inserted = await templateRepository.saveMarketplace(
          origin,
          copy,
          templateListFailed ? undefined : localTemplates,
        );
      else
        await templateRepository.save(
          copy(crypto.randomUUID(), new Date().toISOString()),
        );
      notifyTemplateChange();
      await loadLocalTemplates();
      showAdded?.();
      setNotice(
        t(inserted ? 'templates.saved' : 'marketplace.templateAlreadySaved'),
      );
    } catch (error) {
      setTemplateError(
        error instanceof ProjectError
          ? `project.error.${error.code}`
          : 'templates.storageError',
      );
    } finally {
      setOperation(null);
    }
  }
  async function writeLanguages(commit: () => void | Promise<void>) {
    if (busy || navigationLock.current) return;
    setTemplateError(null);
    setOperation('saving');
    try {
      if (navigator.locks)
        await navigator.locks.request('koxora.languages', commit);
      else await commit();
    } catch (error) {
      setNotice(null);
      setTemplateError(
        error instanceof PackError ? `packs.${error.reason}` : 'packs.invalid',
      );
    } finally {
      setOperation(null);
    }
  }
  function removeLanguage(tag: string) {
    void writeLanguages(() => {
      languagePacks.remove(tag);
      if (tag === locale) onLocale('system');
      setNotice(t('packs.removed') + ' · ' + tag);
    });
  }
  function changePack(
    tag: string,
    text: string,
    expected: Receipt,
    target: Receipt,
  ) {
    void writeLanguages(async () => {
      const active = locales[tag];
      const next = parseLanguagePack(text);
      if (
        !active ||
        (await languageIdentity(active)).sha256 !== expected.sha256 ||
        (await languageIdentity(next)).sha256 !== target.sha256 ||
        locales[tag] !== active
      )
        throw new PackError('changed');
      languagePacks.replace(tag, text, expected, target);
      if (tag === locale) onLocale(localePreference);
      setNotice(
        t('marketplace.revision', {
          revision: String(target.revision || '—'),
        }) +
          ' · ' +
          tag,
      );
    });
  }
  function confirmPackChange(
    tag: string,
    text: string,
    expected: Receipt,
    target: Receipt,
    restore = false,
  ) {
    const pack = parseLanguagePack(text);
    setConfirmation({
      title: 'marketplace.languages',
      message: 'marketplace.swapPack',
      values: { name: pack.label, revision: String(target.revision || '—') },
      confirmLabel: restore ? 'marketplace.previous' : 'marketplace.install',
      action: () => void changePack(tag, text, expected, target),
    });
  }
  function confirmLanguage(
    text: string,
    showAdded?: () => void,
    source?: Offer,
  ) {
    const pack = parseLanguagePack(text);
    const current = languagePacks.revision(pack.locale)?.current;
    if (
      current &&
      locales[pack.locale] &&
      source?.kind === 'language' &&
      newer(source, current)
    )
      return confirmPackChange(pack.locale, text, current, receipt(source));
    setConfirmation({
      title: 'marketplace.languages',
      message: 'marketplace.useLanguage',
      values: { name: pack.label, locale: pack.locale },
      confirmLabel: 'marketplace.install',
      action: () =>
        void writeLanguages(() => {
          const tag = languagePacks.install(text, source && receipt(source));
          onLocale(tag);
          showAdded?.();
          setNotice(translate(tag, 'packs.added'));
        }),
    });
  }
  function confirmAppearance(
    appearance: PersonalPalette,
    showAdded?: () => void,
    source?: Offer,
  ) {
    const update =
      source?.kind === 'appearance' &&
      installedThemes(palette.saved).some(
        (t) => t.source && newer(source, t.source),
      );
    setConfirmation({
      title: 'marketplace.appearances',
      message: update ? 'marketplace.keepPalette' : 'marketplace.useAppearance',
      values: { name: appearance.name },
      confirmLabel: update ? 'marketplace.install' : 'marketplace.apply',
      action: () => {
        const next = installTheme(
          palette.saved,
          appearance,
          source && receipt(source),
        );
        palette.onApply(
          update
            ? {
                palette: palette.saved.palette,
                installedThemes: next.installedThemes,
              }
            : next,
        );
        showAdded?.();
      },
    });
  }
  function confirmRemoveTheme(theme: InstalledTheme) {
    setConfirmation({
      title: 'marketplace.installedThemes',
      message: 'marketplace.removeTheme',
      values: { name: themeName(installedThemes(palette.saved), theme) },
      confirmLabel: 'packs.remove',
      action: () => palette.onApply(removeTheme(palette.saved, theme)),
    });
  }
  async function importLibraryItem(
    source: File | Offer,
    showAdded?: (kind: Offer['kind']) => void,
    languageOnly = false,
  ) {
    if (busy || localTemplatesLoading || navigationLock.current) return;
    setOperation('importing');
    setTemplateError(null);
    setNotice(null);
    try {
      let bytes: Uint8Array<ArrayBuffer>;
      const origin =
        'kind' in source && source.kind === 'project'
          ? projectTemplateSource(source)
          : undefined;
      const status =
        origin && marketplaceTemplateStatus(localTemplates, origin);
      if (status === 'saved') {
        setNotice(t('marketplace.templateAlreadySaved'));
        return;
      }
      if ('kind' in source) {
        const file = await downloadOffer(source);
        if (file.kind === 'language')
          return confirmLanguage(file.text, undefined, source);
        if (file.kind === 'appearance')
          return confirmAppearance(file.appearance, undefined, source);
        bytes = file.bytes;
      } else if (languageOnly) {
        return confirmLanguage(await readLanguageFile(source), () =>
          showAdded?.('language'),
        );
      } else if (/\.json$/i.test(source.name)) {
        if (source.size > packByteLimit) throw new ProjectError('tooLarge');
        const text = new TextDecoder('utf-8', { fatal: true }).decode(
          await source.arrayBuffer(),
        );
        const value: unknown = JSON.parse(text);
        if (typeof value === 'object' && value && 'namespace' in value)
          return confirmLanguage(text, () => showAdded?.('language'));
        if (source.size > 2048) throw new ProjectError('tooLarge');
        return confirmAppearance(parseAppearanceFile(text), () =>
          showAdded?.('appearance'),
        );
      } else {
        if (source.size > MAX_BYTES) throw new ProjectError('tooLarge');
        if (!/\.koxora$/i.test(source.name)) throw new ProjectError('invalid');
        bytes = new Uint8Array(await source.arrayBuffer());
      }
      const workbook = await importProject(bytes);
      setConfirmation({
        title: 'marketplace.import',
        message:
          status === 'update'
            ? 'marketplace.addTemplateUpdate'
            : 'marketplace.add',
        values: {
          title: workbook.manifest.title,
          structure: t('marketplace.structure', {
            documents: workbook.documents.length,
            pages: workbook.documents.reduce(
              (count, document) => count + document.pages.length,
              0,
            ),
          }),
        },
        confirmLabel: 'marketplace.save',
        action: () =>
          void addTemplate(workbook, () => showAdded?.('project'), origin),
      });
    } catch (error) {
      setTemplateError(
        error instanceof ProjectError
          ? `project.error.${error.code}`
          : error instanceof PackError
            ? `packs.${error.reason}`
            : 'kind' in source
              ? 'marketplace.failed'
              : 'marketplace.invalid',
      );
    } finally {
      setOperation(null);
    }
  }
  async function exportTemplate(id: string) {
    if (busy || navigationLock.current) return;
    setOperation('exporting');
    setTemplateError(null);
    setNotice(null);
    try {
      const template = await templateRepository.open(id);
      const name =
        projectFilename(template.manifest.title).slice(0, -7) + '.template';
      await writeProjectFile(name, await exportProject(template));
    } catch (error) {
      setTemplateError(
        error instanceof ProjectError
          ? `project.error.${error.code}`
          : 'templates.storageError',
      );
    } finally {
      setOperation(null);
    }
  }
  async function createLocalTemplate(id: string) {
    setOperation('opening');
    setError(null);
    try {
      const source = await templateRepository.open(id);
      const next = copyTemplateProject(
        source,
        () => crypto.randomUUID(),
        new Date().toISOString(),
      );
      enter(next);
      setSaved(null);
      setToken(null);
    } catch (error) {
      report(error);
      if (error instanceof ProjectError && error.code === 'missing')
        setLocalTemplates((items) => items.filter((item) => item.id !== id));
    } finally {
      setOperation(null);
    }
  }
  function confirmRemoveTemplate(item: LocalTemplateSummary) {
    setConfirmation({
      title: 'templates.removeTitle',
      message: 'templates.removeConfirm',
      values: { title: item.title },
      confirmLabel: 'templates.removeTitle',
      action: () => void removeLocalTemplate(item),
    });
  }
  async function removeLocalTemplate(item: LocalTemplateSummary) {
    setOperation('saving');
    setError(null);
    try {
      await templateRepository.remove(item.id, item.updatedAt);
      notifyTemplateChange();
      await loadLocalTemplates();
      setNotice(t('templates.removed'));
      setFocusVersion((n) => n + 1);
    } catch (error) {
      report(error);
    } finally {
      setOperation(null);
    }
  }
  async function open(id: string, previous = false) {
    setOperation('opening');
    setError(null);
    setNotice(null);
    try {
      const result = await repository.open(id, previous);
      if (previous) revokeBeforeReplacement(id);
      enter(result.project);
      setSaved(previous ? null : result.project);
      setToken(result.token);
    } catch (error) {
      report(error);
    } finally {
      setOperation(null);
    }
  }
  async function appendDrawio(
    source: Project,
    expected: Project,
    documentId: string,
  ) {
    if (
      !project ||
      projectRef.current !== expected ||
      session.current !== loadVersion ||
      activeDocument?.id !== documentId ||
      propertyDraft ||
      pendingArtwork
    ) {
      report(new ProjectError('conflict'));
      return false;
    }
    return preserveAndRun(async (latest) => {
      const current = projectRef.current;
      if (
        !current ||
        current.manifest.projectId !== expected.manifest.projectId ||
        !latest
      )
        throw new ProjectError('conflict');
      const staged = history.preparePageImport(current, documentId, source);
      const revision = await repository.save(
        staged.project,
        latest,
        () => session.current === loadVersion && projectRef.current === current,
      );
      return () => {
        staged.commit();
        setToken(revision);
        setSaved(staged.project);
        setProject(staged.project);
        setPageId(activePageId(staged.project));
        setPendingNavigation(false);
        setFocusTarget(null);
        setSourceVersion((n) => n + 1);
      };
    });
  }
  async function saveNewProject(next: Project, canCommit?: () => boolean) {
    if (
      canCommit &&
      (propertyDraft ||
        pendingArtwork ||
        dialogOpen ||
        session.current !== loadVersion ||
        canvasRef.current?.hasPendingInput() ||
        !canCommit())
    )
      return false;
    return preserveAndRun(async () => {
      if (canCommit && !canCommit()) throw new ProjectError('conflict');
      const nextToken = await repository.save(next, null, canCommit);
      enter(next);
      setToken(nextToken);
      setSaved(next);
      setError(null);
    });
  }
  async function preserveAndRun(
    action: (latest: string | null) => Promise<void | (() => void)>,
  ): Promise<boolean> {
    if (
      busy ||
      navigationLock.current ||
      (canvasRef.current && !canvasRef.current.prepare())
    )
      return false;
    // Flush focused field/text drafts before freezing mutations for navigation.
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    navigationLock.current = true;
    setNavigationBusy(true);
    setOperation('saving');
    setError(null);
    try {
      const current = snapshot();
      let latest = token;
      if (current && (current !== saved || token === null)) {
        const acknowledge = drafts.capture();
        latest = await repository.save(current, token);
        acknowledge();
        setToken(latest);
        setSaved(current);
      }
      const publish = await action(latest);
      // A stale list must not invite a second write after a successful action.
      await refresh().catch(report);
      // Publish an undoable workbook change in the same turn that releases
      // the navigation lock, so the first Undo after a drop cannot be lost.
      publish?.();
      return true;
    } catch (error) {
      if (error instanceof ProjectError && error.code === 'conflict')
        await refresh().catch(() => undefined);
      report(error);
      return false;
    } finally {
      navigationLock.current = false;
      setNavigationBusy(false);
      setOperation(null);
    }
  }
  const loadTransferTarget = useCallback(
    (id: string) => repository.open(id),
    [repository],
  );
  function followTarget(
    target: Exclude<LinkTarget, { type: 'url' } | { type: 'page' }>,
  ) {
    const sourceId = projectRef.current?.manifest.projectId;
    if (sourceId && operation === 'saving' && !navigationLock.current) {
      setQueuedFollow({ sourceId, target });
      return;
    }
    void preserveAndRun(async () => {
      const current = snapshot();
      if (!current) return;
      const external =
        target.type === 'project' &&
        target.projectId !== current.manifest.projectId;
      let destination: Project;
      let destinationToken: string | null = token;
      try {
        if (external && target.type === 'project') {
          const result = await repository.open(target.projectId);
          destination = result.project;
          destinationToken = result.token;
        } else destination = current;
        const id = target.pageId ?? activePageId(destination);
        const doc = destination.documents.find((d) =>
          d.pages.some((p) => p.id === id),
        );
        const page = doc?.pages.find((p) => p.id === id);
        if (!doc || !page) throw new ProjectError('missing');
        if (target.elementId) {
          const scene = buildScene(page, [
            ...destination.themes.flatMap((t) => t.styles),
            ...destination.documents.flatMap((d) => d.styles),
          ]);
          if (
            ![...scene.nodes, ...scene.connections].some(
              (item) => item.id === target.elementId,
            )
          )
            throw new ProjectError('missing');
        }
        if (external) {
          enter(destination);
          setSaved(destination);
          setToken(destinationToken);
        }
        setProject(selectPage(destination, doc.id, page.id));
        setPageId(page.id);
        setView('workspace');
        setNavigatorOpen(false);
        setPendingNavigation(false);
        setFocusTarget(
          target.elementId ? { id: target.elementId, nonce: Date.now() } : null,
        );
        setNotice(t('links.navigated', { page: page.title }));
      } catch (error) {
        setMissingTarget(true);
        throw error;
      }
    });
  }
  const resumeFollow = useEffectEvent(() => {
    if (
      !queuedFollow ||
      busy ||
      navigationBusy ||
      dialogOpen ||
      propertyDraft ||
      (canvasRef.current && !canvasRef.current.prepare())
    )
      return;
    setQueuedFollow(null);
    if (projectRef.current?.manifest.projectId === queuedFollow.sourceId)
      followTarget(queuedFollow.target);
  });
  useEffect(() => {
    if (
      !queuedFollow ||
      busy ||
      navigationBusy ||
      dialogOpen ||
      propertyDraft ||
      (canvasRef.current && !canvasRef.current.prepare())
    )
      return;
    const timer = window.setTimeout(() => resumeFollow(), 0);
    return () => window.clearTimeout(timer);
  }, [queuedFollow, busy, navigationBusy, dialogOpen, propertyDraft]);
  function openFromTree(id: string, page?: string) {
    if (page) {
      followTarget({ type: 'project', projectId: id, pageId: page });
      return;
    }
    if (id === projectRef.current?.manifest.projectId) {
      setFocusTarget(null);
      setView('workspace');
      return;
    }
    void preserveAndRun(async () => {
      const result = await repository.open(id);
      enter(result.project);
      setSaved(result.project);
      setToken(result.token);
      setNavigatorOpen(false);
    });
  }
  function createFromTree() {
    void preserveAndRun(async () => {
      create();
      setNavigatorOpen(false);
    });
  }
  function closeDeletedProject(id: string) {
    if (projectRef.current?.manifest.projectId !== id) return;
    history.clear();
    session.current++;
    setLoadVersion(session.current);
    setFocusTarget(null);
    setProject(null);
    setSaved(null);
    setToken(null);
    setPageId(null);
    setPendingNavigation(false);
    setExpanded(false);
    setNavigatorOpen(false);
    setView('dashboard');
  }

  const [libraryClipboard, setLibraryClipboard] = useState<LibraryRow[]>([]);
  const loadBatchSnapshot = useCallback(
    async (id: string) => {
      const current = projectRef.current;
      if (current?.manifest.projectId === id)
        return { project: current, token };
      const loaded = await repository.open(id);
      if (loaded.recovered || loaded.project.manifest.projectId !== id)
        throw new ProjectError('conflict');
      return loaded;
    },
    [repository, token],
  );
  async function addChild(
    row: LibraryRow,
    command: Extract<WorkbookCommand, { type: 'newPage' | 'newDocument' }>,
  ) {
    if (row.projectId === projectRef.current?.manifest.projectId) {
      if (!workbook(command)) return false;
      setView('workspace');
      setNavigatorOpen(false);
      return true;
    }
    if (propertyDraft || pendingArtwork) return false;
    return preserveAndRun(async () => {
      const loaded = await loadBatchSnapshot(row.projectId);
      validateSelection([row], [loaded]);
      if (
        !loaded.token ||
        row.projectId === projectRef.current?.manifest.projectId
      )
        throw new ProjectError('conflict');
      const next = applyWorkbook(
        loaded.project,
        command,
        () => crypto.randomUUID(),
        new Date().toISOString(),
      );
      const savedToken = await repository.save(next, loaded.token);
      enter(next);
      setNavigatorOpen(false);
      setSaved(next);
      setToken(savedToken);
    });
  }
  function batchReport(done: string[], failed: string[]) {
    const summary = t('tree.batchResult', {
      done: done.length,
      failed: failed.length,
    });
    setNotice(failed.length ? summary + ' ' + failed.join(', ') : summary);
  }
  async function purgeReceipts(ids: string[]) {
    if (!native || !ids.length) return;
    try {
      if (
        Object.keys(localStorage).some((k) =>
          k.startsWith('koxora.ai-batch.v1.'),
        )
      ) {
        (await desktopRecovery()).purge(ids);
        recovery.reload();
      }
    } catch {
      report(new ProjectError('storage'));
    }
  }
  const emptyTrash: EmptyTrashActions = {
    prepare: () =>
      repository.prepareEmptyTrash(
        trash.map((item) => item.id),
        projectRef.current?.manifest.projectId,
      ),
    remove: (confirmed) =>
      preserveAndRun(async () => {
        const { removed, skipped } = await repository.emptyTrash(
          confirmed,
          projectRef.current?.manifest.projectId,
        );
        await purgeReceipts(removed.map((x) => x.id));
        batchReport(
          removed.map((x) => x.title),
          skipped.map((x) => x.title + ' · ' + x.id.slice(-8)),
        );
      }),
  };
  const libraryActions: LibraryActions = {
    locale,
    items: project
      ? [
          { id: project.manifest.projectId, title: project.manifest.title },
          ...items.filter((item) => item.id !== project.manifest.projectId),
        ]
      : items,
    clipboard: libraryClipboard,
    active: project?.manifest.projectId,
    // Reviews can open through a background save. Submission still waits
    // for the new token and compares it before applying any changes.
    locked: propertyDraft || navigationBusy || (busy && !autosaving),
    busy,
    error,
    draftLocation: error === 'tree.transferDraft' ? blockedPage : undefined,
    setClipboard: setLibraryClipboard,
    onDialog: setChoosingTarget,
    load: loadBatchSnapshot,
    apply: (intent) => {
      if (propertyDraft || pendingArtwork) return Promise.resolve(false);
      return preserveAndRun(async (latest) => {
        const current = projectRef.current;
        const request =
          'drop' in intent
            ? await resolveDrop(intent, loadBatchSnapshot)
            : intent;
        for (const item of [
          ...request.sources,
          ...(request.target ? [request.target] : []),
        ]) {
          if (
            item.project.manifest.projectId === current?.manifest.projectId &&
            (item.project !== current || item.token !== token)
          )
            throw new ProjectError('conflict');
        }
        if (request.operation === 'delete')
          for (const row of request.rows)
            revokeBeforeReplacement(row.projectId);
        let publish: (() => void) | undefined;
        await applyLibraryBatch(
          request,
          repository,
          current?.manifest.projectId,
          latest,
          {
            page: t('tabs.newPageName', { number: 1 }),
            document: t('tabs.newDocumentName', { number: 1 }),
          },
          {
            deleted: closeDeletedProject,
            partial: batchReport,
            committed(next, savedToken, reset) {
              if (reset) {
                enter(next);
                setNavigatorOpen(false);
                if (request.operation === 'move' && request.rows.length === 1)
                  setNotice(
                    t('tree.transferDone', {
                      name: request.rows[0].title,
                      project: next.manifest.title,
                    }),
                  );
              } else setProject(next);
              setToken(savedToken);
              setSaved(next);
            },
            workbook(command) {
              if (!current) throw new ProjectError('missing');
              publish = () => {
                const next = history.workbook(
                  current,
                  command,
                  () => crypto.randomUUID(),
                  new Date().toISOString(),
                );
                setProject(next);
                setFocusTarget(null);
                setPageId(activePageId(next));
                setPendingNavigation(false);
              };
            },
          },
        ).catch((cause: unknown) => {
          if (cause instanceof PendingTransferDraftError)
            setBlockedPage(
              draftLocation(request.sources[0].project, cause.pageId),
            );
          throw cause;
        });
        return publish;
      });
    },
  };

  async function prepareProjectPurge(id: string) {
    if (
      busy ||
      navigationLock.current ||
      projectRef.current?.manifest.projectId === id ||
      (canvasRef.current && !canvasRef.current.prepare())
    )
      throw new ProjectError('conflict');
    const removed = await repository.preparePurge(id);
    return { token: removed.token, title: removed.project.manifest.title };
  }
  async function projectAction(
    action: ProjectAction,
    id: string,
    title?: string,
    expected?: string,
  ): Promise<boolean> {
    if (action === 'rename') return renameStored(id, title ?? '');
    if (action !== 'duplicate') revokeBeforeReplacement(id);
    return preserveAndRun(async () => {
      if (action === 'purge') {
        if (projectRef.current?.manifest.projectId === id)
          throw new ProjectError('conflict');
        if (!expected) throw new ProjectError('conflict');
        await repository.purge(id, expected);
        await purgeReceipts([id]);
        return;
      }
      const opened = await repository.open(id, false, action === 'restore');
      if (action === 'duplicate') {
        const now = new Date().toISOString();
        const copy = renameProject(
          copyTemplateProject(opened.project, () => crypto.randomUUID(), now),
          t('tabs.copyName', { name: opened.project.manifest.title }),
          now,
        );
        const next = await repository.save(copy, null);
        enter(copy);
        setSaved(copy);
        setToken(next);
      } else {
        await repository.setDeleted(id, opened.token, action === 'delete');
        if (action === 'delete') closeDeletedProject(id);
      }
    });
  }
  async function importBytes(bytes: Uint8Array, copy: boolean, reopen = false) {
    const imported = await importProject(bytes);
    if (copy) imported.manifest.projectId = crypto.randomUUID();
    if (reopen && !copy) {
      // Reopening the same unmodified portable file is idempotent. A changed
      // archive with an existing ID must still require explicit import-as-copy.
      try {
        const stored = await repository.open(imported.manifest.projectId);
        const original = await exportProject(stored.project);
        const incoming = await exportProject(imported);
        if (
          original.length === incoming.length &&
          original.every((b, i) => b === incoming[i])
        ) {
          enter(stored.project);
          setSaved(stored.project);
          setToken(stored.token);
          return;
        }
      } catch (error) {
        if (!(error instanceof ProjectError && error.code === 'missing'))
          throw error;
      }
    }
    revokeBeforeReplacement(imported.manifest.projectId);
    const next = await repository.save(imported, null);
    setImporting(false);
    enter(imported);
    setSaved(imported);
    setToken(next);
    await refresh();
  }
  async function importFile(file: File | undefined) {
    if (!file) return;
    setOperation('importing');
    setError(null);
    try {
      if (file.size > MAX_BYTES) throw new ProjectError('tooLarge');
      await importBytes(new Uint8Array(await file.arrayBuffer()), asCopy);
    } catch (error) {
      report(error);
    } finally {
      setOperation(null);
    }
  }
  useEffect(() => {
    if (
      dropFailed ||
      propertyDraft ||
      dialogOpen ||
      missingTarget ||
      settingsOpen ||
      !dropped.length ||
      busy ||
      importing ||
      confirmation ||
      dropRunning.current ||
      native
    )
      return;
    dropRunning.current = true;
    const file = dropped[0];
    void preserveAndRun(async () => {
      if (file.size > MAX_BYTES) throw new ProjectError('tooLarge');
      await importBytes(
        new Uint8Array(await file.arrayBuffer()),
        dropCopy,
        true,
      );
    })
      .then((ok) => {
        if (ok) {
          setDropped((current) => current.slice(1));
          setDropCopy(false);
        } else setDropFailed(true);
      })
      .finally(() => {
        dropRunning.current = false;
      });
  });
  async function writeProjectFile(title: string, bytes: Uint8Array) {
    if (native) {
      await native.invoke<string | null>('project_export', {
        suggestedName: title,
        bytes: Array.from(bytes),
        labels: {
          title: t('export.dialogTitle'),
          filter: t('export.fileType'),
          overwriteTitle: t('export.overwriteTitle'),
          overwriteMessage: t('export.overwriteMessage'),
          overwrite: t('export.replace'),
          cancel: t('project.cancel'),
        },
      });
    } else {
      downloadFile(
        projectFilename(title),
        new Blob([new Uint8Array(bytes)], { type: 'application/zip' }),
      );
    }
  }
  async function exportFile(download = false) {
    if (
      !project ||
      pickingFile ||
      navigationLock.current ||
      (canvasRef.current && !canvasRef.current.prepare())
    )
      return;
    setPickerFailure(null);
    if (pickerAvailable && !download) {
      if (busy && operation !== 'saving') return;
      const current = snapshot();
      if (!current) return;
      setPickingFile(true);
      try {
        await savePickedProject(
          window,
          current.manifest.title,
          t('export.fileType'),
          () => exportProject(current),
        );
      } catch (error) {
        if (error instanceof ProjectError) report(error);
        else setPickerFailure(current.manifest.projectId);
      } finally {
        setPickingFile(false);
      }
      return;
    }
    if (operation === 'saving' && !navigationLock.current) {
      setQueuedExport(project.manifest.projectId);
      return;
    }
    if (busy || navigationLock.current) return;
    const current = snapshot();
    if (!current) return;
    setOperation('exporting');
    setError(null);
    setNotice(null);
    try {
      const bytes = await exportProject(current);
      await writeProjectFile(current.manifest.title, bytes);
    } catch (error) {
      report(
        typeof error === 'string'
          ? new ProjectError(error === 'conflict' ? 'conflict' : 'storage')
          : error,
      );
    } finally {
      setOperation(null);
    }
  }
  function capturePage(): PageExportSource | undefined {
    if (
      !activePage ||
      !activeDocument ||
      view !== 'workspace' ||
      (busy && operation !== 'saving') ||
      navigationLock.current ||
      session.current !== loadVersion ||
      (canvasRef.current && !canvasRef.current.prepare())
    )
      return;
    const project = snapshot();
    const document = project?.documents.find(
      (document) => document.id === activeDocument.id,
    );
    const page = document?.pages.find((page) => page.id === activePage.id);
    if (project && document && page)
      return { project, document, page, loadVersion };
  }

  async function insertArtwork(input: HTMLInputElement, vector: boolean) {
    const file = input.files?.[0];
    input.value = '';
    const source = capturePage();
    const canvas = canvasRef.current;
    if (!source || !file || !canvas) return;
    const { project, document, page, loadVersion } = source;
    const id = crypto.randomUUID();
    const position = canvas.snapshot().camera;
    const layerId = canvas.insertionLayer();
    const isCurrent = () =>
      session.current === loadVersion && workspacePageRef.current === page.id;
    const canCommit = () =>
      isCurrent() && projectRef.current === project && !navigationLock.current;
    setPendingArtwork((count) => count + 1);
    try {
      const data = await importArtwork(file, vector);
      if (!canCommit()) throw new ProjectError('conflict');
      const next = await history.insertArtwork(
        project,
        document.id,
        page.id,
        { ...data, id, assetId: crypto.randomUUID(), position, layerId },
        new Date().toISOString(),
        canCommit,
      );
      setProject(next);
      setFocusTarget({ id, nonce: Date.now(), selectOnly: true });
      setError(null);
      setPendingNavigation(false);
    } catch (error) {
      if (!isCurrent()) return;
      setErrorPath(null);
      if (error instanceof ProjectError && error.code === 'conflict')
        setError('artwork.conflict');
      else if (error instanceof ProjectError && error.code === 'tooLarge')
        setError('artwork.limit');
      else if (error instanceof EditError && error.code === 'layer')
        setError('diagram.error.layer');
      else setError(vector ? 'artwork.invalidSvg' : 'artwork.invalidImage');
    } finally {
      setPendingArtwork((count) => count - 1);
    }
  }
  function beginPageImageExport() {
    const source = capturePage();
    if (!source) return;
    const { project, document, page, loadVersion } = source;
    let plan: DiagramExportPlan | null = null;
    let planError: MessageKey | null = null;
    try {
      plan = planDiagramExport(
        page,
        renderStyles,
        project.datasets,
        document,
        project,
      );
    } catch (error) {
      planError =
        error instanceof DiagramExportError
          ? `diagramExport.error.${error.code}`
          : 'diagramExport.error.encoding';
    }
    setPageImageTarget({
      projectId: project.manifest.projectId,
      pageId: page.id,
      loadVersion,
      plan,
      planError,
    });
  }
  function beginPrint() {
    const source = capturePage();
    if (source) setPrintTarget(source);
  }
  function beginHtmlExport() {
    const source = capturePage();
    if (source) setHtmlTarget(source);
  }
  function currentExportPage(
    projectId: string,
    pageId: string,
    version: number,
  ): boolean {
    return (
      !navigationLock.current &&
      session.current === version &&
      workspacePageRef.current === pageId &&
      projectRef.current?.manifest.projectId === projectId
    );
  }
  async function exportPageImage(selection: DiagramExportSelection) {
    const target = pageImageTarget;
    if (!target?.plan || !pageImageOpen)
      throw new DiagramExportError('encoding');
    const currentPage = () =>
      currentExportPage(target.projectId, target.pageId, target.loadVersion);
    if (!currentPage()) throw new DiagramExportError('encoding');

    setNotice(null);
    const style = getComputedStyle(document.documentElement);
    const file = await createDiagramExport(target.plan, {
      ...selection,
      locale,
      palette: {
        ink: style.getPropertyValue('--ink').trim(),
        surface: style.getPropertyValue('--surface').trim(),
        muted: style.getPropertyValue('--surface-muted').trim(),
        canvas: style.getPropertyValue('--canvas').trim(),
      },
    });
    if (!currentPage()) throw new DiagramExportError('encoding');
    return saveDiagramFile(file, selection.format, target.plan.title);
  }
  async function loadPrintTarget() {
    if (!printTarget || !printOpen) throw new DiagramExportError('encoding');
    const { project, document, page, loadVersion } = printTarget;
    const verify = () => {
      if (!currentExportPage(project.manifest.projectId, page.id, loadVersion))
        throw new DiagramExportError('encoding');
    };
    verify();
    const renderer = await import('./pdf-export');
    verify();
    return { project, document, page, renderer, verify };
  }
  async function previewPrint(selection: PrintSelection, pageIndex: number) {
    const { project, document, page, renderer } = await loadPrintTarget();
    return renderer.createPrintPreview(
      project,
      document.id,
      page.id,
      selection,
      pageIndex,
      locale,
    );
  }
  async function printPages(selection: PrintSelection) {
    const { project, document, page, renderer, verify } =
      await loadPrintTarget();
    const sheets = renderer.createPrintDocumentSheets(
      project,
      document.id,
      page.id,
      selection,
      locale,
    );
    setNotice(null);
    await printStudioDocument(sheets, async () => {
      verify();
      if (native) await native.invoke<void>('studio_print', {});
      else window.print();
    });
  }
  async function exportPdf(selection: PrintSelection) {
    const { project, document, page, renderer, verify } =
      await loadPrintTarget();
    setNotice(null);
    const file = await renderer.createPdfExport(
      project,
      document.id,
      page.id,
      selection,
      locale,
    );
    verify();
    return saveDiagramFile(
      file,
      'pdf',
      selection.scope === 'page' ? page.title : document.title,
    );
  }
  async function exportHtml(
    scope: HtmlExportScope,
    options: HtmlExportOptions,
  ) {
    if (!htmlTarget || !htmlOpen) throw new DiagramExportError('encoding');
    const { project, document, page, loadVersion } = htmlTarget;
    const stillCurrent = () =>
      currentExportPage(project.manifest.projectId, page.id, loadVersion);
    if (!stillCurrent()) throw new DiagramExportError('encoding');
    setNotice(null);
    const file = await createHtmlExport(
      project,
      document.id,
      page.id,
      scope,
      locale,
      options,
    );
    if (!stillCurrent()) throw new DiagramExportError('encoding');
    const title =
      scope === 'page'
        ? page.title
        : scope === 'document'
          ? document.title
          : project.manifest.title;
    return saveDiagramFile(file, 'html', title);
  }
  async function saveDiagramFile(
    file: Awaited<ReturnType<typeof createDiagramExport>>,
    format:
      | DiagramExportSelection['format']
      | 'pdf'
      | 'html'
      | 'pagejson'
      | 'drawioreport'
      | 'sql'
      | DiagramOutput,
    suggestedName: string,
  ) {
    if (native) {
      const graph =
        format === 'sql' ||
        format === 'mmd' ||
        format === 'md' ||
        format === 'dot' ||
        format === 'json' ||
        format === 'pagejson';
      const messageGroup =
        format === 'pdf' || format === 'html'
          ? (`${format}Export` as const)
          : 'diagramExport';
      const labels =
        format === 'drawioreport'
          ? {
              title: t('drawio.saveReport'),
              filter: t('drawio.reportType'),
              overwriteMessage: t('drawio.reportOverwrite'),
            }
          : graph
            ? {
                title: t(
                  format === 'pagejson'
                    ? 'source.exportJson'
                    : 'export.graph.title',
                ),
                filter: t(
                  `export.graph.${format === 'pagejson' ? 'json' : format}`,
                ),
                overwriteMessage: t('export.graph.overwrite'),
              }
            : {
                title: t(`${messageGroup}.saveAs`),
                filter: t(
                  format === 'pdf' || format === 'html'
                    ? `${format}Export.fileType`
                    : `diagramExport.format.${format}`,
                ),
                overwriteMessage: t(`${messageGroup}.overwrite`),
              };
      const path = await native.invoke<string | null>('diagram_export', {
        format,
        bytes: Array.from(file.bytes),
        suggestedName,
        labels: {
          ...labels,
          overwriteTitle: t('export.overwriteTitle'),
          overwrite: t('export.replace'),
          cancel: t('project.cancel'),
        },
      });
      return Boolean(path);
    }
    downloadFile(
      file.filename,
      new Blob([file.bytes], { type: file.mimeType }),
    );
    return true;
  }
  async function exportDataCsv(
    datasetId: string,
  ): Promise<'saved' | 'cancelled' | MessageKey> {
    const current = projectRef.current;
    const dataset = current?.datasets.find(({ id }) => id === datasetId);
    if (
      !dataset ||
      !dataOpen ||
      current?.manifest.projectId !== dataTarget?.projectId ||
      session.current !== dataTarget?.loadVersion ||
      navigationLock.current
    )
      return 'data.error.export';
    try {
      const bytes = exportDatasetCsv(dataset);
      if (native) {
        const path = await native.invoke<string | null>('dataset_export', {
          suggestedName: dataset.title,
          bytes: Array.from(bytes),
          labels: {
            title: t('data.exportTitle'),
            filter: t('data.exportCsvFileType'),
            overwriteTitle: t('export.overwriteTitle'),
            overwriteMessage: t('data.exportOverwrite'),
            overwrite: t('export.replace'),
            cancel: t('project.cancel'),
          },
        });
        return path ? 'saved' : 'cancelled';
      }
      const title = Array.from(dataset.title)
        .slice(0, 100)
        .join('')
        .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
        .trim()
        .replace(/^\.+|\.+$/g, '');
      downloadFile(
        `koxora-${title || 'dataset'}.csv`,
        new Blob([bytes], { type: 'text/csv;charset=utf-8' }),
      );
      return 'saved';
    } catch (error) {
      if (error instanceof DatasetCsvError)
        return error.code === 'limit'
          ? 'data.error.exportLimit'
          : 'data.error.exportInvalid';
      return 'data.error.export';
    }
  }
  const resumeExport = useEffectEvent(() => {
    if (
      !queuedExport ||
      busy ||
      navigationLock.current ||
      dialogOpen ||
      propertyDraft ||
      (canvasRef.current && !canvasRef.current.prepare())
    )
      return;
    setQueuedExport(null);
    if (projectRef.current?.manifest.projectId === queuedExport)
      void exportFile(true);
  });
  useEffect(() => {
    if (!queuedExport || busy || navigationBusy || dialogOpen || propertyDraft)
      return;
    const timer = window.setTimeout(() => resumeExport(), 0);
    return () => window.clearTimeout(timer);
  }, [queuedExport, busy, navigationBusy, dialogOpen, propertyDraft]);
  const workspaceShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const key = shortcutKey(event);
    if (
      key === ',' &&
      event.ctrlKey !== event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      !document.querySelector('dialog[open]')
    ) {
      event.preventDefault();
      if (!event.repeat) setSettingsCategory('workspace');
      return;
    }
    if (helpShortcut(event)) {
      event.preventDefault();
      if (!event.repeat && !shortcutsOpen) showShortcuts();
      return;
    }
    const edit = editingShortcut(event);
    if (edit) {
      if (
        !workspacePageId ||
        navigationBusy ||
        propertyDraft ||
        (busy && operation !== 'saving') ||
        fieldShortcutTarget(event.target) ||
        document.querySelector('dialog[open]') ||
        !(event.target instanceof Element) ||
        !event.target.closest(
          '.office-quickbar, .office-menubar, .canvas-workbook',
        ) ||
        event.target.closest(
          '.interactive-canvas, .source-open, .inspector-tabs, .panel-divider, [role=tree],[role=menu],a[href]',
        ) ||
        (edit === 'copy' && window.getSelection()?.isCollapsed === false)
      )
        return;
      event.preventDefault();
      canvasRef.current?.run(edit);
      return;
    }
    const print =
      key === 'p' && !event.shiftKey && Boolean(workspacePageRef.current);
    if (
      event.ctrlKey === event.metaKey ||
      event.altKey ||
      (key !== 's' && !print) ||
      !projectRef.current
    )
      return;
    if (
      (event.target instanceof Element && event.target.closest('dialog')) ||
      document.querySelector('dialog[open]:not([data-live-editor])')
    ) {
      if (print) event.preventDefault();
      return;
    }
    event.preventDefault();
    if (event.repeat) return;
    if (event.target === nameRef.current) nameRef.current?.blur();
    if (print) beginPrint();
    else void exportFile();
  });
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => workspaceShortcut(event);
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);
  const projectDetails = project && (
    <InfoDisclosure
      className="office-project-details"
      title={t('workspace.details')}
    >
      <dl className="project-properties">
        <div>
          <dt>{t('workspace.documents')}</dt>
          <dd>{project.documents.length}</dd>
        </div>
        <div>
          <dt>{t('workspace.pages')}</dt>
          <dd>
            {project.documents.reduce((n, doc) => n + doc.pages.length, 0)}
          </dd>
        </div>
        <div>
          <dt>{t('workspace.datasets')}</dt>
          <dd>{project.datasets.length}</dd>
        </div>
        <div>
          <dt>{t('workspace.assets')}</dt>
          <dd>{project.assets.length}</dd>
        </div>
      </dl>
      <div className="inspector-section">
        <h3>{t('workspace.updated')}</h3>
        <p>{date(project.manifest.updatedAt)}</p>
        <h3>{t('workspace.created')}</h3>
        <p>{date(project.manifest.createdAt)}</p>
      </div>
      <div className="storage-note">
        <Icon name="shield" />
        <h3>{t('workspace.autosaveTitle')}</h3>
        <p>{t('workspace.autosaveDescription')}</p>
      </div>
      <button
        className="button recovery-button"
        disabled={busy || !token}
        onClick={() =>
          setConfirmation({
            message: 'project.recoverConfirm',
            action: () =>
              replace(() => void open(project.manifest.projectId, true)),
          })
        }
      >
        <Icon name="refresh" />
        {t('project.recover')}
      </button>
    </InfoDisclosure>
  );
  function storageChanged() {
    recovery.reload();
    setRecoverBatch(false);
    setHideRecovery(false);
    setLibraryClipboard([]);
    ai?.conversation.pending?.stop();
    ai?.update((old) => ({ ...old, access: undefined }));
    setGraphDialog(null);
    setQueuedFollow(null);
    setQueuedExport(null);
    setFocusTarget(null);
    setMissingTarget(false);
    setNotice(null);
    history.clear();
    session.current += 1;
    setLoadVersion(session.current);
    setProject(null);
    setSaved(null);
    setToken(null);
    setPageId(null);
    setPendingNavigation(false);
    setView('dashboard');
    setExpanded(false);
    setPropertyDraft(false);
  }
  const visibleError =
    error ??
    (pickerFailure === project?.manifest.projectId
      ? 'export.pickerError'
      : null);
  const errorMessage = visibleError && (
    <div className="notification error" role="alert">
      <strong>{t('feedback.attention')}</strong>
      <span>
        {t(visibleError)}
        {error === 'tree.transferDraft' && blockedPage && (
          <>
            {' '}
            <bdi>{blockedPage}</bdi>
          </>
        )}
        {error && errorPath && (
          <> {t('project.error.location', { path: errorPath })}</>
        )}
      </span>
      <button
        className="icon-button"
        aria-label={t('feedback.dismiss')}
        onClick={() => {
          if (error) setError(null);
          else setPickerFailure(null);
        }}
      >
        <Icon name="close" />
      </button>
    </div>
  );
  const navigation = (
    <ProjectTree
      libraryActions={libraryActions}
      emptyTrash={emptyTrash}
      project={project}
      saved={saved}
      pageId={pageId}
      items={items}
      trash={trash}
      busy={busy}
      locked={
        propertyDraft || navigationBusy || (busy && operation !== 'saving')
      }
      locale={locale}
      error={error}
      onOpen={openFromTree}
      hasPendingInput={() => !!canvasRef.current?.hasPendingInput()}
      onCreate={createFromTree}
      onSelect={switchPage}
      onCommand={workbook}
      onProjectAction={projectAction}
      onPreparePurge={prepareProjectPurge}
      onAddChild={addChild}
      order={projectOrder}
      loadBranch={loadTransferTarget}
      branchVersion={branchVersion}
      onHistory={travel}
    />
  );
  const unavailable =
    !project || navigationBusy || (busy && operation !== 'saving');
  const insertDisabled =
    unavailable ||
    propertyDraft ||
    !activePage ||
    ![...layerStates(activePage.layers).values()].some(
      (layer) => layer.editable,
    );
  const selected = commandState.selected;
  const command = (action: CanvasCommand) => () =>
    canvasRef.current?.run(action);
  const openImport = () =>
    replace(() => {
      setError(null);
      setImporting(true);
    });
  const dataUnavailable = unavailable || propertyDraft || view !== 'workspace';
  const csvUnavailable = dataUnavailable || !project?.datasets.length;
  const importDataset = () => openProjectData('import');
  const exportDataset = () => openProjectData('export');
  const webLegal: OfficeMenuItem[] = native
    ? []
    : [
        { label: '', separator: true },
        {
          label: t('legal.notice'),
          href: `https://koxora.app/${locale === 'de' ? 'de' : 'en'}/legal-notice/`,
        },
        {
          label: t('legal.privacy'),
          href: `https://koxora.app/${locale === 'de' ? 'de' : 'en'}/privacy-policy/`,
        },
      ];
  const toolbarItems: OfficeMenuItem[] = workspacePageId
    ? viewBars
        .filter(
          (key) =>
            layout[key] !== 'hidden' &&
            (key !== 'pages' ||
              layout.tabs ||
              layout.rename ||
              layout.add ||
              (layout.document && (project?.documents.length ?? 0) > 1)),
        )
        .map((key) => ({
          label: t(barLabels[key]),
          checked: displayed[key] !== 'hidden',
          action: () => savedLayout.toggleBar(key),
        }))
    : [];
  const menus: {
    label: string;
    disabled?: boolean;
    items: OfficeMenuItem[];
  }[] = [
    {
      label: t('office.menu.file'),
      items: [
        {
          label: t('project.create'),
          action: () => replace(create),
          disabled: busy || propertyDraft,
          shortcut: '',
        },
        {
          label: t('marketplace.title'),
          assistant: 'marketplace',
          action: showMarketplace,
          disabled: busy || propertyDraft,
        },
        ...(native && recovery.receipts.length
          ? [
              {
                label: t('ai.recovery'),
                action: () => setRecoverBatch(true),
                disabled: busy || propertyDraft || !!ai?.conversation.waiting,
              },
            ]
          : []),
        {
          label: t('office.recent'),
          children: items.slice(0, 12).map((item) => ({
            label: item.title ?? t('project.unreadable'),
            action: () => openFromTree(item.id),
            disabled: busy || propertyDraft,
          })),
          disabled: !items.length,
        },
        { label: '', separator: true },
        {
          label: t(projectSaveLabel),
          action: () => void exportFile(),
          disabled: unavailable || propertyDraft || pickingFile,
          shortcut: 'Ctrl+S',
        },
        ...(pickerAvailable
          ? [
              {
                label: t('export.download'),
                action: () => void exportFile(true),
                disabled: unavailable || propertyDraft || pickingFile,
              },
            ]
          : []),
        {
          label: t('templates.saveAs'),
          assistant: 'saveTemplate',
          action: beginSaveTemplate,
          disabled: !project || view !== 'workspace' || busy || propertyDraft,
        },
        { label: '', separator: true },
        {
          label: t('office.menu.import'),
          disabled: busy || propertyDraft,
          children: [
            { label: t('office.menu.projectFile'), action: openImport },
            {
              label: t('office.menu.drawio'),
              action: () => setGraphDialog('drawio'),
            },
            {
              label: t('office.menu.diagramText'),
              assistant: 'importDiagram',
              assistantLabel: t('import.graph.title'),
              action: () => setGraphDialog('import'),
            },
            {
              label: t('office.menu.sqlSchema'),
              action: () => setGraphDialog('sql'),
            },
          ],
        },
        {
          label: t('office.menu.export'),
          disabled: unavailable || propertyDraft || !workspacePageId,
          children: [
            {
              label: t('office.menu.pageImage'),
              assistant: 'exportImage',
              assistantLabel: t('diagramExport.menu'),
              action: beginPageImageExport,
            },
            {
              label: t('office.menu.html'),
              assistant: 'exportHtml',
              assistantLabel: t('htmlExport.menu'),
              action: beginHtmlExport,
            },
            {
              label: t('office.menu.diagramStructure'),
              assistant: 'exportStructure',
              assistantLabel: t('export.graph.title'),
              action: () => {
                const source = capturePage();
                if (source) setGraphDialog(source);
              },
            },
          ],
        },
        {
          label: t('pdfExport.printMenu'),
          assistant: 'print',
          action: beginPrint,
          disabled: unavailable || propertyDraft || !workspacePageId,
          shortcut: 'Ctrl+P',
        },
        { label: '', separator: true },
        {
          label: t('office.settings'),
          action: () => setSettingsCategory('general'),
        },
      ],
    },
    {
      label: t('office.menu.edit'),
      disabled: !workspacePageId,
      items: [
        {
          label: t('editing.undo'),
          action: command('undo'),
          disabled:
            unavailable ||
            propertyDraft ||
            !activePage ||
            !activeDocument ||
            !project ||
            !history.status(project, activeDocument.id, activePage.id).undo,
          shortcut: 'Ctrl+Z',
        },
        {
          label: t('editing.redo'),
          action: command('redo'),
          disabled:
            unavailable ||
            propertyDraft ||
            !activePage ||
            !activeDocument ||
            !project ||
            !history.status(project, activeDocument.id, activePage.id).redo,
          shortcut: 'Ctrl+Y',
        },
        { label: '', separator: true },
        {
          label: t('editing.copy'),
          action: command('copy'),
          disabled: unavailable || !selected || propertyDraft,
          shortcut: 'Ctrl+C',
        },
        {
          label: t('editing.paste'),
          action: command('paste'),
          disabled: unavailable || !commandState.canPaste || propertyDraft,
          shortcut: 'Ctrl+V',
        },
        {
          label: t('editing.duplicate'),
          action: command('duplicate'),
          disabled: unavailable || !selected || propertyDraft,
          shortcut: 'Ctrl+D',
        },
        {
          label: t('editing.delete'),
          action: command('delete'),
          disabled: unavailable || !selected || propertyDraft,
          shortcut: 'Delete',
        },
        {
          label: t('office.selectAll'),
          action: command('selectAll'),
          disabled: unavailable || propertyDraft,
          shortcut: 'Ctrl+A',
        },
        ...(view === 'workspace' && commandState.selectedLane
          ? [
              {
                label: t('swimlane.selectContents'),
                action: command('selectLaneContents'),
                disabled: unavailable || propertyDraft,
              },
            ]
          : []),
      ],
    },
    {
      label: t('office.menu.view'),
      items: [
        {
          label: t('nav.workspace'),
          assistant: 'workspace',
          action: () => setSettingsCategory('workspace'),
          shortcut: 'Ctrl+,',
        },
        ...(layout.navigator !== 'hidden'
          ? [
              {
                label: t('office.navigation'),
                assistant: 'navigator',
                checked: navigatorVisible,
                action: toggleNavigator,
              },
            ]
          : []),
        ...(layout.objects !== 'hidden'
          ? [
              {
                label: t('format.objects'),
                assistant: 'objects',
                checked: commandState.objectsVisible,
                action: () => canvasRef.current?.toggleObjects(),
                disabled: !workspacePageId,
              },
            ]
          : []),
        ...(hasInspector
          ? [
              {
                label: t('office.inspector'),
                checked: !!workspacePageId && commandState.propertiesVisible,
                action: () => canvasRef.current?.toggleProperties(),
                disabled: !workspacePageId,
              },
            ]
          : []),
        ...(toolbarItems.length
          ? [{ label: t('panels.toolbars'), children: toolbarItems }]
          : []),
        { label: '', separator: true },
        {
          label: t('canvas.zoomIn'),
          assistant: 'zoomIn',
          action: () => canvasRef.current?.zoom('in'),
          disabled: !workspacePageId,
        },
        {
          label: t('canvas.zoomOut'),
          assistant: 'zoomOut',
          action: () => canvasRef.current?.zoom('out'),
          disabled: !workspacePageId,
        },
        {
          label: t('canvas.reset'),
          assistant: 'resetZoom',
          action: () => canvasRef.current?.zoom('reset'),
          disabled: !workspacePageId,
        },
        {
          label: t('canvas.fit'),
          assistant: 'fit',
          action: () => canvasRef.current?.zoom('fit'),
          disabled: !workspacePageId,
        },
        {
          label: t(expanded ? 'canvas.restore' : 'canvas.expand'),
          checked: expanded,
          action: () => {
            if (!canvasRef.current || canvasRef.current.prepare())
              setExpanded((value) => !value);
          },
          disabled: !workspacePageId,
        },
      ],
    },
    {
      label: t('office.menu.insert'),
      disabled: view !== 'workspace' || !project,
      items: [
        {
          label: t('office.menu.insertShapes'),
          assistant: 'shapes',
          action: () => canvasRef.current?.browseInsert('shapes'),
          disabled: insertDisabled,
        },
        {
          label: t('shape.text'),
          assistant: 'text',
          action: () => canvasRef.current?.tool('text'),
          disabled: insertDisabled,
        },
        {
          label: t('shape.table'),
          assistant: 'table',
          action: () => canvasRef.current?.tool('table'),
          disabled: insertDisabled,
        },
        {
          label: t('chart.insert'),
          assistant: 'chart',
          action: beginChartInsert,
          disabled: insertDisabled,
        },
        {
          label: t('artwork.image'),
          action: () => imageInput.current?.click(),
          disabled: insertDisabled,
        },
        {
          label: t('artwork.svg'),
          action: () => vectorInput.current?.click(),
          disabled: insertDisabled,
        },
        { label: '', separator: true },
        {
          label: t('office.menu.insertConnections'),
          assistant: 'connections',
          action: () => canvasRef.current?.browseInsert('connections'),
          disabled: insertDisabled,
        },
        {
          label: t('shape.freehand'),
          assistant: 'draw',
          action: () => canvasRef.current?.tool('freehand'),
          disabled: insertDisabled,
        },
      ],
    },
    {
      label: t('office.menu.format'),
      disabled: !project,
      items: [
        {
          label: t('diagram.properties'),
          action: command('properties'),
          disabled: unavailable || !selected,
        },
        {
          label: t(commandState.selectedChart ? 'chart.edit' : 'rich.edit'),
          action: command('text'),
          disabled: unavailable || selected !== 1 || propertyDraft,
        },
        {
          label: t('transform.heading'),
          disabled: unavailable || !selected || propertyDraft,
          children: (
            [
              'rotateLeft',
              'rotateRight',
              'flipHorizontal',
              'flipVertical',
            ] as const
          ).map((action) => ({
            label: t(`transform.${action}`),
            action: command(action),
          })),
        },
        {
          label: t('stack.heading'),
          disabled: unavailable || !selected || propertyDraft,
          children: (['forward', 'backward', 'front', 'back'] as const).map(
            (action) => ({
              label: t(`stack.${action}`),
              action: command(action),
            }),
          ),
        },
        {
          label: t('format.align'),
          disabled: unavailable || selected < 2 || propertyDraft,
          children: (
            [
              'left',
              'center',
              'right',
              'top',
              'middle',
              'bottom',
              'horizontal',
              'vertical',
            ] as const
          ).map((action) => ({
            label: t(`editing.align.${action}` as MessageKey),
            action: command(action),
            preview: (active) =>
              canvasRef.current?.preview(active ? action : null),
          })),
        },
        {
          label: t('arrange.tidy'),
          action: command('tidy'),
          preview: (active) =>
            canvasRef.current?.preview(active ? 'tidy' : null),
          disabled: unavailable || selected < 2 || propertyDraft,
        },
        {
          label: t('network.properties'),
          disabled: unavailable || propertyDraft,
          action: command('networkProperties'),
        },
        {
          label: t('network.arrange'),
          disabled: unavailable || propertyDraft,
          action: command('networkLayout'),
        },
        {
          label: t('arrange.automatic'),
          disabled:
            unavailable || commandState.selectedNodes < 2 || propertyDraft,
          children: automaticLayoutActions.map((action) => ({
            label: t(`arrange.${action}`),
            action: command(action),
            preview: (active) =>
              canvasRef.current?.preview(active ? action : null),
          })),
        },
      ],
    },
    {
      label: t('office.menu.data'),
      disabled: dataUnavailable,
      items: [
        {
          label: t('data.menu'),
          assistant: 'data',
          action: () => openProjectData(),
        },
        {
          label: t('data.importMenu'),
          assistant: 'importData',
          action: importDataset,
        },
        {
          label: t('data.exportMenu'),
          assistant: 'exportData',
          action: exportDataset,
          disabled: csvUnavailable,
        },
        { label: '', separator: true },
        {
          label: t('data.chartMenu'),
          action: beginChartInsert,
          disabled: insertDisabled,
        },
        {
          label: t('chart.edit'),
          action: command('text'),
          disabled: selected !== 1 || !commandState.selectedChart,
        },
      ],
    },
    {
      label: t('office.menu.help'),
      items: [
        {
          label: t('canvas.help'),
          assistant: 'shortcuts',
          action: showShortcuts,
          shortcut: 'F1',
        },
        {
          label: t('license.title'),
          action: () => setLicenseOpen(true),
        },
        ...(serviceWorker
          ? [
              {
                label: t('updates.check'),
                action: () => manualWebCheck.current(),
              },
            ]
          : []),
        ...webLegal,
      ],
    },
  ];
  async function restoreBatch(id: BatchReceipt, ids: string[]) {
    if (
      ai?.conversation.waiting ||
      propertyDraft ||
      pendingArtwork ||
      canvasRef.current?.hasPendingInput()
    )
      return false;
    return preserveAndRun(async () => {
      const journal = await desktopRecovery();
      for (const target of ids) revokeBeforeReplacement(target);
      let restored;
      try {
        restored = await journal.restore(
          repository,
          id,
          ids,
          () => session.current === loadVersion,
        );
      } catch (error) {
        if (error instanceof PartialBatchError) {
          // preserveAndRun flushed the active draft before attempting restore.
          // Never autosave the displaced in-memory revision back over a file.
          for (const target of ids) closeDeletedProject(target);
          setHideRecovery(false);
          setRecoverBatch(false);
          setBranchVersion((v) => v + 1);
          await refresh().catch(() => undefined);
        }
        throw error;
      } finally {
        recovery.reload();
      }
      const active = restored.find(
        (r) =>
          r.project.manifest.projectId ===
          projectRef.current?.manifest.projectId,
      );
      return () => {
        if (active) {
          enter(active.project);
          setToken(active.token);
          setSaved(active.project);
        }
        setBranchVersion((v) => v + 1);
        setNotice(t('ai.recovered', { count: restored.length }));
      };
    });
  }
  async function saveAssistantPlans(
    plans: AssistantPlan[],
    access: import('./ai-project-scope').ProjectAccess,
    canCommit: () => boolean,
    reviewed = false,
    progress?: (done: number, total: number) => void,
    committed?: (id: string, token: string) => void,
  ): Promise<import('./navigation-context').AssistantSave> {
    if (
      access.mode !== 'all' ||
      access !== ai?.conversation.access ||
      !plans.length ||
      propertyDraft ||
      pendingArtwork ||
      dialogOpen ||
      session.current !== loadVersion ||
      canvasRef.current?.hasPendingInput() ||
      !canCommit() ||
      plans.some(
        ({ before, after, deletion }) =>
          !access.ids.includes(before.manifest.projectId) ||
          before.manifest.projectId !== after.manifest.projectId ||
          (deletion && !reviewed),
      )
    )
      return 'ai.conflict';
    const active = plans.find(
      (plan) => plan.before.manifest.projectId === project?.manifest.projectId,
    );
    if (active && project !== active.before) return 'ai.conflict';
    const trash = plans.find((plan) =>
      plan.changes.some((c) => c.op === 'deleteProject'),
    );
    if (
      trash &&
      (!reviewed || plans.length !== 1 || trash.changes.length !== 1)
    )
      return 'ai.conflict';
    let partial = false;
    let cancelled = false;
    const stop = () => {
      cancelled = true;
    };
    let noChanges = false;
    const savedAll = await preserveAndRun(async (latest) => {
      const current = projectRef.current;
      const valid = () =>
        !cancelled &&
        canCommit() &&
        session.current === loadVersion &&
        current === projectRef.current &&
        (!active || active.before === current);
      if (!valid()) throw new ProjectError('conflict');
      const expected = (plan: AssistantPlan) => {
        const revision =
          plan === active ? latest : assistantRevisions.get(plan.before);
        if (!revision) throw new ProjectError('conflict');
        return revision;
      };
      if (trash) {
        const id = trash.before.manifest.projectId;
        await repository.setDeleted(id, expected(trash), true);
        revokeBeforeReplacement(id);
        closeDeletedProject(id);
        return;
      }
      const staged = active && history.prepareWorkspace(active);
      if (active && plans.length === 1 && staged?.project === active.before) {
        noChanges = true;
        return;
      }
      const entries = plans.map((plan) => ({
        project: plan === active && staged ? staged.project : plan.after,
        expected: expected(plan),
      }));
      try {
        const journal =
          native && entries.length > 1 ? await desktopRecovery() : undefined;
        const tokens = await repository.saveBatch(
          entries,
          valid,
          journal,
          (done, total) => {
            if (total > 1) showBatch({ current: done + 1, total, stop });
            progress?.(done, total);
          },
        );
        showBatch(null);
        entries.forEach((entry, i) =>
          committed?.(entry.project.manifest.projectId, tokens[i]),
        );
        if (staged && active)
          return () => {
            staged.commit();
            setToken(tokens[plans.indexOf(active)]);
            setSaved(staged.project);
            setProject(staged.project);
            setPageId(activePageId(staged.project));
            setPendingNavigation(false);
            setFocusTarget(null);
            setSourceVersion((n) => n + 1);
          };
      } catch (error) {
        if (error instanceof PartialBatchError) {
          partial = true;
          await refresh().catch(() => undefined);
        }
        throw error;
      }
    });
    showBatch(null);
    if (plans.length > 1) recovery.reload();
    if (plans.some((plan) => plan !== active))
      setBranchVersion((version) => version + 1);
    if (!savedAll)
      return partial
        ? 'ai.partialSave'
        : cancelled
          ? 'ai.stopped'
          : 'ai.conflict';
    if (noChanges) return 'ai.noChanges';
    if (trash) return 'ai.trashed';
    return active && plans.length === 1 ? 'ai.applied' : 'ai.savedProjects';
  }
  const projectNavigation: import('react').ContextType<
    typeof NavigationContext
  > = {
    projects: items,
    // The library chat is outside the inert workbook. A reviewed save
    // must publish its new snapshots before another step can start.
    busy: navigationBusy || (busy && operation !== 'saving'),
    loadProject: async (id) => {
      const current = projectRef.current;
      if (current?.manifest.projectId === id) return current;
      const opened = await repository.open(id);
      assistantRevisions.set(opened.project, opened.token);
      return opened.project;
    },
    assistant: {
      settings: () => setSettingsCategory('ai'),
      tools: [
        ...(['properties', 'editor'] as const).map((id) => ({
          id,
          label: t(id === 'properties' ? 'office.properties' : 'source.editor'),
          run: () => canvasRef.current?.openPane(id),
          disabled: !workspacePageId,
        })),
        ...menus.flatMap((group) => menuTools(group.items, group.disabled)),
      ],
      current: workspacePageId ? project : null,
      create: saveNewProject,
      savePlans: saveAssistantPlans,
      checkStep: async (targets, expected) => {
        if (navigationLock.current) throw new ProjectError('conflict');
        const revisions = new Map<string, string>();
        for (const target of targets) {
          const id = target.manifest.projectId;
          const previous =
            target === project && project === saved
              ? token
              : assistantRevisions.get(target);
          if (!previous || (expected && expected.get(id) !== previous))
            throw new ProjectError('conflict');
          await repository.checkRevision(id, previous);
          revisions.set(id, previous);
        }
        if (
          navigationLock.current ||
          (expected && expected.size !== revisions.size) ||
          session.current !== loadVersion ||
          propertyDraft ||
          projectRef.current !== project ||
          canvasRef.current?.hasPendingInput()
        )
          throw new ProjectError('conflict');
        return revisions;
      },
      apply: (plan) => {
        if (
          navigationLock.current ||
          busy ||
          propertyDraft ||
          session.current !== loadVersion ||
          canvasRef.current?.hasPendingInput() ||
          snapshot() !== plan.before
        )
          return false;
        try {
          const next = history.workspace(plan);
          setProject(next);
          setFocusTarget(null);
          setPendingNavigation(false);
          setSourceVersion((n) => n + 1);
          setError(null);
          return true;
        } catch {
          return false;
        }
      },
      saveCopy: async (next) => {
        if (navigationLock.current || busy) return false;
        try {
          const now = new Date().toISOString();
          const copy = copyTemplateProject(
            next,
            () => crypto.randomUUID(),
            now,
          );
          const name = t('tabs.copyName', {
            name: next.manifest.title.slice(0, 980),
          });
          await repository.save(renameProject(copy, name, now), null);
        } catch {
          // A failed copy must never suspend autosave of the original.
          return false;
        }
        try {
          await refresh();
        } catch {
          // The copy already exists. Never write it twice on a list error.
        }
        return true;
      },
    },
    follow: followTarget,
  };
  const library = (
    <StartPage
      libraryActions={libraryActions}
      project={project}
      items={orderedProjects(items, projectOrder.ids)}
      order={projectOrder}
      busy={busy}
      operation={operation}
      locale={locale}
      native={!!native}
      titleRef={titleRef}
      onCreate={() => replace(create)}
      onMarketplace={showMarketplace}
      onImport={openImport}
      onRefresh={() => {
        setOperation('loading');
        void refresh()
          .catch(report)
          .finally(() => setOperation(null));
      }}
      onOpen={(id) => replace(() => void open(id))}
      onRecover={(id) =>
        setConfirmation({
          message: 'project.recoverConfirm',
          action: () => replace(() => void open(id, true)),
        })
      }
      onRename={renameStored}
    />
  );
  return (
    <div
      data-navigator={layout.navigator}
      data-inspector={layout.properties}
      data-header={displayed.header}
      data-quick={displayed.quick}
      data-menu={layout.menu}
      data-tools={displayed.tools}
      data-title={displayed.title}
      data-objects={layout.objects}
      data-pages={displayed.pages}
      data-zoom={displayed.zoom}
      className={`application-body office-application ${view !== 'workspace' || !project ? 'office-dashboard' : ''} ${navigatorVisible ? '' : 'navigator-hidden'}`}
      onDragOver={(event) => {
        if (!native && event.dataTransfer.types.includes('Files'))
          event.preventDefault();
      }}
      onDrop={(event) => {
        if (native || !event.dataTransfer.files.length) return;
        event.preventDefault();
        if (dataOpen || pageImageOpen || printOpen || htmlOpen) return;
        const files = Array.from(event.dataTransfer.files);
        if (dropped.length + files.length > 32) {
          setError('opening.tooMany');
          return;
        }
        setDropped((current) => [...current, ...files]);
      }}
    >
      {view === 'workspace' && project && displayed.quick === 'hidden' && (
        <button
          type="button"
          className="layout-access office-tool-button"
          aria-label={t('office.settings')}
          title={t('nav.workspace')}
          onClick={() => setSettingsCategory('workspace')}
        >
          <Icon name="settings" />
        </button>
      )}
      <OfficeMenubar label={t('office.menu.label')} menus={menus} />
      <input
        hidden
        ref={imageInput}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        aria-label={t('artwork.image')}
        onChange={(event) => void insertArtwork(event.currentTarget, false)}
      />
      <input
        hidden
        ref={vectorInput}
        type="file"
        accept=".svg,image/svg+xml"
        aria-label={t('artwork.svg')}
        onChange={(event) => void insertArtwork(event.currentTarget, true)}
      />
      {shortcutsOpen && (
        <KeyboardShortcuts
          locale={locale}
          onClose={() => setShortcutsOpen(false)}
        />
      )}
      {licenseOpen && (
        <LicenseDialog locale={locale} onClose={() => setLicenseOpen(false)} />
      )}
      <header
        className={`office-quickbar ${project && view === 'workspace' ? 'workspace-header' : ''}`}
        role="toolbar"
        aria-label={t('office.fileTools')}
      >
        <button
          className="office-tool-button"
          aria-label={t('project.create')}
          title={t('project.create')}
          disabled={busy || propertyDraft}
          onClick={() => replace(create)}
        >
          <Icon name="plus" />
        </button>
        <button
          className="office-tool-button"
          aria-label={t('project.import')}
          title={t('project.import')}
          disabled={busy || propertyDraft}
          onClick={openImport}
        >
          <Icon name="import" />
        </button>
        <button
          className="office-tool-button"
          aria-label={t(projectSaveLabel)}
          title={
            t(projectSaveLabel) +
            ' · ' +
            (isMacPlatform(navigator.platform)
              ? '⌘ Cmd'
              : t('shortcuts.ctrl')) +
            '+S'
          }
          disabled={unavailable || propertyDraft || pickingFile}
          onClick={() => void exportFile()}
        >
          <Icon name="save" />
        </button>
        <span className="office-toolbar-divider" />
        <button
          className="office-tool-button"
          aria-label={t('editing.undo')}
          title={t('editing.undo')}
          disabled={
            unavailable ||
            propertyDraft ||
            !workspacePageId ||
            !activeDocument ||
            !project ||
            !history.status(project, activeDocument.id, workspacePageId).undo
          }
          onClick={command('undo')}
        >
          <Icon name="undo" />
        </button>
        <button
          className="office-tool-button"
          aria-label={t('editing.redo')}
          title={t('editing.redo')}
          disabled={
            unavailable ||
            propertyDraft ||
            !workspacePageId ||
            !activeDocument ||
            !project ||
            !history.status(project, activeDocument.id, workspacePageId).redo
          }
          onClick={command('redo')}
        >
          <Icon name="redo" />
        </button>
        <span className="office-toolbar-divider" />
        <WorkbenchControls
          locale={locale}
          expanded={false}
          navigator={navigatorVisible}
          properties={!!workspacePageId && commandState.propertiesVisible}
          objects={commandState.objectsVisible}
          disabled={!workspacePageId}
          onNavigator={toggleNavigator}
          onProperties={() => canvasRef.current?.toggleProperties()}
          onObjects={() => canvasRef.current?.toggleObjects()}
          onExpand={() => {
            if (canvasRef.current?.prepare()) setExpanded(true);
          }}
        />
        {ai?.active && view !== 'marketplace' && (
          <button
            className="office-tool-button"
            aria-label={t('source.chat')}
            title={t('source.chat')}
            aria-pressed={view === 'dashboard' ? chatOpen : undefined}
            onClick={() => {
              if (view === 'workspace') {
                canvasRef.current?.openPane('chat');
                return;
              }
              if (layout.chat === 'hidden')
                workspace.apply({ ...layout, chat: 'right' });
              setChatVisible(!chatOpen);
            }}
            disabled={busy || propertyDraft}
          >
            <Icon name="chat" />
          </button>
        )}
        {project && view === 'workspace' && (
          <div className="office-document-name">
            <h1 className="sr-only">{project.manifest.title}</h1>
            <ProjectNameField
              inputRef={nameRef}
              title={project.manifest.title}
              locale={locale}
              disabled={unavailable || propertyDraft}
              onRename={renameActive}
            />
          </div>
        )}
        <p
          className={`save-status ${dirty || propertyDraft ? 'pending' : ''}`}
          aria-live="polite"
        >
          {pendingSource
            ? t('source.pending')
            : propertyDraft
              ? t('office.unapplied')
              : operation
                ? t(`operation.${operation}`)
                : project
                  ? t(dirty ? 'project.unsaved' : 'project.saved')
                  : t('status.local')}
        </p>
        <span className="sr-only" aria-live="polite">
          {updateVersion && t('updates.available', { version: updateVersion })}
        </span>
        {updateVersion && (
          <button
            type="button"
            className="office-tool-button office-update-button"
            aria-haspopup="dialog"
            title={t('updates.available', { version: updateVersion })}
            onClick={() => setSettingsCategory('updates')}
          >
            <Icon name="refresh" />
            <span>{t('updates.notice')}</span>
          </button>
        )}
        <button
          className="office-tool-button"
          aria-label={t('office.settings')}
          title={t('office.settings')}
          onClick={() => setSettingsCategory('general')}
        >
          <Icon name="settings" />
        </button>
      </header>
      {serviceWorker && (
        <WebUpdateNotice
          manualCheck={manualWebCheck}
          workers={serviceWorker}
          locale={locale}
          blocked={
            dirty ||
            propertyDraft ||
            busy ||
            navigationBusy ||
            pickingFile ||
            !!queuedFollow ||
            !!queuedExport ||
            !!dropped.length ||
            !!pendingArtwork ||
            dialogOpen ||
            expanded
          }
          canReload={() =>
            !navigationLock.current &&
            !dropRunning.current &&
            !document.querySelector('dialog[open], .inline-title-field') &&
            (!nameRef.current ||
              nameRef.current.value === project?.manifest.title) &&
            !canvasRef.current?.hasPendingInput() &&
            projectRef.current === saved &&
            snapshot() === saved
          }
        />
      )}
      {native && (
        <NativeOpen
          invoke={native.invoke}
          locale={locale}
          error={error}
          paused={
            busy ||
            propertyDraft ||
            importing ||
            !!graphDialog ||
            !!confirmation ||
            templateName !== null ||
            navigationBusy ||
            settingsOpen ||
            missingTarget
          }
          onError={(code) => {
            setError(
              code === 'tooMany'
                ? 'opening.tooMany'
                : code === 'tooLarge'
                  ? 'project.error.tooLarge'
                  : code === 'invalid'
                    ? 'project.error.invalid'
                    : 'project.error.storage',
            );
          }}
          onOpen={(bytes, copy) =>
            preserveAndRun(async () => {
              await importBytes(bytes, copy, true);
            })
          }
        />
      )}
      {dropFailed && (
        <Dialog
          title={t('opening.failed')}
          onCancel={() => {
            setDropped((current) => current.slice(1));
            setDropFailed(false);
            setDropCopy(false);
          }}
        >
          <p>{dropped[0]?.name}</p>
          {error && <p role="alert">{t(error)}</p>}
          <p>{t('opening.help')}</p>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={dropCopy}
              onChange={(event) => setDropCopy(event.target.checked)}
            />
            {t('project.asCopy')}
          </label>
          <div className="dialog-actions">
            <button
              className="button"
              onClick={() => {
                setDropped((current) => current.slice(1));
                setDropFailed(false);
                setDropCopy(false);
              }}
            >
              {t('project.cancel')}
            </button>
            <button
              className="button primary"
              onClick={() => setDropFailed(false)}
            >
              {t('opening.retry')}
            </button>
          </div>
        </Dialog>
      )}
      {missingTarget && (
        <Dialog
          title={t('links.targetMissing')}
          onCancel={() => setMissingTarget(false)}
        >
          <p role="alert">{t('links.locateHelp')}</p>
          <div className="dialog-actions">
            <button className="button" onClick={() => setMissingTarget(false)}>
              {t('project.cancel')}
            </button>
            <button
              className="button primary"
              onClick={() => {
                setMissingTarget(false);
                setError(null);
                setImporting(true);
              }}
            >
              {t('links.locate')}
            </button>
          </div>
        </Dialog>
      )}
      <aside
        className="project-sidebar"
        aria-label={t('office.navigation')}
        hidden={!navigatorVisible}
      >
        <PanelDivider
          key={workspace.revision + layout.navigator}
          edge={layout.navigator === 'hidden' ? 'left' : layout.navigator}
          navigator
          locale={locale}
        />
        <div className="sidebar-label">{t('nav.studio')}</div>
        <button
          className={`nav-item ${view === 'dashboard' ? 'selected' : ''}`}
          aria-current={view === 'dashboard' ? 'page' : undefined}
          disabled={busy || propertyDraft}
          onClick={() => {
            if (canvasRef.current && !canvasRef.current.prepare()) return;
            snapshot();
            setView('dashboard');
            if (window.innerWidth < 1000 * (guiScale / 100))
              setNavigatorVisible(false);
            setFocusVersion((n) => n + 1);
          }}
        >
          <Icon name="grid" />
          {t('project.recent')}
          <span className="count">{items.length}</span>
        </button>
        <button
          className={`nav-item ${view === 'marketplace' ? 'selected' : ''}`}
          aria-current={view === 'marketplace' ? 'page' : undefined}
          disabled={busy || propertyDraft}
          onClick={showMarketplace}
        >
          <Icon name="store" />
          {t('marketplace.title')}
        </button>
        {!expanded && navigation}
        <div className="sidebar-bottom">
          <Icon name="shield" />
          <strong>{t('status.local')}</strong>
          <p>{t('dashboard.localNote')}</p>
        </div>
      </aside>
      <main
        id="workspace"
        tabIndex={-1}
        className={
          (view === 'workspace' && project) || chatOpen
            ? 'workspace-main'
            : 'dashboard-main'
        }
        aria-busy={busy}
      >
        {confirmation && (
          <Dialog
            title={t(confirmation.title ?? 'confirmation.title')}
            onCancel={() => setConfirmation(null)}
          >
            <p>{t(confirmation.message, confirmation.values)}</p>
            <div className="dialog-actions">
              <button className="button" onClick={() => setConfirmation(null)}>
                {t('project.cancel')}
              </button>
              <button
                className="button primary"
                onClick={() => {
                  const action = confirmation.action;
                  setConfirmation(null);
                  action();
                }}
              >
                {t(confirmation.confirmLabel ?? 'project.confirm')}
              </button>
            </div>
          </Dialog>
        )}
        {templateName !== null && (
          <Dialog
            title={t('templates.saveTitle')}
            onCancel={() => {
              if (!busy) setTemplateName(null);
            }}
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveTemplate(templateName);
              }}
            >
              <label className="field-label">
                {t('templates.saveName')}
                <input
                  value={templateName}
                  maxLength={1024}
                  disabled={busy}
                  autoFocus
                  aria-invalid={templateSaveError === 'editing.invalidName'}
                  aria-describedby={
                    templateSaveError ? 'template-save-error' : undefined
                  }
                  onChange={(event) => {
                    setTemplateName(event.target.value);
                    setTemplateSaveError(null);
                  }}
                />
              </label>
              {templateSaveError && (
                <p id="template-save-error" role="alert">
                  {t(templateSaveError)}
                </p>
              )}
              <div className="dialog-actions">
                <button
                  className="button"
                  type="button"
                  disabled={busy}
                  onClick={() => setTemplateName(null)}
                >
                  {t('project.cancel')}
                </button>
                <button
                  className="button primary"
                  disabled={busy}
                  type="submit"
                >
                  {t('templates.save')}
                </button>
              </div>
            </form>
          </Dialog>
        )}
        {importing && (
          <Dialog
            title={t('project.import')}
            onCancel={() => {
              if (!busy) setImporting(false);
            }}
          >
            <p>{t('import.description')}</p>
            {errorMessage}
            {native ? (
              <button
                className="button primary"
                disabled={busy}
                onClick={() => {
                  setImporting(false);
                  setOperation('opening');
                  void native
                    .invoke('project_open_choose', {
                      title: t('project.import'),
                      filter: t('export.fileType'),
                      asCopy,
                    })
                    .catch(report)
                    .finally(() => setOperation(null));
                }}
              >
                {t('import.choose')}
              </button>
            ) : (
              <label className="import-drop">
                <Icon name="import" />
                <strong>{t('import.choose')}</strong>
                <input
                  type="file"
                  accept=".koxora"
                  aria-label={t('project.import')}
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void importFile(file);
                  }}
                />
              </label>
            )}
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={asCopy}
                disabled={busy}
                onChange={(e) => setAsCopy(e.target.checked)}
              />
              {t('project.asCopy')}
            </label>
            <div className="dialog-actions">
              <button
                className="button"
                disabled={busy}
                onClick={() => setImporting(false)}
              >
                {t('project.cancel')}
              </button>
            </div>
          </Dialog>
        )}
        {savingBatch && (
          <Dialog title={t('operation.saving')} onCancel={savingBatch.stop}>
            <p role="status">
              {t('ai.savingBatch', {
                current: savingBatch.current,
                total: savingBatch.total,
              })}
            </p>
            <progress
              aria-label={t('operation.saving')}
              value={savingBatch.current - 1}
              max={savingBatch.total}
            />
            <div className="dialog-actions">
              <button
                type="button"
                className="button"
                onClick={savingBatch.stop}
              >
                {t('ai.stop')}
              </button>
            </div>
          </Dialog>
        )}
        {recoverBatch && (
          <AiRecoveryDialog
            locale={locale}
            receipts={recovery.receipts}
            repository={repository}
            restore={restoreBatch}
            close={() => setRecoverBatch(false)}
            reload={recovery.reload}
          />
        )}
        {!hideRecovery &&
          !recoverBatch &&
          !busy &&
          !ai?.conversation.waiting &&
          !visibleError &&
          recovery.receipts.some((r) => !r.completed) && (
            <div className="notification error" role="status">
              <span>{t('ai.uncertain')}</span>
              <button
                type="button"
                className="button"
                disabled={propertyDraft}
                onClick={() => setRecoverBatch(true)}
              >
                {t('ai.recovery')}
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t('feedback.dismiss')}
                onClick={() => setHideRecovery(true)}
              >
                <Icon name="close" />
              </button>
            </div>
          )}
        {!importing && errorMessage}
        <div className="announcements" aria-live="polite" aria-atomic="true">
          {operation ? t(`operation.${operation}`) : notice}
        </div>
        {notice && (
          <div className="notification success" role="status">
            <Icon name="check" />
            <span>{notice}</span>
            <button
              className="icon-button"
              aria-label={t('feedback.dismiss')}
              onClick={() => setNotice(null)}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
        {view === 'marketplace' && templateError && (
          <div className="notification error" role="alert">
            <span>{t(templateError)}</span>
            <button
              className="icon-button"
              aria-label={t('feedback.dismiss')}
              onClick={() => setTemplateError(null)}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
        {view === 'marketplace' ? (
          <MarketplaceBrowser
            locale={locale}
            templates={localTemplates}
            titleRef={titleRef}
            busy={busy || propertyDraft || localTemplatesLoading}
            flatpak={updateStatus?.mode === 'flatpak'}
            onActivate={onLocale}
            onRemoveLanguage={(tag, name) =>
              setConfirmation({
                title: 'marketplace.languages',
                message: 'marketplace.removeLanguage',
                values: { name },
                confirmLabel: 'packs.remove',
                action: () => removeLanguage(tag),
              })
            }
            onRestore={(tag) => {
              const saved = languagePacks.revision(tag);
              if (saved?.previous) {
                try {
                  confirmPackChange(
                    tag,
                    saved.previous.raw,
                    saved.current,
                    saved.previous.source,
                    true,
                  );
                } catch {
                  setTemplateError('packs.invalid');
                }
              }
            }}
            onGet={(item) => void importLibraryItem(item)}
            onImport={(file, clear, languageOnly) =>
              void importLibraryItem(file, clear, languageOnly)
            }
            dark={palette.dark}
            themes={installedThemes(palette.saved)}
            onRemoveTheme={confirmRemoveTheme}
            onActivateTheme={(theme) =>
              palette.onApply(installTheme(palette.saved, theme.original))
            }
            appearance={
              palette.saved.palette === 'marketplace'
                ? selectedTheme(palette.saved)?.original
                : undefined
            }
            onLocal={() => void loadLocalTemplates()}
            templatesLoading={localTemplatesLoading}
            templatesUnavailable={templateListFailed}
            templateActions={{
              onUseLocal: (id) => replace(() => void createLocalTemplate(id)),
              onExport: (item) =>
                setConfirmation({
                  title: 'marketplace.export',
                  message: 'marketplace.shareConfirm',
                  values: { title: item.title },
                  confirmLabel: 'marketplace.export',
                  action: () => void exportTemplate(item.id),
                }),
              onRemoveLocal: confirmRemoveTemplate,
            }}
          />
        ) : view === 'dashboard' || !project ? (
          <LayoutContext.Provider value={workspace}>
            <NavigationContext.Provider value={projectNavigation}>
              <div
                className={
                  chatOpen
                    ? 'office-canvas-layout source-open'
                    : 'library-passthrough'
                }
              >
                <div
                  className={
                    chatOpen ? 'dashboard-main' : 'library-passthrough'
                  }
                >
                  {library}
                </div>
                {chatOpen && (
                  <LibraryDock
                    locale={locale}
                    chat={setChatHost}
                    onClose={() => setChatVisible(false)}
                  />
                )}
                {ai?.active && (
                  <AiChat
                    key={ai.revision}
                    locale={locale}
                    profile={ai.active}
                    host={chatHost}
                    source={{ format: 'mmd', text: '' }}
                  />
                )}
              </div>
            </NavigationContext.Provider>
          </LayoutContext.Provider>
        ) : (
          <>
            <div className="workspace-layout">
              {activePage && activeDocument && (
                <div
                  className={`canvas-workbook ${expanded ? 'canvas-workbook-expanded' : ''}`}
                  inert={navigationBusy}
                  role={expanded ? 'dialog' : undefined}
                  aria-modal={expanded ? true : undefined}
                  aria-label={t('workspace.canvas')}
                >
                  <LayoutContext.Provider value={workspace}>
                    <NavigationContext.Provider value={projectNavigation}>
                      <DraftContext.Provider value={{ session: drafts, saved }}>
                        <Canvas
                          initialPane={
                            showChat
                              ? 'chat'
                              : liveCodeSession === loadVersion &&
                                  window.innerWidth >= (1000 * guiScale) / 100
                                ? 'editor'
                                : window.innerWidth >= (1000 * guiScale) / 100
                                  ? 'properties'
                                  : null
                          }
                          onChatVisibility={setChatVisible}
                          onShowHelp={showShortcuts}
                          expanded={expanded}
                          navigatorOpen={navigatorOpen}
                          onNavigate={() => setNavigatorOpen(true)}
                          onExpanded={setExpanded}
                          key={`${loadVersion}:${project.manifest.projectId}:${activePage.id}`}
                          ref={canvasRef}
                          project={project}
                          projectDetails={projectDetails}
                          onPropertyDraft={setPropertyDraft}
                          onSourceDraft={setPendingSource}
                          sourceVersion={sourceVersion}
                          onDiagramChange={changeDiagram}
                          onImportPage={importJsonPage}
                          onExportPage={exportJsonPage}
                          onPageCode={changePageCode}
                          onLiveCode={setLiveCodeSession}
                          sessionId={loadVersion}
                          onCommandState={setCommandState}
                          focusTarget={navigationBusy ? null : focusTarget}
                          onTargetApplied={() => setFocusTarget(null)}
                          onEditChart={(nodeId) =>
                            setChartEditor({
                              nodeId,
                              pageId: activePage.id,
                              loadVersion,
                            })
                          }
                          onFollowPage={(id) => {
                            const doc = projectRef.current?.documents.find(
                              (d) => d.pages.some((p) => p.id === id),
                            );
                            if (
                              !doc ||
                              navigationLock.current ||
                              (canvasRef.current &&
                                !canvasRef.current.prepare())
                            )
                              return false;
                            switchPage(doc.id, id);
                            setNotice(
                              t('links.navigated', {
                                page: doc.pages.find((p) => p.id === id)!.title,
                              }),
                            );
                            requestAnimationFrame(() =>
                              document
                                .querySelector<HTMLElement>(
                                  '.interactive-canvas',
                                )
                                ?.focus(),
                            );
                            return true;
                          }}
                          page={activePage}
                          styles={renderStyles}
                          onEdit={edit}
                          history={history.status(
                            project,
                            activeDocument.id,
                            activePage.id,
                          )}
                          onHistory={travel}
                          documentTitle={activeDocument.title}
                          locale={locale}
                          onCommit={commitCanvas}
                          onPending={setPendingNavigation}
                        />
                      </DraftContext.Provider>
                    </NavigationContext.Provider>
                  </LayoutContext.Provider>
                  <WorkbookTabs
                    layout={displayed}
                    documents={project.documents}
                    document={activeDocument}
                    pageId={activePage.id}
                    locale={locale}
                    locked={
                      propertyDraft ||
                      navigationBusy ||
                      (busy && operation !== 'saving')
                    }
                    onSelect={switchPage}
                    onRename={(pageId, title) =>
                      workbook({ type: 'renamePage', pageId, title })
                    }
                    onCreate={() =>
                      workbook({
                        type: 'newPage',
                        documentId: activeDocument.id,
                        title: t('tabs.newPageName', {
                          number: activeDocument.pages.length + 1,
                        }),
                      })
                    }
                  />
                  {expanded && navigatorOpen && (
                    <Dialog
                      className="office-navigator-dialog"
                      title={t('office.navigation')}
                      onCancel={() => setNavigatorOpen(false)}
                    >
                      {navigation}
                    </Dialog>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </main>
      {pageImageTarget && pageImageOpen && (
        <DiagramExportDialog
          locale={locale}
          plan={pageImageTarget.plan}
          planError={pageImageTarget.planError}
          onExport={exportPageImage}
          onClose={() => setPageImageTarget(null)}
        />
      )}
      {printTarget && printOpen && (
        <PdfExportDialog
          locale={locale}
          activePageId={printTarget.page.id}
          pageTitle={printTarget.page.title}
          documentTitle={printTarget.document.title}
          documentPages={printTarget.document.pages}
          onExport={exportPdf}
          onPreview={previewPrint}
          onPrint={printPages}
          onClose={() => setPrintTarget(null)}
        />
      )}
      {graphDialog === 'drawio' && (
        <DrawioDialog
          saveError={error}
          destination={
            project && view === 'workspace' && activeDocument
              ? { project, document: activeDocument }
              : undefined
          }
          onAppend={appendDrawio}
          onReport={(bytes) =>
            saveDiagramFile(
              {
                filename: diagramExportFilename('drawio-report', 'txt'),
                mimeType: 'text/plain;charset=utf-8',
                bytes,
              },
              'drawioreport',
              'drawio-report',
            )
          }
          locale={locale}
          busy={busy || propertyDraft}
          onClose={() => setGraphDialog(null)}
          onImport={saveNewProject}
        />
      )}
      {graphDialog === 'sql' && (
        <SqlImportDialog
          locale={locale}
          busy={busy || propertyDraft}
          onClose={() => setGraphDialog(null)}
          onImport={saveNewProject}
        />
      )}
      {graphDialog === 'import' && (
        <DiagramTextDialog
          locale={locale}
          page={null}
          busy={busy || propertyDraft}
          onClose={() => setGraphDialog(null)}
          onImport={saveNewProject}
        />
      )}
      {graphDialog &&
        typeof graphDialog !== 'string' &&
        graphDialog.loadVersion === loadVersion &&
        graphDialog.page.id === workspacePageId && (
          <DiagramTextDialog
            locale={locale}
            page={graphDialog.page}
            project={graphDialog.project}
            busy={busy}
            onClose={() => setGraphDialog(null)}
            onExport={async (format, content) => {
              const { page, project, loadVersion } = graphDialog;
              if (
                !currentExportPage(
                  project.manifest.projectId,
                  page.id,
                  loadVersion,
                )
              )
                throw new DiagramExportError('encoding');
              return saveDiagramFile(
                {
                  filename: diagramExportFilename(page.title, format),
                  bytes: new TextEncoder().encode(content),
                  mimeType:
                    format === 'json'
                      ? 'application/json'
                      : 'text/plain;charset=utf-8',
                },
                format,
                page.title,
              );
            }}
          />
        )}
      {htmlTarget && htmlOpen && (
        <HtmlExportDialog
          target={htmlTarget}
          locale={locale}
          palettes={palette.saved}
          pageCounts={{
            page: 1,
            document: htmlTarget.document.pages.length,
            project: htmlTarget.project.documents.reduce(
              (count, document) => count + document.pages.length,
              0,
            ),
          }}
          onExport={exportHtml}
          onClose={() => setHtmlTarget(null)}
        />
      )}
      {project && dataTarget && dataOpen && (
        <ProjectData
          locale={locale}
          datasets={project.datasets}
          initialMode={dataTarget.initialMode}
          onExport={exportDataCsv}
          onAdd={(dataset, expectedDatasets) =>
            updateProjectData(
              (current, now, canCommit) => {
                if (
                  expectedDatasets?.some(
                    (expected) => !current.datasets.includes(expected),
                  )
                )
                  throw new ProjectError('conflict');
                return history.addDataset(current, dataset, now, canCommit);
              },
              expectedDatasets ? 'data.transform.error.stale' : undefined,
            )
          }
          onRefresh={(target, incoming, header) =>
            updateProjectData(
              (current, now, canCommit) =>
                history.refreshDataset(
                  current,
                  target,
                  incoming,
                  header,
                  now,
                  canCommit,
                ),
              'data.error.refreshStale',
            )
          }
          onRemove={(id) =>
            updateProjectData((current, now) =>
              history.removeDataset(current, id, now),
            )
          }
          onEditCell={(change) =>
            updateProjectData((current, now, canCommit) =>
              history.editDatasetCell(current, change, now, canCommit),
            )
          }
          onClose={() => setDataTarget(null)}
        />
      )}
      {project && insertingChart && (
        <ChartInsertDialog
          locale={locale}
          datasets={project.datasets}
          onConfirm={createChart}
          onClose={() => setChartInsertTarget(null)}
          onOpenProjectData={() => openProjectData()}
        />
      )}
      {project && editingChart && editingChartNode && (
        <ChartSettingsDialog
          locale={locale}
          datasets={project.datasets}
          initial={editingChart}
          onConfirm={(settings) =>
            edit({ type: 'updateChart', id: editingChartNode.id, settings })
          }
          onClose={() => setChartEditor(null)}
        />
      )}
      {settingsCategory && (
        <OfficeSettings
          workspace={workspace}
          onBusy={setSettingsBusy}
          initialCategory={settingsCategory}
          localePreference={localePreference}
          locale={locale}
          theme={theme}
          palette={palette}
          guiScale={guiScale}
          accessibility={accessibility}
          onAccessibility={onAccessibility}
          onGuiScale={onGuiScale}
          onLocale={onLocale}
          onTheme={onTheme}
          blocked={propertyDraft}
          busy={settingsBusy || updateInstalling}
          onClose={() => setSettingsCategory(null)}
          updates={
            updates.status ? (
              <DesktopUpdateSettings
                locale={locale}
                status={updates.status}
                state={updates.state}
                checkForUpdatesOnStartup={checkForUpdatesOnStartup}
                onCheckForUpdatesOnStartup={onCheckForUpdatesOnStartup}
                installBlocked={busy || propertyDraft}
                onCheck={() => void updates.check()}
                onInstall={() => void updates.install(preserveAndRun)}
              />
            ) : undefined
          }
          storage={
            native ? (
              <StorageSettings
                embedded
                locale={locale}
                run={preserveAndRun}
                onChanged={storageChanged}
                onBusyChange={setSettingsBusy}
              />
            ) : undefined
          }
          appImageInvoke={native?.invoke}
        />
      )}
    </div>
  );
}
