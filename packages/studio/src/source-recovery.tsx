import { DraftContext, type DraftSession } from './draft-session';
import { DraftPreview, RawDraftReview } from './draft-preview';
import { useContext, useEffect, useRef, useState } from 'react';
import { type MessageKey, translate } from '@koxora/i18n';
import {
  IndexedDbStore,
  type DraftCursor,
  type DraftRecord,
} from '@koxora/persistence';
import { canonical, sha256, ProjectError, type Page } from '@koxora/project';
import {
  samePageContent,
  diagramTextLimit,
  pageCodeBytes,
  type DiagramInput,
} from '@koxora/editor-core';

export interface DraftText {
  format: 'json' | DiagramInput;
  text: string;
  remember: boolean;
  aliases?: [string, string][];
}
interface SavedDraft extends DraftText {
  base: string;
  time: number;
}
const store = new IndexedDbStore();

function valid(draft: DraftText) {
  const limit = draft.format === 'json' ? pageCodeBytes : diagramTextLimit;
  return (
    ['json', 'mmd', 'md', 'dot'].includes(draft.format) &&
    typeof draft.remember === 'boolean' &&
    typeof draft.text === 'string' &&
    draft.text.length <= limit &&
    new TextEncoder().encode(draft.text).length <= limit
  );
}

// A pan or zoom does not change the page code. Include opaque page content
// to avoid applying edits across an incompatible revision.
function fingerprint(page: Page) {
  return sha256(
    new TextEncoder().encode(canonical({ ...page, viewport: null })),
  );
}

// Keep the buttons mounted across a viewport commit, including between
// pointer down and up. Any other change must pass the full digest check.
function sameDraftBase(before: Page, after: Page) {
  if (before === after) return true;
  const keys = Object.keys(before);
  return (
    keys.length === Object.keys(after).length &&
    keys.every(
      (key) =>
        key === 'viewport' ||
        (Object.hasOwn(after, key) && before[key] === after[key]),
    )
  );
}

function validAliases(page: Page, aliases: [string, string][]) {
  const ids = new Set(
    [...page.nodes, ...page.connections].map((item) => item.id),
  );
  const names = new Set<string>();
  return (
    Array.isArray(aliases) &&
    aliases.length <= ids.size &&
    aliases.every((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2) return false;
      const [id, name] = pair;
      if (
        !ids.delete(id) ||
        typeof name !== 'string' ||
        !/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(name) ||
        names.has(name)
      )
        return false;
      names.add(name);
      return true;
    })
  );
}

function decode(record: DraftRecord): SavedDraft {
  if (record.value.length > 6 * pageCodeBytes + 1024) throw new Error();
  const draft: SavedDraft = JSON.parse(record.value);
  if (
    !valid(draft) ||
    typeof draft.base !== 'string' ||
    !/^[0-9a-f]{64}$/.test(draft.base) ||
    !Number.isSafeInteger(draft.time) ||
    !Number.isFinite(new Date(draft.time).getTime())
  )
    throw new Error();
  return draft;
}

// Serialize writes, retaining at most the in-flight and latest input. An
// older asynchronous digest or transaction must never revive a reset draft.
class DraftWriter {
  private record: DraftRecord | null = null;
  running = false;
  private pending: { draft: DraftText; page: Page } | null | undefined;
  private clear?: () => void;
  private base?: { page: Page; digest: Promise<string> };

  constructor(
    private session: DraftSession,
    private project: string,
    private pageId: string,
    private report: (error: boolean) => void,
  ) {}

  get awaitingSave() {
    return !!this.clear && this.session.pending.has(this.clear);
  }

  resume(record: DraftRecord) {
    this.record = record;
  }

  accept(onSaved: () => void) {
    if (this.clear) this.session.pending.delete(this.clear);
    this.clear = () => {
      onSaved();
      this.change(null);
    };
    this.session.pending.add(this.clear);
  }

  change(value: { draft: DraftText; page: Page } | null) {
    if (this.clear) this.session.pending.delete(this.clear);
    this.clear = undefined;
    this.pending = value;
    if (!this.running) void this.flush();
  }

  private async flush() {
    this.running = true;
    while (this.pending !== undefined) {
      const next = this.pending;
      this.pending = undefined;
      try {
        if (!next && !this.record) continue;
        let value: string | null = null;
        if (next) {
          if (!valid(next.draft)) throw new Error();
          if (this.base?.page !== next.page)
            this.base = { page: next.page, digest: fingerprint(next.page) };
          const base = await this.base.digest;
          if (this.pending !== undefined) continue;
          value = JSON.stringify({ ...next.draft, base, time: Date.now() });
        }
        try {
          this.record = await store.changeDraft(
            this.project,
            this.pageId,
            this.record,
            value,
            this.session.started,
          );
        } catch (error) {
          if (
            !(error instanceof ProjectError) ||
            error.code !== 'conflict' ||
            !this.record
          )
            throw error;
          // Another window has advanced the draft we resumed. Keep that
          // revision and continue our own edits in an independent slot.
          this.record =
            value === null
              ? null
              : await store.changeDraft(
                  this.project,
                  this.pageId,
                  null,
                  value,
                  this.session.started,
                );
        }
        if (!this.record) this.base = undefined;
        this.report(false);
      } catch {
        this.report(true);
      }
    }
    this.running = false;
  }
}

