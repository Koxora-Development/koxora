import { useAi } from './ai-context';
import { AiChat } from './ai-chat';
import type { ZoomHandler } from './zoom-controls';
import {
  type Ref,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import {
  buildScene,
  compileDiagram,
  diagramSource,
  ganttSource,
  ScheduleError,
  canUpdateDiagram,
  diagramTextLimit,
  parseDiagramText,
  diagramView,
  samePageContent,
  type PageCode,
  exportDiagramText,
  DiagramTextError,
  type DiagramInput,
  type PageCodeCommit,
  type DiagramChange,
  type DiagramSource,
  type Scene,
} from '@koxora/editor-core';
import type { Page, Project } from '@koxora/project';
import { ScheduleDialog } from './schedule-dialog';
import { DiagramSourceField } from './diagram-source-field';
import { DiagramLivePreview } from './diagram-live-preview';
import { useSourceRecovery, type DraftText } from './source-recovery';
import { PageCodeEditor } from './page-code-editor';
import './diagram-editor.css';

const formats: DiagramInput[] = ['mmd', 'dot', 'md'];
const examples: Record<DiagramInput, string> = {
  dot: 'digraph Studio {\n  A [label="Design"];\n  B [label="Release"];\n  A -> B;\n}',
  mmd: 'classDiagram\n  class Account {\n    -String name\n    +open()\n  }\n  Account <|-- SavingsAccount',
  md: '# Studio\n## UML\n### Class\n## Markdown',
};

type Props = { locale: string; busy: boolean } & (
  | {
      page: null;
      onEditStatus: (state: 'busy' | 'edited' | 'clean') => void;
      onImport: (project: Project) => Promise<boolean>;
      onClose: () => void;
    }
  | {
      page: Page;
      version: number;
      nativeCode: boolean;
      onNativeCode: (value: boolean) => void;
      showPageCode: boolean;
      selected: string | null;
      revealRequest?: number;
      onPageCode: PageCodeCommit;
      onImportPage: (base: PageCode, text: string) => void;
      onExportPage: (base: PageCode) => Promise<boolean>;
      project: Project;
      editor: HTMLElement | null;
      chat: HTMLElement | null;
      preview: HTMLElement | null;
      previewZoom: Ref<ZoomHandler>;
      onChangePane: () => void;
      onDirty: (value: boolean) => void;
      onApply: (change: DiagramChange, fit?: boolean) => boolean;
    }
);
type Draft = DiagramSource & {
  name: string;
  remember: boolean;
  review?: boolean;
  base?: Page;
};
interface Result {
  input: Draft;
  project?: Project;
  error?: DiagramTextError;
}

function guessFormat(text: string, filename = ''): DiagramInput {
  if (/\.(dot|gv)$/i.test(filename) || text.trimStart().startsWith('digraph'))
    return 'dot';
  if (/\.(md|markdown)$/i.test(filename) || text.trimStart().startsWith('#'))
    return 'md';
  return 'mmd';
}

export function DiagramEditor(props: Props) {
  const { page, locale } = props;
  const ai = useAi();
  const project = page ? props.project : null;
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const saved = page && diagramSource(page);
  const native = !!page && props.nativeCode;
  const [format, setFormat] = useState<DiagramInput>(saved?.format ?? 'mmd');
  const view = useMemo(
    () =>
      !native && page && project ? diagramView(project, page, format) : null,
    [native, page, project, format],
  );
  const baseline: Draft = useMemo(
    () => ({
      format,
      text: view?.text ?? '',
      name: '',
      remember: true,
    }),
    [format, view?.text],
  );
  const [input, setDraft] = useState<Draft | null>(null);
  const draft = input ?? baseline;
  // Consent is bound to this exact source value. Never attach the native
  // conflict snapshot, even when the user explicitly shares the diagram.
  const chatSource = useMemo(
    () => ({ format: draft.format, text: native ? '' : draft.text }),
    [draft, native],
  );
  const [separate, setSeparate] = useState(false);
  const [composing, setComposing] = useState(false);
  const group = useRef<string | null>(null);
  const [previous, setPrevious] = useState<Draft | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const changed =
    baseline.text !== draft.text ||
    baseline.format !== draft.format ||
    Boolean(saved && !draft.remember);
  const conflict = Boolean(
    page && draft.base && !samePageContent(page, draft.base),
  );
  // Files, examples and AI suggestions always require an explicit review.
  const [schedule, setSchedule] = useState<{ base: Page; source: string }>();
  const scheduleSource = useMemo(() => {
    if (!page || !project || native || format !== 'mmd') return null;
    const text = ganttSource(page);
    return text && canUpdateDiagram(project, page) ? text : null;
  }, [project, page, native, format]);
  const scheduling =
    draft.format === 'mmd' &&
    (scheduleSource ||
      draft.text
        .split(/\r\n?|\n/)
        .find((line) => line.trim() && !/^\s*%%(?:\s|$)/.test(line))
        ?.trim() === 'gantt');
  const live =
    !scheduling &&
    !!view?.live &&
    !draft.review &&
    draft.remember &&
    draft.format === format;
  const automatic = live && !separate && !conflict;
  const editable =
    !!view?.live &&
    !separate &&
    !conflict &&
    !!page &&
    !page.nodes.length &&
    !page.connections.length;
  const [nativePending, setNativePending] = useState(false);
  const dirty = native ? nativePending : changed || working || composing;
  useEffect(() => {
    if (page || !dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, page]);
  const onDirty = page && props.onDirty;
  useLayoutEffect(() => {
    onDirty?.(dirty);
  }, [onDirty, dirty]);
  const locked = working || props.busy;
  const [resume, setResume] = useState<{ id: number; draft?: DraftText }>({
    id: 0,
  });
  const recovery = useSourceRecovery(
    project?.manifest.projectId,
    page,
    locale,
    locked,
    dirty,
    (item) => {
      if (!page) return;
      if (item.format === 'json') {
        props.onNativeCode(true);
        setResume((last) => ({ id: last.id + 1, draft: item }));
        setNativePending(true);
      } else {
        props.onNativeCode(false);
        setFormat(item.format);
        // Recovery is a review, even if the interrupted input parses already.
        setDraft({
          format: item.format,
          text: item.text,
          remember: item.remember,
          name: '',
          base: page,
          review: true,
        });
        setSeparate(true);
        focus();
      }
    },
  );
  const writing = !!draft.text.trim();
  const reviewed = writing && result?.input === draft ? result : null;
  const valid = reviewed?.project;
  const error = reviewed?.error;
  const line = error?.code === 'syntax' ? error.line : undefined;
  const status = notice
    ? t(notice)
    : error instanceof ScheduleError
      ? t(('schedule.' + error.problem) as MessageKey, {
          line: String(error.line),
        })
      : error
        ? line
          ? t('import.graph.syntax', {
              line: new Intl.NumberFormat(locale).format(line),
            })
          : t(
              error.code === 'size'
                ? 'export.graph.size'
                : 'import.graph.fileError',
            )
        : '';
  const failedFile =
    notice === 'export.graph.size' || notice === 'import.graph.fileError';
  const canSubmit =
    !locked && !failedFile && !composing && !!valid && (!page || changed);
  const [typed, setTyped] = useState(false);
  const version = page ? props.version : 0;
  const [lastVersion, setLastVersion] = useState(version);
  if (version !== lastVersion) {
    setLastVersion(version);
    if (saved) setFormat(saved.format);
    setDraft(null);
    setSeparate(false);
    setScene(null);
    setResult(null);
    setPrevious(null);
    setNotice(null);
    setTyped(false);
  }
  const onEditStatus = !page ? props.onEditStatus : null;
  useLayoutEffect(() => {
    onEditStatus?.(working ? 'busy' : typed && changed ? 'edited' : 'clean');
  }, [working, typed, changed, onEditStatus]);
  const sync = useEffectEvent((next: Draft, count: number) => {
    if (
      !page ||
      !automatic ||
      !next.base ||
      draft !== next ||
      locked ||
      composing ||
      failedFile
    )
      return;
    if (
      !props.onApply(
        {
          pageId: page.id,
          source: { text: next.text, format: next.format },
          remember: true,
          destination: 'current',
          title: page.title,
          live: {
            base: next.base,
            group: (group.current ??= crypto.randomUUID()),
          },
        },
        count > page.nodes.length,
      )
    )
      setSeparate(true);
    else recovery.change(null, page, true);
  });
  const ready = !!(
    writing &&
    !native &&
    !composing &&
    !locked &&
    !failedFile &&
    (!page || changed)
  );
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      try {
        if (automatic) {
          // The transaction performs full layout and validation. Parse just
          // enough here to report a line error without a second full layout.
          sync(draft, parseDiagramText(draft.text, draft.format).topics.length);
          return;
        }
        const generated = compileDiagram(
          draft,
          draft.remember,
          draft.name || translate(locale, 'project.untitled'),
          () => crypto.randomUUID(),
          new Date().toISOString(),
        );
        const next = buildScene(generated.documents[0].pages[0]);
        setScene(next);
        setResult({ input: draft, project: generated });
      } catch (e) {
        setResult({
          input: draft,
          error:
            e instanceof DiagramTextError
              ? e
              : new DiagramTextError('unsupported'),
        });
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [draft, ready, locale, automatic]);
  function update(next: Draft, replace = false) {
    if (
      next.text.length > diagramTextLimit ||
      new TextEncoder().encode(next.text).length > diagramTextLimit
    ) {
      setNotice('export.graph.size');
      return false;
    }
    if (page) {
      const changed =
        next.text !== baseline.text ||
        next.format !== baseline.format ||
        !next.remember;
      recovery.change(
        changed
          ? { text: next.text, format: next.format, remember: next.remember }
          : null,
        next.base ?? page,
      );
    }
    if (replace && draft.text) setPrevious(draft);
    setNotice(null);
    if (!next.text.trim()) setScene(null);
    setSeparate(false);
    setDraft(
      page
        ? next.text === baseline.text &&
          next.format === baseline.format &&
          next.remember
          ? null
          : { ...next, base: next.base ?? page, review: replace || next.review }
        : next,
    );
    return true;
  }
  function focus() {
    requestAnimationFrame(() => field.current?.focus());
  }
  async function load(file: File) {
    if (pending.current || locked) return;
    pending.current = true;
    setWorking(true);
    try {
      if (file.size > diagramTextLimit) throw new DiagramTextError('size');
      const text = new TextDecoder('utf-8', { fatal: true })
        .decode(await file.arrayBuffer())
        .replace(/\r\n?/g, '\n');
      if (!text.trim()) throw new Error();
      update(
        {
          ...draft,
          text,
          format: guessFormat(text, file.name),
          name: file.name
            .replace(/\.[^.]*$/, '')
            .replace(/[\p{Cc}\p{Cf}]/gu, '')
            .trim()
            .slice(0, 90),
        },
        true,
      );
      focus();
    } catch (e) {
      setNotice(
        e instanceof DiagramTextError
          ? 'export.graph.size'
          : 'import.graph.fileError',
      );
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }
  function restore() {
    if (page) recovery.change(null, page);
    setPrevious(null);
    setDraft(null);
    setNotice(null);
    setScene(null);
    setSeparate(false);
    focus();
  }
  function derive() {
    if (!page) return;
    try {
      const text = exportDiagramText(page, draft.format);
      update({ ...draft, text }, true);
      focus();
    } catch (e) {
      setNotice(
        e instanceof DiagramTextError && e.code === 'size'
          ? 'export.graph.size'
          : 'export.graph.unsupported',
      );
    }
  }
  async function submit() {
    if (pending.current || !canSubmit || !valid) return;
    if (page) {
      const count = props.project.documents.find((d) =>
        d.pages.some((p) => p.id === page.id),
      )!.pages.length;
      if (
        !props.onApply({
          pageId: page.id,
          source: { format: draft.format, text: draft.text },
          remember: draft.remember,
          destination: editable ? 'current' : 'new',
          title:
            draft.name ||
            t('tabs.newPageName', {
              number: new Intl.NumberFormat(locale).format(count + 1),
            }),
        })
      ) {
        setNotice('source.applyError');
      } else recovery.change(null, page, true);
      return;
    }
    pending.current = true;
    setWorking(true);
    try {
      if (await props.onImport(valid)) props.onClose();
      else setNotice('import.graph.preserve');
    } catch {
      setNotice('import.graph.preserve');
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }
  const preview = (
    <DiagramLivePreview
      zoomRef={page ? props.previewZoom : null}
      locale={locale}
      scene={scene}
      stale={!!scene && (!valid || failedFile)}
    />
  );
  const formatPicker = (
    <select
      aria-label={t('diagramExport.format')}
      disabled={locked || nativePending}
      value={native ? 'koxora' : draft.format}
      onChange={(event) => {
        const format = event.target.value;
        if (format === 'koxora') {
          if (page && !changed) props.onNativeCode(true);
          return;
        }
        if (page) {
          props.onNativeCode(false);
          if (!changed) {
            setFormat(format as DiagramInput);
            setDraft(null);
            setNotice(null);
            setPrevious(null);
            setSeparate(false);
            setScene(null);
            return;
          }
        }
        update({ ...draft, format: format as DiagramInput });
      }}
    >
      {page && (
        <option value="koxora" disabled={changed}>
          {t('source.koxora')}
        </option>
      )}
      {formats.map((key) => (
        <option key={key} value={key}>
          {t(
            key === 'mmd'
              ? 'source.mermaid'
              : key === 'dot'
                ? 'source.dot'
                : 'source.markdown',
          )}
        </option>
      ))}
    </select>
  );
  const body = (
    <section className="source-editor" aria-label={t('source.editor')}>
      <div className="source-editor-main">
        <div className="source-toolbar">
          {formatPicker}
          {scheduleSource && page && (
            <button
              type="button"
              className="button"
              disabled={dirty || locked}
              onClick={() =>
                setSchedule({ base: page, source: scheduleSource })
              }
            >
              {t('schedule.menu')}
            </button>
          )}
          <button
            type="button"
            className="button"
            title={t('data.chooseFile')}
            aria-label={t('data.chooseFile')}
            disabled={locked}
            onClick={() => picker.current?.click()}
          >
            <Icon name="import" />
            <span>{t('data.chooseFile')}</span>
          </button>
          <input
            hidden
            ref={picker}
            type="file"
            aria-label={t('import.graph.file')}
            accept=".mmd,.mermaid,.md,.markdown,.dot,.gv"
            disabled={locked}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void load(file);
            }}
          />
        </div>
        {page && recovery.panel}
        <div className="source-bar">
          <bdi>
            {draft.name || (automatic ? page?.title : t('import.graph.source'))}
          </bdi>
          {automatic && !dirty && draft.text && !failedFile && (
            <span className="page-code-synced">
              <Icon name="check" />
              {t('source.synced')}
            </span>
          )}
          {failedFile && draft.text && (
            <button
              type="button"
              className="source-link"
              onClick={() => setNotice(null)}
            >
              {t('source.restore')}
            </button>
          )}
          {previous && !failedFile && (
            <button
              className="source-link"
              type="button"
              disabled={locked}
              onClick={() => {
                update(previous);
                setPrevious(null);
                focus();
              }}
            >
              <Icon name="undo" />
              {t('source.restore')}
            </button>
          )}
          {!draft.text && (
            <>
              {page && page.nodes.length > 0 && (
                <button
                  type="button"
                  disabled={locked}
                  className="source-link"
                  onClick={derive}
                >
                  {t('source.fromPage')}
                </button>
              )}
              <button
                className="source-link"
                type="button"
                disabled={locked}
                onClick={() => {
                  update({ ...draft, text: examples[draft.format] }, true);
                  focus();
                }}
              >
                {t('source.example')}
              </button>
            </>
          )}
        </div>
        {page && schedule && (
          <ScheduleDialog
            locale={locale}
            source={schedule.source}
            base={schedule.base}
            busy={locked}
            onApply={props.onApply}
            onClose={() => setSchedule(undefined)}
          />
        )}
        <DiagramSourceField
          field={field}
          text={draft.text}
          locale={locale}
          locked={locked}
          invalidLine={line}
          onBlur={() => {
            group.current = null;
          }}
          onComposing={(active, value) => {
            setComposing(active);
            if (!active) update({ ...draft, text: value });
          }}
          onChange={(text) => {
            setTyped(true);
            update({ ...draft, text });
          }}
        />
        {status && (
          <div role="alert" className="source-feedback">
            {line && !notice ? (
              <button
                type="button"
                onClick={() => {
                  const lines = draft.text.split('\n');
                  const offset = lines
                    .slice(0, line - 1)
                    .reduce((size, s) => size + s.length + 1, 0);
                  const area = field.current!;
                  area.focus();
                  area.setSelectionRange(
                    offset,
                    offset + (lines[line - 1]?.length ?? 0),
                  );
                  area.scrollTop =
                    (line - 3) * parseFloat(getComputedStyle(area).lineHeight);
                  area.scrollLeft = 0;
                }}
              >
                {status}
              </button>
            ) : (
              status
            )}
          </div>
        )}
        {page && (automatic || !editable) && (
          <p className="source-safe">
            {t(
              conflict
                ? 'source.codeConflict'
                : scheduleSource
                  ? 'schedule.guide'
                  : automatic
                    ? 'source.liveHelp'
                    : draft.review
                      ? 'source.separate'
                      : 'source.keepPage',
            )}
          </p>
        )}
        {scheduling && !draft.remember && (
          <p role="status" className="source-safe">
            {t('schedule.drawing')}
          </p>
        )}
        {(!page || !automatic) && (
          <label className="source-remember">
            <input
              type="checkbox"
              checked={draft.remember}
              disabled={locked}
              onChange={(event) =>
                update({ ...draft, remember: event.target.checked })
              }
            />
            {t('source.remember')}
          </label>
        )}
      </div>
      {(!automatic || dirty || notice) && (
        <div className="source-actions">
          <button
            type="button"
            className="button"
            disabled={working || Boolean(page && !dirty && !notice)}
            onClick={() => (page ? restore() : props.onClose())}
          >
            {t(page ? 'source.discard' : 'project.cancel')}
          </button>
          {!automatic && (
            <button
              type="button"
              className="button primary"
              disabled={!canSubmit}
              onClick={() => void submit()}
            >
              {t(
                !page
                  ? 'project.create'
                  : editable
                    ? 'diagram.apply'
                    : 'tabs.newPage',
              )}
            </button>
          )}
        </div>
      )}
    </section>
  );
  if (!page)
    return (
      <>
        {preview}
        {body}
      </>
    );
  return (
    <>
      {!native &&
        props.preview &&
        writing &&
        changed &&
        !automatic &&
        createPortal(preview, props.preview)}
      {props.editor &&
        createPortal(
          native
            ? (props.showPageCode || nativePending) && (
                <PageCodeEditor
                  key={resume.id}
                  recovery={recovery.panel}
                  onDraft={recovery.change}
                  initialDraft={resume.draft}
                  locale={locale}
                  page={page}
                  project={props.project}
                  onImportPage={props.onImportPage}
                  onExportPage={props.onExportPage}
                  selected={props.selected}
                  revealRequest={props.revealRequest}
                  locked={locked}
                  format={formatPicker}
                  onCommit={props.onPageCode}
                  onPending={(pending) => {
                    if (!pending && resume.draft !== undefined)
                      setResume({ id: resume.id });
                    setNativePending(pending);
                  }}
                />
              )
            : body,
          props.editor,
        )}
      {ai?.active && (
        <AiChat
          key={ai.revision}
          locale={locale}
          profile={ai.active}
          source={chatSource}
          host={props.chat}
          reviewBlocked={nativePending || locked}
          onReview={(text) => {
            if (
              nativePending ||
              !update({ ...draft, text, format: guessFormat(text) }, true)
            )
              return;
            props.onNativeCode(false);
            props.onChangePane();
            focus();
          }}
        />
      )}
    </>
  );
}
