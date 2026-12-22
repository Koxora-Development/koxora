import { useRef, useState, type KeyboardEvent } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import { BatchDialog, type Review } from './library-dialog';
import { editingShortcut } from './shortcuts';
import { rowKey, type LibraryRow, type LibraryActions } from './library-batch';
import './library-selection.css';

export function useLibrarySelection(
  rows: LibraryRow[],
  actions: LibraryActions,
  onChanged?: () => void,
  onCancelMove?: (row: LibraryRow) => void,
) {
  const { clipboard, locked, busy } = actions;
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(actions.locale, key, values);
  const [selected, setSelected] = useState<LibraryRow[]>([]);
  const [incompatible, setIncompatible] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const anchor = useRef<string | null>(null);
  const chosen = (row: LibraryRow) =>
    selected.some((s) => rowKey(s) === rowKey(row));
  function clear() {
    anchor.current = null;
    setSelected([]);
    setIncompatible(false);
  }
  function toggle(row: LibraryRow, range = false, origin?: LibraryRow) {
    if (!selected.length && origin) anchor.current = rowKey(origin);
    const first = selected[0];
    if (
      first &&
      (row.kind !== first.kind ||
        (row.kind !== 'project' && row.projectId !== first.projectId))
    ) {
      setIncompatible(true);
      return;
    }
    setIncompatible(false);
    const from = rows.findIndex((r) => rowKey(r) === anchor.current),
      to = rows.findIndex((r) => rowKey(r) === rowKey(row));
    if (range && from >= 0 && to >= 0) {
      setSelected(
        rows
          .slice(Math.min(from, to), Math.max(from, to) + 1)
          .filter(
            (r) =>
              r.kind === row.kind &&
              (r.kind === 'project' || r.projectId === row.projectId),
          ),
      );
    } else {
      anchor.current = rowKey(row);
      setSelected(
        chosen(row)
          ? selected.filter((s) => rowKey(s) !== rowKey(row))
          : [...selected, row],
      );
    }
  }
  function copy(source = selected) {
    if (!source.length || locked) return;
    actions.setClipboard(source);
    clear();
  }
  function open(
    operation: Review['operation'],
    initial?: LibraryRow,
    source = selected,
  ) {
    if (locked || busy) return;
    const targets = operation === 'paste' ? clipboard : source;
    if (targets.length) setReview({ operation, rows: targets, initial });
  }
  function keyboard(event: KeyboardEvent, row: LibraryRow) {
    const edit = editingShortcut(event.nativeEvent);
    if (event.nativeEvent.isComposing || event.defaultPrevented) return false;
    if (event.key === ' ' && !event.altKey) toggle(row, event.shiftKey);
    else if (event.key === 'Escape' && (selected.length || incompatible))
      clear();
    else if (edit === 'copy') copy(chosen(row) ? selected : [row]);
    else if (edit === 'paste' && clipboard.length) open('paste', row);
    else if (event.key === 'Delete' && selected.length) open('delete');
    else if (edit === 'duplicate')
      open('duplicate', undefined, chosen(row) ? selected : [row]);
    else if (edit === 'selectAll') {
      anchor.current = rowKey(row);
      setSelected(
        rows.filter(
          (r) =>
            r.kind === row.kind &&
            (row.kind === 'project' || r.projectId === row.projectId),
        ),
      );
    } else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }
  function checkbox(row: LibraryRow) {
    return (
      <input
        type="checkbox"
        className="batch-select"
        checked={chosen(row)}
        aria-label={t('tree.select', { name: row.title })}
        onClick={(event) => {
          event.stopPropagation();
          toggle(row, event.shiftKey);
        }}
        readOnly
        onKeyDown={(event) => keyboard(event, row)}
      />
    );
  }
  const toolbar = (selected.length > 0 || clipboard.length > 0) && (
    <div className="batch-actions">
      {selected.length > 0 && (
        <>
          <strong role="status">
            {t('editing.selected', { count: selected.length })}
          </strong>
          <button
            className="button compact"
            title={t('tree.clearSelection')}
            aria-label={t('tree.clearSelection')}
            onClick={clear}
          >
            <Icon name="close" />
          </button>
          <button
            className="button compact"
            disabled={locked || busy}
            onClick={() => open('rename')}
          >
            {t('editing.rename')}
          </button>
          <button
            className="button compact"
            disabled={locked || busy}
            onClick={() => open('duplicate')}
          >
            {t('editing.duplicate')}
          </button>
          <button
            className="button compact"
            disabled={locked}
            onClick={() => copy()}
          >
            {t('tree.copy')}
          </button>
          {selected[0].kind !== 'project' && (
            <button
              className="button compact"
              disabled={locked || busy}
              onClick={() => open('move')}
            >
              {t('tabs.moveConfirm')}
            </button>
          )}
          <button
            className="button compact"
            disabled={locked || busy}
            onClick={() => open('delete')}
          >
            {t('editing.delete')}
          </button>
          {incompatible && <p role="alert">{t('tree.sameKind')}</p>}
        </>
      )}
      {!!clipboard.length && !selected.length && (
        <>
          <span role="status">
            {t('tree.copied', { count: clipboard.length })}
          </span>
          <button
            className="button compact"
            disabled={locked || busy}
            onClick={() => open('paste')}
          >
            {t('tree.paste')}
          </button>
          <button
            className="button compact"
            title={t('tree.clearSelection')}
            aria-label={t('tree.clearSelection')}
            onClick={() => actions.setClipboard([])}
          >
            <Icon name="close" />
          </button>
        </>
      )}
    </div>
  );
  const dialog = review && (
    <BatchDialog
      review={review}
      actions={actions}
      onClose={(changed) => {
        setReview(null);
        if (changed) {
          clear();
          onChanged?.();
          if (review.operation === 'paste') actions.setClipboard([]);
        } else if (review.operation === 'move') onCancelMove?.(review.rows[0]);
      }}
    />
  );
  return {
    toolbar,
    dialog,
    toggle,
    chosen,
    checkbox,
    keyboard,
    copy,
    open,
    selected,
    clear,
  };
}
