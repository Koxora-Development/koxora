import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Project } from '@koxora/project';
import {
  DrawioError,
  drawioBytes,
  importDrawio,
  buildScene,
  type DrawioDeviceMode,
  type DrawioImport,
} from '@koxora/editor-core';
import {
  DiagramLivePreview,
  type PreviewHighlight,
} from './diagram-live-preview';
import { DrawioChanges } from './drawio-changes';
import { normalizeArtwork } from './artwork-import';
import './drawio-dialog.css';

const formats = ['.drawio', '.xml', '.svg', '.png'];
interface PreviewOptions {
  source: File;
  hasDevices: boolean;
  mode: DrawioDeviceMode;
  hasLanes: boolean;
  useLanes: boolean;
  canExpand: boolean;
  expandLanes: boolean;
}

const labelNotes = [
  ['html', 'drawio.formattingLoss'],
  ['hiddenLabel', 'drawio.hiddenLabels'],
  ['fontFamily', 'drawio.fontFallback'],
  ['image', 'drawio.imageLoss'],
  ['imageAspect', 'drawio.imageAspect'],
] as const;

export function DrawioDialog({
  locale,
  onClose,
  onImport,
  onAppend,
  saveError,
  destination,
  busy,
}: {
  locale: string;
  saveError: MessageKey | null;
  onClose: () => void;
  destination?: { project: Project; document: Project['documents'][number] };
  onAppend: (
    source: Project,
    expected: Project,
    documentId: string,
  ) => Promise<boolean>;
  onImport: (project: Project) => Promise<boolean>;
  busy: boolean;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const number = new Intl.NumberFormat(locale);
  const reader = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const [target] = useState(destination);
  const [filename, setFilename] = useState('');
  const [reading, setReading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [candidate, setCandidate] = useState<DrawioImport | null>(null);
  const [options, setOptions] = useState<PreviewOptions>();
  const [index, setPageIndex] = useState(0);
  const [location, locate] = useState<PreviewHighlight>();
  function setIndex(next: number) {
    locate(undefined);
    setPageIndex(next);
  }
  const pagePicker = useRef<HTMLSelectElement>(null);
  const pages = candidate?.project.documents[0].pages;
  const page = pages?.[index],
    report = candidate?.reports[index];
  const deviceCount = report?.changes.filter((row) => row.device).length ?? 0;
  const lanes = report?.changes.filter((row) => row.lane) ?? [];
  const folded = lanes.filter((row) => row.fold);
  const scene = useMemo(
    () =>
      page && candidate ? buildScene(page, [], [], candidate.project) : null,
    [page, candidate],
  );
  const notes = useMemo(
    () =>
      labelNotes.filter(([property]) =>
        report?.changes.some(({ properties }) => properties.includes(property)),
      ),
    [report],
  );
  const linkedPages = useMemo(() => {
    const groups = new Map<number, string[]>();
    for (const { id, pageIndex } of report?.pageLinks ?? []) {
      const cells = groups.get(pageIndex);
      if (cells) cells.push(id);
      else groups.set(pageIndex, [id]);
    }
    return [...groups];
  }, [report]);
  useEffect(() => () => reader.current?.abort(), []);
  function close() {
    if (saving.current || busy) return;
    reader.current?.abort();
    onClose();
  }
  async function choose(file: File, next?: PreviewOptions) {
    if (busy || saving.current) return;
    reader.current?.abort();
    const controller = new AbortController();
    reader.current = controller;
    setCandidate(null);
    setOptions(next);
    setError(null);
    setFilename(file.name);
    setReading(true);
    setIndex(next ? index : 0);
    try {
      // Rebuild routes on the chosen contours and validate the entire file
      // before enabling either save action. Never reread a changed disk file.
      if (file.size > drawioBytes) throw new DrawioError('limit');
      const source = next
        ? file
        : new File([await file.arrayBuffer()], file.name);
      controller.signal.throwIfAborted();
      const title =
        file.name
          .replace(/(?:\.drawio)?\.(?:xml|png|svg|drawio)$/i, '')
          .trim() || 'draw.io';
      const result = await importDrawio(
        source,
        title,
        () => crypto.randomUUID(),
        new Date().toISOString(),
        controller.signal,
        normalizeArtwork,
        next?.mode,
        { useLanes: next?.useLanes, expandLanes: next?.expandLanes },
      );
      if (!controller.signal.aborted) {
        setCandidate(result);
        if (!next) {
          const rows = result.reports.flatMap((item) => item.changes);
          const hasDevices = rows.some((row) => row.device);
          const hasLanes = rows.some((row) => row.lane === 'native');
          if (hasDevices || hasLanes)
            setOptions({
              source,
              hasDevices,
              mode: 'standard',
              hasLanes,
              useLanes: true,
              canExpand: rows.some((row) => row.fold === 'expandable'),
              expandLanes: false,
            });
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof DrawioError
            ? `drawio.${cause.code}`
            : 'drawio.invalid',
        );
    } finally {
      if (!controller.signal.aborted) setReading(false);
    }
  }
  async function confirm(append = false) {
    if (saving.current || !candidate || busy || reading) return;
    saving.current = true;
    setWorking(true);
    setError(null);
    try {
      if (append && target) {
        if (
          await onAppend(candidate.project, target.project, target.document.id)
        )
          onClose();
        else setError('import.graph.preserve');
      } else if (await onImport(candidate.project)) onClose();
      else setError('import.graph.preserve');
    } catch {
      setError('import.graph.preserve');
    } finally {
      saving.current = false;
      setWorking(false);
    }
  }
  return (
    <Dialog
      title={t('drawio.title')}
      className="drawio-dialog"
      onCancel={close}
    >
      <p>{t('drawio.scope')}</p>
      <label className="drawio-file">
        <span className="button">{t('data.chooseFile')}</span>
        <bdi>{filename || formats.join(', ')}</bdi>
        <input
          type="file"
          accept={formats.join(',')}
          disabled={busy || working}
          aria-label={t('import.graph.file')}
          onChange={(event) => {
            const input = event.currentTarget.files?.[0];
            if (input) {
              event.currentTarget.value = '';
              void choose(input);
            }
          }}
        />
      </label>
      {options?.hasDevices && (
        <div
          className="drawio-devices"
          role="radiogroup"
          aria-label={t('drawio.devices')}
        >
          <span aria-hidden="true">{t('drawio.devices')}</span>
          {(
            [
              ['standard', 'drawio.standard'],
              ['isometric', 'drawio.isometric'],
              ['rectangle', 'drawio.rectangles'],
            ] as const
          ).map(([mode, label]) => (
            <label key={mode}>
              <input
                type="radio"
                name="drawio-devices"
                value={mode}
                disabled={busy || working}
                checked={options.mode === mode}
                onChange={() =>
                  void choose(options.source, { ...options, mode })
                }
              />
              {t(label)}
            </label>
          ))}
        </div>
      )}
      {options?.hasLanes && (
        <div className="drawio-lane-options">
          {(['useLanes', 'expandLanes'] as const).map((key) =>
            key === 'expandLanes' && !options.canExpand ? null : (
              <label className="drawio-lanes" key={key}>
                <input
                  type="checkbox"
                  disabled={busy || working}
                  checked={options[key]}
                  onChange={(event) =>
                    void choose(options.source, {
                      ...options,
                      [key]: event.currentTarget.checked,
                    })
                  }
                />
                {t(`drawio.${key}`)}
              </label>
            ),
          )}
        </div>
      )}
      {reading && <p role="status">{t('operation.importing')}</p>}
      {error && (
        <p role="alert" className="source-feedback">
          {t(error === 'import.graph.preserve' ? (saveError ?? error) : error)}
        </p>
      )}
      {candidate && pages && page && report && (
        <div className="drawio-review">
          <div className="drawio-details">
            <strong>{candidate.project.manifest.title}</strong>
            <label>
              {t('workspace.pages')} · {number.format(pages.length)}
              <select
                ref={pagePicker}
                value={index}
                onChange={(event) => setIndex(Number(event.target.value))}
              >
                {pages.map((item, i) => (
                  <option key={item.id} value={i}>
                    {number.format(i + 1)} · {item.title}
                    {candidate.reports[i].changes.length
                      ? ' ⚠ ' +
                        number.format(candidate.reports[i].changes.length)
                      : ''}
                  </option>
                ))}
              </select>
            </label>
            <div role="status">
              {[
                ['drawio.layers', page.layers.length],
                ['ribbon.shapes', page.nodes.length],
                ['ribbon.connections', page.connections.length],
              ].map(([key, value]) => (
                <div className="drawio-count" key={key}>
                  {t(key as MessageKey)}
                  <b>{number.format(Number(value))}</b>
                </div>
              ))}
              {deviceCount > 0 && (
                <div className="drawio-count">
                  <span>{t('drawio.recognized')}</span>
                  <b>{number.format(deviceCount)}</b>
                </div>
              )}
              {!!lanes.length && (
                <div className="drawio-count">
                  <span>{t('drawio.lanes')}</span>
                  <b>
                    {number.format(
                      lanes.filter((row) => row.lane === 'native').length,
                    )}
                  </b>
                </div>
              )}
              {!!folded.length && (
                <>
                  <div className="drawio-count">
                    <span>{t('drawio.collapsedLanes')}</span>
                    <b>{number.format(folded.length)}</b>
                  </div>
                  <div className="drawio-count">
                    <span>{t('drawio.expandedLanes')}</span>
                    <b>
                      {number.format(
                        folded.filter((row) => row.fold === 'expanded').length,
                      )}
                    </b>
                  </div>
                  <p className="drawio-label-notes">{t('drawio.expandHint')}</p>
                </>
              )}
              {!!report.formattedLabels && (
                <div className="drawio-count">
                  <span>{t('drawio.formattedLabels')}</span>
                  <b>{number.format(report.formattedLabels)}</b>
                </div>
              )}
              {!!report.embeddedImages && (
                <div className="drawio-count">
                  <span>{t('drawio.embeddedImages')}</span>
                  <b>{number.format(report.embeddedImages)}</b>
                </div>
              )}
              {!!report.skippedImages && (
                <div className="drawio-count">
                  <span>{t('drawio.skippedImages')}</span>
                  <b>{number.format(report.skippedImages)}</b>
                </div>
              )}
              <div className="drawio-count">
                {t('drawio.report')}
                <b>
                  {number.format(report.changes.length)} /{' '}
                  {number.format(report.total)}
                </b>
              </div>
              {!!report.skippedLinks && (
                <div className="drawio-count">
                  {t('drawio.skippedLinks')}
                  <b>{number.format(report.skippedLinks)}</b>
                </div>
              )}
              {deviceCount > 0 && (
                <p className="drawio-label-notes">{t('drawio.deviceHint')}</p>
              )}
              {!!lanes.length && (
                <p className="drawio-label-notes">{t('drawio.laneHint')}</p>
              )}
              {!!notes.length && (
                <div className="drawio-label-notes">
                  {notes.map(([property, key]) => (
                    <p key={property}>{t(key)}</p>
                  ))}
                </div>
              )}
            </div>
            {!!linkedPages.length && (
              <details key={page.id} className="drawio-links">
                <summary>
                  {t('drawio.pageLinks')} ·{' '}
                  {number.format(report.pageLinks.length)}
                </summary>
                <ul>
                  {linkedPages.map(([i, ids]) => (
                    <li key={i}>
                      <button
                        type="button"
                        className="button"
                        disabled={i === index || busy || working}
                        onClick={() => {
                          setIndex(i);
                          pagePicker.current?.focus();
                        }}
                      >
                        <span>
                          {t('templates.preview')} · {number.format(i + 1)} ·{' '}
                          <bdi>{pages[i].title}</bdi>
                        </span>
                      </button>
                      <span>
                        {t('drawio.sourceCells')} · <bdi>{ids.join(', ')}</bdi>
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!!report.changes.length && scene && (
              <>
                <p>{t('drawio.review')}</p>
                <DrawioChanges
                  key={page.id}
                  locale={locale}
                  changes={report.changes}
                  scene={scene}
                  selected={location?.id}
                  select={locate}
                />
              </>
            )}
          </div>
          <DiagramLivePreview
            key={page.id}
            locale={locale}
            scene={scene}
            highlight={location}
            onFit={() => locate(undefined)}
            zoomRef={null}
            stale={false}
          />
        </div>
      )}
      <div className="dialog-actions">
        <button
          className="button"
          type="button"
          disabled={busy || working}
          onClick={close}
        >
          {t('project.cancel')}
        </button>
        {target && (
          <button
            className="button"
            type="button"
            disabled={busy || working || reading || !candidate}
            onClick={() => void confirm(true)}
          >
            {translate(locale, 'drawio.append', {
              name: target.document.title,
            })}
          </button>
        )}
        <button
          className="button primary"
          type="button"
          disabled={busy || working || reading || !candidate}
          onClick={() => void confirm()}
        >
          {t('ai.create')}
        </button>
      </div>
    </Dialog>
  );
}