interface Offer {
  kind: 'preview';
  record: DraftRecord;
  draft: SavedDraft;
  position: number;
  count: number;
  skipped: boolean;
  matches: boolean;
  page: Page;
  focusOnMount: boolean;
}

export function useSourceRecovery(
  project: string | undefined,
  page: Page | null,
  locale: string,
  locked: boolean,
  dirty: boolean,
  restore: (draft: DraftText) => void,
) {
  const context = useContext(DraftContext);
  const session = context?.session;
  const [offer, setOffer] = useState<
    | Offer
    | { kind: 'paused' }
    | { kind: 'unreadable'; rawId?: string }
    | { kind: 'raw'; record: DraftRecord; focusOnMount: boolean }
    | null
  >(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [revision, setRevision] = useState(0);
  const [discarding, setDiscarding] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const cursor = useRef<DraftCursor | undefined>(undefined);
  const retry = useRef<HTMLButtonElement>(null);
  const review = useRef<HTMLButtonElement>(null);
  const afterDiscard = useRef<HTMLTextAreaElement | null>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const focusRetry = useRef(false);
  const stopped = offer?.kind === 'paused' || offer?.kind === 'unreadable';
  const waiting = offer?.kind === 'raw' || (stopped && !browsing);
  const [writer] = useState(() =>
    project && page && session
      ? new DraftWriter(session, project, page.id, (failed) => {
          setError(failed ? 'source.recoveryFailed' : null);
          if (!failed) setRevision((n) => n + 1);
        })
      : null,
  );
  const active = useRef(false);
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);

  useEffect(() => {
    if (stopped && focusRetry.current) retry.current?.focus();
    focusRetry.current = false;
  }, [offer, stopped]);

  useEffect(() => {
    // Panning and other page updates must not advance a paused search.
    if (!project || !page || dirty || writer?.running || waiting) return;
    let cancelled = false;
    const projectId = project;
    const current = page;
    const from = cursor.current;
    const obsolete = () =>
      cancelled || active.current || cursor.current !== from;
    async function read() {
      const result = await store.readDraft(
        projectId,
        current.id,
        decode,
        from,
        pageCodeBytes,
      );
      if (obsolete()) return;
      const editor = afterDiscard.current;
      const refocus = () =>
        (!!editor?.isConnected && document.activeElement === document.body) ||
        (!!review.current && document.activeElement === review.current);
      if (!result) {
        if (refocus() || document.activeElement === retry.current)
          (editor ?? editorField())?.focus();
        afterDiscard.current = null;
        cursor.current = undefined;
        return setOffer(null);
      }
      if (result.kind !== 'preview') {
        cursor.current = result.kind === 'paused' ? result.cursor : undefined;
        afterDiscard.current = null;
        if (result.kind === 'raw')
          return setOffer({ ...result, focusOnMount: refocus() });
        focusRetry.current =
          refocus() || !!navigation.current?.contains(document.activeElement);
        setOffer(result);
        return;
      }
      const { record, draft, skipped, position, count } = result;
      const matches =
        draft.base === (await fingerprint(current)) &&
        (draft.aliases === undefined || validAliases(current, draft.aliases));
      if (obsolete()) return;
      // A viewport change must not jump back to the newest copy.
      cursor.current = result.cursor;
      afterDiscard.current = null;
      setOffer({
        kind: 'preview',
        record,
        draft,
        position,
        count,
        skipped,
        matches,
        page: current,
        focusOnMount:
          refocus() ||
          (!!retry.current && document.activeElement === retry.current),
      });
    }
    void read()
      .catch(() => {
        if (obsolete()) return;
        afterDiscard.current = null;
        if (from?.direction === 'review') cursor.current = undefined;
        else if (from && !retry.current)
          cursor.current = { ...from, direction: 'current' };
        setError('source.recoveryFailed');
      })
      .finally(() => {
        if (!cancelled) setBrowsing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [project, page, dirty, revision, writer, waiting]);

  function change(
    draft: DraftText | null,
    base: Page,
    accepted: boolean | 'unchanged' = false,
  ) {
    if (!writer) return;
    if (!active.current && (!draft || accepted)) return;
    if (accepted === 'unchanged') {
      // Repeated IME input or whitespace can follow a correction before
      // autosave. Only a page that is already durable can clear the draft.
      if (writer.awaitingSave) return;
      const saved = context?.saved?.documents
        .flatMap((d) => d.pages)
        .find((p) => p.id === base.id);
      if (saved && samePageContent(saved, base)) {
        accepted = false;
        draft = null;
      } else accepted = true;
    }
    active.current = accepted || !!draft;
    afterDiscard.current = null;
    cursor.current = undefined;
    if (accepted) {
      if (draft) writer.change({ draft, page: base });
      writer.accept(() => {
        active.current = false;
      });
    } else writer.change(draft ? { draft, page: base } : null);
    setOffer(null);
  }

  function editorField() {
    return (
      document.activeElement
        ?.closest('.source-recovery')
        ?.closest('.source-editor-main')
        ?.querySelector<HTMLTextAreaElement>('.source-lines textarea') ?? null
    );
  }

  async function discard(record: DraftRecord) {
    if (!project || !page || !session) return;
    afterDiscard.current = editorField();
    setDiscarding(true);
    try {
      await store.changeDraft(project, page.id, record, null, session.started);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof ProjectError && cause.code === 'conflict'
          ? 'source.draftChanged'
          : 'source.recoveryFailed',
      );
    } finally {
      cursor.current = undefined;
      setOffer(null);
      setDiscarding(false);
      setRevision((n) => n + 1);
    }
  }

  const item =
    !dirty &&
    offer?.kind === 'preview' &&
    page &&
    sameDraftBase(offer.page, page)
      ? offer
      : null;
  const busy = locked || discarding || browsing;
  function browseButton(current: Offer, direction: 'newer' | 'older') {
    const newer = direction === 'newer';
    const label = t(newer ? 'source.newerDraft' : 'source.olderDraft');
    const disabled = busy || current.position === (newer ? 1 : current.count);
    return (
      <button
        type="button"
        className="button"
        title={label}
        aria-label={label}
        aria-disabled={disabled}
        onClick={() => {
          if (disabled) return;
          cursor.current = {
            ...cursor.current,
            id: current.record.id,
            direction,
          };
          setBrowsing(true);
          setRevision((n) => n + 1);
        }}
      >
        <span aria-hidden="true">{newer ? '‹' : '›'}</span>
      </button>
    );
  }
  const panel = (
    <>
      {error && (
        <p className="source-feedback" role="alert">
          {t(error)}
        </p>
      )}
      {!dirty && (stopped || offer?.kind === 'raw') && (
        <div
          className="page-import source-recovery"
          role="group"
          aria-label={t('source.pending')}
          aria-busy={browsing}
        >
          {offer.kind === 'raw' ? (
            <RawDraftReview
              text={offer.record.value}
              focusOnMount={offer.focusOnMount}
              locale={locale}
              busy={busy}
              close={() => {
                focusRetry.current = true;
                setOffer({ kind: 'unreadable', rawId: offer.record.id });
              }}
              discard={() => void discard(offer.record)}
            />
          ) : (
            <>
              <p className="source-safe" role="status">
                {t(
                  offer.kind === 'paused'
                    ? 'source.searchPaused'
                    : 'source.noReadableDrafts',
                )}
              </p>
              <button
                type="button"
                className="button"
                ref={retry}
                aria-disabled={busy}
                onClick={() => {
                  if (busy) return;
                  setError(null);
                  setBrowsing(true);
                }}
              >
                {t(
                  offer.kind === 'paused'
                    ? 'source.searchDrafts'
                    : 'source.retryDrafts',
                )}
              </button>
              {offer.kind === 'unreadable' && offer.rawId !== undefined && (
                <button
                  ref={review}
                  type="button"
                  className="button"
                  aria-disabled={busy}
                  onClick={() => {
                    if (busy || offer.rawId === undefined) return;
                    cursor.current = { id: offer.rawId, direction: 'review' };
                    setError(null);
                    setBrowsing(true);
                  }}
                >
                  {t('source.reviewUnreadable')}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {item && (
        <div
          className="page-import source-recovery"
          role="group"
          aria-label={t('source.pending')}
          aria-busy={browsing}
        >
          {item.skipped && (
            <p className="source-safe" role="status">
              {t('source.skippedDrafts')}
            </p>
          )}
          {item.count > 1 && (
            <div className="source-draft-navigation" ref={navigation}>
              {browseButton(item, 'newer')}
              <span aria-live="polite" aria-atomic="true">
                {t('source.draftPosition', {
                  position: item.position.toLocaleString(locale),
                  count: item.count.toLocaleString(locale),
                })}
              </span>
              {browseButton(item, 'older')}
            </div>
          )}
          <strong>
            {t('source.recoveryFound', {
              format: t(
                item.draft.format === 'json'
                  ? 'source.koxora'
                  : item.draft.format === 'mmd'
                    ? 'source.mermaid'
                    : item.draft.format === 'md'
                      ? 'source.markdown'
                      : 'source.dot',
              ),
              time: new Date(item.draft.time).toLocaleString(locale),
            })}
          </strong>
          {!item.matches && (
            <p className="source-safe">{t('source.codeConflict')}</p>
          )}
          {/* A press on one preview must never act on its replacement. */}
          <DraftPreview
            key={item.record.id}
            text={item.draft.text}
            locale={locale}
            busy={busy}
            focusOnMount={item.focusOnMount}
            resume={
              item.matches
                ? () => {
                    writer?.resume(item.record);
                    if (error === 'source.draftChanged') setError(null);
                    cursor.current = undefined;
                    active.current = true;
                    setOffer(null);
                    restore(item.draft);
                  }
                : undefined
            }
          >
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void discard(item.record)}
            >
              {t('source.discard')}
            </button>
          </DraftPreview>
        </div>
      )}
    </>
  );
  return { change, panel };
}
