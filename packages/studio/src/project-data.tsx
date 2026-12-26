import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {
  canRefreshDataset,
  createJsonDataset,
  createTabularDataset,
  DelimitedDataError,
  describeTabular,
  getDatasetTransformSourceFields,
  JsonDataError,
  MAX_DELIMITED_BYTES,
  MAX_JSON_DATA_BYTES,
  MAX_ODS_BYTES,
  MAX_XLSX_BYTES,
  OdsDataError,
  openJsonData,
  openOds,
  openXlsx,
  parseDelimited,
  parseMarkdownTable,
  readDatasetTransformRecipe,
  readDatasetTransformSourceFields,
  XlsxDataError,
  type DatasetCellEdit,
  type DatasetTransformRecipe,
  type DatasetTransformSourceField,
  type Delimiter,
  type EditableType,
  type JsonDatasetTable,
  type TabularSheet,
} from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Dataset, Field, Json } from '@koxora/project';
import { Dialog } from '@koxora/ui';
import { DatasetCellEditor } from './dataset-cell-editor';
import { DatasetTransformPanel } from './dataset-transform-panel';
import { DatasetTransformSourcePanel } from './dataset-transform-source-panel';
import './project-data.css';

const typeOptions = ['string', 'number', 'boolean', 'date'] as const;
const delimiterOptions = [
  ['auto', 'data.delimiter.auto'],
  [',', 'data.delimiter.comma'],
  [';', 'data.delimiter.semicolon'],
  ['\t', 'data.delimiter.tab'],
] as const;
const rowsPerPage = 25;
const columnsPerPage = 16;

type Issue = {
  key: MessageKey;
  row?: number;
  column?: number;
};

type CellPosition = { row: number; column: number };
type Workbook = Awaited<
  ReturnType<typeof openOds> | ReturnType<typeof openXlsx>
>;
const workbookFileTypes =
  '.csv,.tsv,.tab,.xlsx,.ods,.md,.markdown,text/markdown,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet';
type ImportSource = { generation: number; name: string } & (
  | { kind: 'delimited' | 'markdown'; bytes: Uint8Array }
  | { kind: 'spreadsheet'; workbook: Workbook; worksheetId: string }
  | { kind: 'json'; file: ReturnType<typeof openJsonData>; tablePath: string }
);
type DataMode =
  | { kind: 'saved' | 'import' | 'export' }
  | { kind: 'refresh'; target: Dataset }
  | {
      kind: 'transform';
      target: Dataset;
      rerun?: {
        snapshot: Dataset;
        recipe: DatasetTransformRecipe;
        mapping?: { original?: Dataset };
      };
    }
  | {
      kind: 'mapRecipe';
      snapshot: Dataset;
      original?: Dataset;
      sourceId: string;
      recipe: DatasetTransformRecipe;
      fields: readonly DatasetTransformSourceField[];
    };

function recipeTargetDatasets(
  datasets: readonly Dataset[],
  snapshotId: string,
  sourceId: string,
): Dataset[] {
  return datasets.filter(
    ({ id, fields, rows }) =>
      id !== snapshotId &&
      id !== sourceId &&
      fields.length > 0 &&
      rows.length > 0,
  );
}

function importIssue(
  error: unknown,
  worksheet = false,
  refreshing = false,
): Issue {
  if (error instanceof JsonDataError)
    return { key: `data.error.${error.code}` };
  if (
    error instanceof DelimitedDataError ||
    error instanceof XlsxDataError ||
    error instanceof OdsDataError
  ) {
    return {
      key:
        worksheet && error.code === 'empty'
          ? 'data.error.emptyWorksheet'
          : refreshing && error.code === 'value'
            ? 'data.error.refreshValue'
            : `data.error.${error.code}`,
      row: error.row,
      column: error.column,
    };
  }
  return { key: 'data.error.project' };
}

function displayCell(value: Json | undefined): string {
  if (value === null || value === undefined) return '';
  const text =
    typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.length > 2048 ? `${text.slice(0, 2048)}…` : text;
}

function DatasetTable({
  locale,
  columns,
  rowCount,
  cell,
  onTypeChange,
  editing,
  busy = false,
}: {
  locale: string;
  columns: readonly Pick<Field, 'name' | 'type'>[];
  rowCount: number;
  cell: (row: number, column: number) => Json | undefined;
  onTypeChange?: (column: number, type: EditableType) => void;
  editing?: {
    fields: readonly Field[];
    cancelButton: RefObject<HTMLButtonElement | null>;
    onEditingChange: (editing: boolean) => void;
    onSave: (
      row: number,
      fieldId: string,
      value: DatasetCellEdit['value'],
    ) => Promise<MessageKey | null>;
  };
  busy?: boolean;
}) {
  const [rowPage, setRowPage] = useState(0);
  const [columnPage, setColumnPage] = useState(0);
  const [cursor, setCursor] = useState<CellPosition | null>(null);
  const [editingCell, setEditingCell] = useState<CellPosition | null>(null);
  const tableBody = useRef<HTMLTableSectionElement>(null);
  const restoreFocus = useRef<CellPosition | null>(null);
  const helpId = useId();
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const rowStart = rowPage * rowsPerPage;
  const rowEnd = Math.min(rowStart + rowsPerPage, rowCount);
  const columnStart = columnPage * columnsPerPage;
  const columnEnd = Math.min(columnStart + columnsPerPage, columns.length);
  const visibleColumns = columns.slice(columnStart, columnEnd);
  const editableColumns = editing
    ? visibleColumns.flatMap(({ type }, index) =>
        type === 'json' ? [] : [columnStart + index],
      )
    : [];
  const tabStop =
    cursor &&
    cursor.row >= rowStart &&
    cursor.row < rowEnd &&
    editableColumns.includes(cursor.column)
      ? cursor
      : { row: rowStart, column: editableColumns[0] };
  const hasEditableCells = rowCount > 0 && editableColumns.length > 0;
  const editingField = editingCell && editing?.fields[editingCell.column];
  const navigationDisabled = busy || !!editingCell;

  function focusCell({ row, column }: CellPosition) {
    tableBody.current
      ?.querySelector<HTMLTableCellElement>(
        `[data-edit-row="${row}"][data-edit-column="${column}"]`,
      )
      ?.focus();
  }

  useLayoutEffect(() => {
    if (busy || editingCell || !restoreFocus.current) return;
    focusCell(restoreFocus.current);
    restoreFocus.current = null;
  }, [busy, editingCell]);

  function finishEditing() {
    restoreFocus.current = editingCell;
    setEditingCell(null);
    editing?.onEditingChange(false);
  }

  function startEditing(position: CellPosition) {
    if (navigationDisabled) return;
    setCursor(position);
    setEditingCell(position);
    editing?.onEditingChange(true);
  }

  function onCellKeyDown(
    event: KeyboardEvent<HTMLTableCellElement>,
    row: number,
    column: number,
  ) {
    if (navigationDisabled || event.altKey || event.ctrlKey || event.metaKey)
      return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      startEditing({ row, column });
      return;
    }
    const index = editableColumns.indexOf(column);
    let target: CellPosition;
    switch (event.key) {
      case 'ArrowLeft':
        target = { row, column: editableColumns[Math.max(index - 1, 0)] };
        break;
      case 'ArrowRight':
        target = {
          row,
          column:
            editableColumns[Math.min(index + 1, editableColumns.length - 1)],
        };
        break;
      case 'ArrowUp':
        target = { row: Math.max(row - 1, rowStart), column };
        break;
      case 'ArrowDown':
        target = { row: Math.min(row + 1, rowEnd - 1), column };
        break;
      default:
        return;
    }
    event.preventDefault();
    focusCell(target);
  }

  return (
    <div className="project-data-preview">
      <p className="project-data-meta" role="status">
        {t('data.summary', { rows: rowCount, columns: columns.length })}
      </p>
      {hasEditableCells && (
        <p id={helpId} className="project-data-meta">
          {t('data.cellHelp')}
        </p>
      )}
      {!!columns.length && (
        <div
          className="project-data-table-scroll"
          tabIndex={hasEditableCells ? -1 : 0}
          role="region"
          aria-label={t('data.preview')}
        >
          <table
            aria-label={t('data.preview')}
            aria-describedby={hasEditableCells ? helpId : undefined}
          >
            <thead>
              <tr>
                {visibleColumns.map((column, index) => (
                  <th key={columnStart + index} scope="col">
                    <span title={column.name}>{column.name}</span>
                    {onTypeChange ? (
                      <select
                        aria-label={t('data.columnType', { name: column.name })}
                        value={column.type}
                        disabled={busy}
                        onChange={(event) =>
                          onTypeChange(
                            columnStart + index,
                            event.currentTarget.value as EditableType,
                          )
                        }
                      >
                        {typeOptions.map((type) => (
                          <option key={type} value={type}>
                            {t(`data.type.${type}`)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <small>{t(`data.type.${column.type}`)}</small>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody ref={tableBody}>
              {Array.from({ length: rowEnd - rowStart }, (_, offset) => {
                const row = rowStart + offset;
                return (
                  <tr key={row}>
                    {visibleColumns.map((_, index) => {
                      const column = columnStart + index;
                      const value = cell(row, column);
                      const content =
                        editing && value === null ? (
                          <span className="project-data-null">
                            {t('data.cellNull')}
                          </span>
                        ) : (
                          displayCell(value)
                        );
                      if (!editableColumns.includes(column))
                        return <td key={column}>{content}</td>;
                      return (
                        <td
                          key={column}
                          data-edit-row={row}
                          data-edit-column={column}
                          data-editing={
                            editingCell?.row === row &&
                            editingCell.column === column
                              ? true
                              : undefined
                          }
                          tabIndex={
                            !navigationDisabled &&
                            row === tabStop.row &&
                            column === tabStop.column
                              ? 0
                              : -1
                          }
                          onFocus={() => {
                            if (!navigationDisabled) setCursor({ row, column });
                          }}
                          onClick={() => startEditing({ row, column })}
                          onKeyDown={(event) =>
                            onCellKeyDown(event, row, column)
                          }
                        >
                          {content}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && editingCell && editingField && (
        <DatasetCellEditor
          locale={locale}
          rowIndex={editingCell.row}
          field={editingField}
          value={cell(editingCell.row, editingCell.column)}
          busy={busy}
          cancelButton={editing.cancelButton}
          onCancel={finishEditing}
          onSave={async (value) => {
            const failure = await editing.onSave(
              editingCell.row,
              editingField.id,
              value,
            );
            if (!failure) finishEditing();
            return failure;
          }}
        />
      )}
      {!rowCount && <p className="project-data-meta">{t('data.noRows')}</p>}
      {rowCount > rowsPerPage && (
        <nav className="project-data-pages" aria-label={t('data.rowPages')}>
          <button
            type="button"
            className="button"
            disabled={navigationDisabled || !rowPage}
            onClick={() => setRowPage(rowPage - 1)}
          >
            {t('data.previousRows')}
          </button>
          <span role="status">
            {t('data.rowRange', { first: rowStart + 1, last: rowEnd })}
          </span>
          <button
            type="button"
            className="button"
            disabled={navigationDisabled || rowEnd === rowCount}
            onClick={() => setRowPage(rowPage + 1)}
          >
            {t('data.nextRows')}
          </button>
        </nav>
      )}
      {columns.length > columnsPerPage && (
        <nav className="project-data-pages" aria-label={t('data.columnPages')}>
          <button
            type="button"
            className="button"
            disabled={navigationDisabled || !columnPage}
            onClick={() => setColumnPage(columnPage - 1)}
          >
            {t('data.previousColumns')}
          </button>
          <span role="status">
            {t('data.columnRange', { first: columnStart + 1, last: columnEnd })}
          </span>
          <button
            type="button"
            className="button"
            disabled={navigationDisabled || columnEnd === columns.length}
            onClick={() => setColumnPage(columnPage + 1)}
          >
            {t('data.nextColumns')}
          </button>
        </nav>
      )}
    </div>
  );
}

export function ProjectData({
  locale,
  datasets,
  initialMode,
  onExport,
  onAdd,
  onRefresh,
  onRemove,
  onEditCell,
  onClose,
}: {
  locale: string;
  datasets: readonly Dataset[];
  initialMode?: 'import' | 'export';
  onExport: (id: string) => Promise<'saved' | 'cancelled' | MessageKey>;
  onAdd: (
    dataset: Dataset,
    expectedDatasets?: readonly Dataset[],
  ) => Promise<MessageKey | null>;
  onRefresh: (
    target: Dataset,
    incoming: Dataset,
    header: boolean,
  ) => Promise<MessageKey | null>;
  onRemove: (id: string) => Promise<MessageKey | null>;
  onEditCell: (change: DatasetCellEdit) => Promise<MessageKey | null>;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const [mode, setMode] = useState<DataMode>({
    kind: initialMode ?? (datasets.length ? 'saved' : 'import'),
  });
  const refreshTarget = mode.kind === 'refresh' ? mode.target : null;
  const refreshing = refreshTarget !== null;
  const exporting = mode.kind === 'export';
  const [selectedId, setSelectedId] = useState(datasets[0]?.id ?? '');
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [source, setSource] = useState<ImportSource | null>(null);
  const [pastedText, setPastedText] = useState<string | null>(null);
  const pasting = mode.kind === 'import' && pastedText !== null;
  const [excludedJsonFields, setExcludedJsonFields] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [delimiter, setDelimiter] = useState<Delimiter | 'auto'>('auto');
  const [header, setHeader] = useState(true);
  const [title, setTitle] = useState('');
  const [overrides, setOverrides] = useState<
    Partial<Record<number, EditableType>>
  >({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cellEditing, setCellEditing] = useState(false);
  const [issue, setIssue] = useState<Issue | null>(null);
  const request = useRef(0);
  const formatsId = useId();
  const filePicker = useRef<HTMLInputElement>(null);
  const pasteInput = useRef<HTMLTextAreaElement>(null);
  const chooseFileButton = useRef<HTMLButtonElement>(null);
  const transaction = useRef(false);
  const cancelCellEdit = useRef<HTMLButtonElement>(null);
  const nextFocus = useRef<
    | 'saved'
    | 'remove'
    | 'refresh'
    | 'transform'
    | 'rerun'
    | 'apply-recipe'
    | 'file'
    | 'export'
    | 'dataset'
    | 'export-confirm'
    | null
  >(null);
  const savedTab = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const transformButton = useRef<HTMLButtonElement>(null);
  const rerunButton = useRef<HTMLButtonElement>(null);
  const applyRecipeButton = useRef<HTMLButtonElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const exportConfirmButton = useRef<HTMLButtonElement>(null);
  const datasetSelect = useRef<HTMLSelectElement>(null);
  const cancelRemove = useRef<HTMLButtonElement>(null);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  useLayoutEffect(() => {
    if (saving) return;
    if (nextFocus.current === 'saved') savedTab.current?.focus();
    else if (nextFocus.current === 'remove') removeButton.current?.focus();
    else if (nextFocus.current === 'refresh') refreshButton.current?.focus();
    else if (nextFocus.current === 'transform')
      transformButton.current?.focus();
    else if (nextFocus.current === 'rerun')
      (rerunButton.current ?? savedTab.current)?.focus();
    else if (nextFocus.current === 'apply-recipe')
      (applyRecipeButton.current ?? savedTab.current)?.focus();
    else if (nextFocus.current === 'file') chooseFileButton.current?.focus();
    else if (nextFocus.current === 'export') exportButton.current?.focus();
    else if (nextFocus.current === 'dataset') datasetSelect.current?.focus();
    else if (nextFocus.current === 'export-confirm')
      exportConfirmButton.current?.focus();
    else if (removeId) cancelRemove.current?.focus();
    nextFocus.current = null;
  }, [mode.kind, removeId, saving]);
  useLayoutEffect(() => {
    if (pasting) pasteInput.current?.focus();
  }, [pasting]);

  const selected =
    datasets.find((dataset) => dataset.id === selectedId) ?? datasets[0];
  const savedTransform = useMemo(
    () => (selected ? readDatasetTransformRecipe(selected) : null),
    [selected],
  );
  const rerunSource = savedTransform
    ? datasets.find(({ id }) => id === savedTransform.sourceDatasetId)
    : undefined;
  const mappingFields = useMemo(() => {
    if (!selected || !savedTransform) return null;
    const { recipe } = savedTransform;
    return rerunSource
      ? getDatasetTransformSourceFields(recipe, rerunSource)
      : readDatasetTransformSourceFields(recipe, selected);
  }, [selected, savedTransform, rerunSource]);
  const rerunIssue = !savedTransform
    ? 'data.transform.recipeUnavailable'
    : !rerunSource
      ? 'data.transform.sourceUnavailable'
      : null;
  const savedActionsDisabled = saving || cellEditing;
  const parsed = useMemo<{
    sheet: TabularSheet | JsonDatasetTable | null;
    issue: Issue | null;
  }>(() => {
    if (!source) return { sheet: null, issue: null };
    try {
      return {
        sheet:
          source.kind === 'spreadsheet'
            ? source.workbook.readWorksheet(source.worksheetId)
            : source.kind === 'json'
              ? source.file.readTable(source.tablePath)
              : source.kind === 'markdown'
                ? parseMarkdownTable(source.bytes)
                : parseDelimited(
                    source.bytes,
                    delimiter === 'auto' ? undefined : delimiter,
                  ),
        issue: null,
      };
    } catch (error) {
      return {
        sheet: null,
        issue:
          source.kind === 'markdown' &&
          error instanceof DelimitedDataError &&
          (error.code === 'syntax' || error.code === 'columns')
            ? { key: 'data.error.markdown' }
            : importIssue(error, source.kind === 'spreadsheet'),
      };
    }
  }, [source, delimiter]);
  const parsedDelimited =
    parsed.sheet && 'delimiter' in parsed.sheet ? parsed.sheet : null;
  const jsonTable =
    parsed.sheet && 'fields' in parsed.sheet ? parsed.sheet : null;
  const jsonColumns =
    jsonTable?.fields.flatMap((field, index) =>
      excludedJsonFields.has(field.path) ? [] : [{ field, index }],
    ) ?? [];
  const tabularSheet =
    parsed.sheet && !('fields' in parsed.sheet) ? parsed.sheet : null;
  const isWorksheet = source?.kind === 'spreadsheet';
  const { preview, previewIssue } = useMemo(() => {
    if (!tabularSheet) return { preview: null, previewIssue: null };
    try {
      return {
        preview: describeTabular(
          tabularSheet,
          header,
          (index) =>
            (!header && refreshTarget?.fields[index]?.name) ||
            translate(locale, 'data.columnName', { index: index + 1 }),
        ),
        previewIssue: null,
      };
    } catch (error) {
      return { preview: null, previewIssue: importIssue(error, isWorksheet) };
    }
  }, [tabularSheet, header, locale, isWorksheet, refreshTarget]);
  const hasImportableRows = jsonTable
    ? jsonTable.rows.length > 0 && jsonColumns.length > 0
    : !!preview?.rows.length;
  const refreshIssue: Issue | null = refreshTarget
    ? !datasets.includes(refreshTarget)
      ? { key: 'data.error.refreshStale' }
      : preview &&
          (preview.fields.length !== refreshTarget.fields.length ||
            (header &&
              preview.fields.some(
                (field, index) =>
                  field.name !== refreshTarget.fields[index]?.name,
              )))
        ? { key: 'data.error.refreshSchema' }
        : null
    : null;
  const displayedIssue =
    mode.kind === 'import' || refreshing
      ? (issue ??
        parsed.issue ??
        previewIssue ??
        refreshIssue ??
        (jsonTable && !jsonColumns.length
          ? { key: 'data.error.jsonSelection' as const }
          : null))
      : issue;

  function switchMode(next: typeof mode) {
    if (savedActionsDisabled) return;
    if (mode.kind === 'refresh' || next.kind === 'refresh') {
      request.current++;
      setSource(null);
      setPastedText(null);
      setLoading(false);
      setDelimiter('auto');
      resetMapping();
    } else if (loading && next.kind !== 'import') {
      request.current++;
      setLoading(false);
    }
    setMode(next);
    setIssue(null);
    setRemoveId(null);
  }

  function resetMapping() {
    setOverrides({});
    setExcludedJsonFields(new Set());
    setIssue(null);
  }

  async function readFile(file: File) {
    const generation = ++request.current;
    const format = /\.(xlsx|ods|json|jsonl|ndjson|md|markdown)$/i
      .exec(file.name)?.[1]
      .toLowerCase();
    const markdown = format === 'md' || format === 'markdown';
    const jsonFile =
      format === 'json' || format === 'jsonl' || format === 'ndjson';
    const spreadsheet =
      format === 'xlsx'
        ? { open: openXlsx, bytes: MAX_XLSX_BYTES }
        : format === 'ods'
          ? { open: openOds, bytes: MAX_ODS_BYTES }
          : null;
    setSource(null);
    setPastedText(null);
    setLoading(false);
    setDelimiter('auto');
    setHeader(markdown || refreshTarget?.source.header !== false);
    resetMapping();
    if (!refreshing)
      setTitle(
        file.name
          .replace(
            /\.(csv|tsv|tab|xlsx|ods|json|jsonl|ndjson|md|markdown)$/i,
            '',
          )
          .trim(),
      );
    if (refreshing && jsonFile) {
      setIssue({ key: 'data.error.refreshSchema' });
      return;
    }
    const maxFileBytes = jsonFile
      ? MAX_JSON_DATA_BYTES
      : (spreadsheet?.bytes ?? MAX_DELIMITED_BYTES);
    if (file.size > maxFileBytes) {
      setIssue({ key: 'data.error.limit' });
      return;
    }
    setLoading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (generation !== request.current) return;
      const details = { generation, name: file.name };
      if (spreadsheet) {
        const workbook = await spreadsheet.open(bytes);
        const priorWorksheet =
          format === refreshTarget?.source.format
            ? workbook.worksheets.find(
                (worksheet) =>
                  worksheet.name === refreshTarget?.source.worksheet,
              )
            : undefined;
        if (generation === request.current)
          setSource({
            ...details,
            kind: 'spreadsheet',
            workbook,
            worksheetId: (priorWorksheet ?? workbook.worksheets[0]).id,
          });
      } else if (jsonFile) {
        const file = openJsonData(bytes, format === 'json' ? 'json' : 'lines');
        setSource({
          ...details,
          kind: 'json',
          file,
          tablePath: file.tables[0].path,
        });
      } else {
        setSource({
          ...details,
          kind: markdown ? 'markdown' : 'delimited',
          bytes,
        });
      }
    } catch (error) {
      if (generation === request.current) {
        setIssue(
          error instanceof XlsxDataError || error instanceof OdsDataError
            ? error.code === 'empty'
              ? { key: 'data.error.noWorksheets' }
              : importIssue(error)
            : error instanceof JsonDataError
              ? importIssue(error)
              : { key: 'data.error.read' },
        );
      }
    } finally {
      if (generation === request.current) setLoading(false);
    }
  }

  function togglePasteInput() {
    request.current++;
    setSource(null);
    setLoading(false);
    setPastedText(pasting ? null : '');
    setDelimiter('auto');
    setHeader(true);
    setTitle(t('data.pastedTable'));
    resetMapping();
  }

  function updatePastedText(text: string) {
    setSource(null);
    resetMapping();
    if (text.length > MAX_DELIMITED_BYTES) {
      setIssue({ key: 'data.error.limit' });
      return;
    }
    setPastedText(text);
  }

  function previewPastedTable() {
    if (pastedText === null || !pastedText.trim()) return;
    const bytes = new TextEncoder().encode(pastedText);
    setSource(null);
    resetMapping();
    if (bytes.length > MAX_DELIMITED_BYTES) {
      setIssue({ key: 'data.error.limit' });
      return;
    }
    setSource({
      generation: ++request.current,
      name: t('data.pastedTable'),
      kind: 'delimited',
      bytes,
    });
  }

  async function changeDataset(
    update: () => Promise<MessageKey | null>,
    showIssue = true,
  ): Promise<MessageKey | null> {
    if (transaction.current) return 'data.error.project';
    transaction.current = true;
    setSaving(true);
    setIssue(null);
    try {
      const failure = await update();
      if (failure && showIssue) setIssue({ key: failure });
      return failure;
    } catch (error) {
      const failure = importIssue(error, isWorksheet, refreshing);
      if (showIssue) setIssue(failure);
      return failure.key;
    } finally {
      transaction.current = false;
      setSaving(false);
    }
  }

  function commitImport() {
    if (!hasImportableRows || refreshIssue) return;
    void changeDataset(async () => {
      const makeId = () => crypto.randomUUID();
      let dataset: Dataset;
      if (jsonTable) {
        dataset = createJsonDataset(jsonTable, {
          title: title.trim(),
          include: jsonColumns.map(({ field }) => field.path),
          makeId,
        });
      } else {
        if (!tabularSheet || !preview) return 'data.error.project';
        const types = refreshTarget
          ? refreshTarget.fields.map((field) => field.type)
          : preview.fields.map(
              (field, index) => overrides[index] ?? field.type,
            );
        if (!types.every((type) => type !== 'json'))
          return 'data.error.refreshSchema';
        dataset = createTabularDataset(tabularSheet, {
          title: refreshTarget ? 'Dataset' : title.trim(),
          header,
          types,
          fallbackName: (index) =>
            (!header && refreshTarget?.fields[index]?.name) ||
            t('data.columnName', { index: index + 1 }),
          makeId,
        });
      }
      const failure = refreshTarget
        ? await onRefresh(refreshTarget, dataset, header)
        : await onAdd(dataset);
      if (failure) return failure;
      nextFocus.current = 'saved';
      setSelectedId(refreshTarget?.id ?? dataset.id);
      setSource(null);
      setPastedText(null);
      setMode({ kind: 'saved' });
      return null;
    });
  }

  async function exportCsv() {
    if (!selected || transaction.current) return;
    transaction.current = true;
    nextFocus.current = 'export-confirm';
    setSaving(true);
    setIssue(null);
    try {
      const result = await onExport(selected.id);
      if (result === 'saved') onClose();
      else if (result !== 'cancelled') setIssue({ key: result });
    } catch {
      setIssue({ key: 'data.error.export' });
    } finally {
      transaction.current = false;
      setSaving(false);
    }
  }

  function close() {
    if (transaction.current || cellEditing) return;
    if (refreshing) {
      nextFocus.current = 'refresh';
      switchMode({ kind: 'saved' });
    } else if (mode.kind === 'mapRecipe' || mode.kind === 'transform') {
      nextFocus.current =
        mode.kind === 'mapRecipe' || mode.rerun?.mapping
          ? 'apply-recipe'
          : mode.rerun
            ? 'rerun'
            : 'transform';
      switchMode({ kind: 'saved' });
    } else if (exporting && initialMode !== 'export') {
      nextFocus.current = 'export';
      switchMode({ kind: 'saved' });
    } else onClose();
  }

  function cancelDialog() {
    if (transaction.current) return;
    if (cancelCellEdit.current) cancelCellEdit.current.click();
    else close();
  }

  const datasetField = selected && (
    <label className="project-data-field">
      {t('data.selected')}
      <select
        ref={exporting ? datasetSelect : undefined}
        value={selected.id}
        disabled={savedActionsDisabled}
        onChange={(event) => {
          setSelectedId(event.currentTarget.value);
          setRemoveId(null);
          setIssue(null);
        }}
      >
        {datasets.map((dataset) => (
          <option key={dataset.id} value={dataset.id}>
            {dataset.title}
          </option>
        ))}
      </select>
    </label>
  );

  if (mode.kind === 'mapRecipe') {
    const { snapshot, original, sourceId, fields, recipe } = mode;
    const candidates = recipeTargetDatasets(datasets, snapshot.id, sourceId);
    const stale =
      !datasets.includes(snapshot) ||
      (original !== undefined && !datasets.includes(original));
    return (
      <Dialog
        title={t('data.transform.applyToDataset')}
        onCancel={close}
        className="project-data-dialog"
      >
        <DatasetTransformSourcePanel
          locale={locale}
          candidates={candidates}
          sourceFields={fields}
          recipe={recipe}
          stale={stale}
          onCancel={close}
          onPreview={(target, mappedRecipe) => {
            if (stale || !candidates.includes(target)) return;
            switchMode({
              kind: 'transform',
              target,
              rerun: { snapshot, recipe: mappedRecipe, mapping: { original } },
            });
          }}
        />
      </Dialog>
    );
  }

  if (mode.kind === 'transform') {
    const { target, rerun } = mode;
    const expectedDatasets = rerun ? [target, rerun.snapshot] : [target];
    if (rerun?.mapping?.original) expectedDatasets.push(rerun.mapping.original);
    const stale = expectedDatasets.some(
      (dataset) => !datasets.includes(dataset),
    );
    return (
      <Dialog
        title={t('data.transform.title')}
        onCancel={close}
        className="project-data-dialog"
      >
        <DatasetTransformPanel
          locale={locale}
          source={target}
          initialRecipe={rerun?.recipe}
          stale={stale}
          saving={saving}
          onCancel={close}
          onAdd={(dataset) =>
            changeDataset(async () => {
              if (stale) return 'data.transform.error.stale';
              const failure = await onAdd(dataset, expectedDatasets);
              if (failure) return failure;
              nextFocus.current = 'saved';
              setSelectedId(dataset.id);
              setMode({ kind: 'saved' });
              return null;
            }, false)
          }
          renderPreview={(result, revision) => (
            <DatasetTable
              key={revision}
              locale={locale}
              columns={result.columns}
              rowCount={result.rows.length}
              cell={(row, column) => result.rows[row]?.[column]}
              busy={saving}
            />
          )}
        />
      </Dialog>
    );
  }

  if (exporting) {
    return (
      <Dialog
        title={t('data.exportTitle')}
        onCancel={close}
        className="project-data-dialog project-data-export-dialog"
      >
        <div className="project-data-body" aria-busy={saving}>
          {datasetField ?? <p>{t('data.noDatasets')}</p>}
        </div>
        {issue && (
          <p className="error project-data-error" role="alert">
            {t(issue.key)}
          </p>
        )}
        {saving && (
          <p className="project-data-working" role="status">
            <span className="spinner" aria-hidden="true" />
            {t('data.exportWorking')}
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button"
            disabled={saving}
            onClick={close}
          >
            {t('project.cancel')}
          </button>
          <button
            type="button"
            className="button primary"
            ref={exportConfirmButton}
            disabled={saving || !selected}
            onClick={() => void exportCsv()}
          >
            {t('data.exportCsv')}
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={t('data.title')}
      onCancel={cancelDialog}
      className="project-data-dialog"
    >
      <div
        className="project-data-switch"
        role="group"
        aria-label={t('data.title')}
      >
        <button
          type="button"
          ref={savedTab}
          className="button"
          aria-pressed={mode.kind === 'saved'}
          disabled={savedActionsDisabled}
          onClick={() => switchMode({ kind: 'saved' })}
        >
          {t('data.saved')}
        </button>
        <button
          type="button"
          className="button"
          aria-pressed={mode.kind === 'import'}
          disabled={savedActionsDisabled}
          onClick={() => switchMode({ kind: 'import' })}
        >
          {t('data.newImport')}
        </button>
      </div>
      <div className="project-data-body" aria-busy={saving}>
        {mode.kind !== 'saved' ? (
          <>
            {refreshTarget && (
              <p className="project-data-meta">
                {t('data.refreshTarget', { name: refreshTarget.title })}{' '}
                {t('data.refreshReplace')}
              </p>
            )}
            <div className="project-data-field project-data-file">
              <span id={formatsId}>
                {refreshing ? t('data.file') : t('data.importFormats')}
              </span>
              <div className="project-data-file-actions">
                <button
                  type="button"
                  className="button"
                  ref={chooseFileButton}
                  aria-describedby={formatsId}
                  disabled={saving}
                  onClick={() => filePicker.current?.click()}
                >
                  {t('data.chooseFile')}
                </button>
                {!refreshing && (
                  <button
                    type="button"
                    className="button"
                    aria-expanded={pasting}
                    disabled={saving}
                    onClick={togglePasteInput}
                  >
                    {t('data.pasteTable')}
                  </button>
                )}
              </div>
              <input
                type="file"
                ref={filePicker}
                hidden
                aria-label={t(refreshing ? 'data.file' : 'data.importFile')}
                aria-describedby={formatsId}
                accept={
                  refreshing
                    ? workbookFileTypes
                    : `${workbookFileTypes},.json,.jsonl,.ndjson,application/json,application/x-ndjson`
                }
                disabled={saving}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void readFile(file);
                }}
              />
            </div>
            {pasting && (
              <div className="project-data-field project-data-paste">
                <label className="project-data-field">
                  {t('data.pastedText')}
                  <textarea
                    ref={pasteInput}
                    rows={4}
                    value={pastedText}
                    disabled={saving}
                    spellCheck={false}
                    onChange={(event) =>
                      updatePastedText(event.currentTarget.value)
                    }
                  />
                </label>
                <button
                  type="button"
                  className="button"
                  disabled={saving || !pastedText?.trim()}
                  onClick={previewPastedTable}
                >
                  {t('data.previewPastedTable')}
                </button>
              </div>
            )}
            {loading && (
              <p role="status" className="project-data-meta">
                {t('data.reading')}
              </p>
            )}
            {source && (
              <>
                <p className="project-data-meta">
                  {parsedDelimited
                    ? t('data.source', {
                        name: source.name,
                        encoding: parsedDelimited.encoding.toUpperCase(),
                      })
                    : source.name}
                </p>
                <div className="project-data-fields">
                  {!refreshing && (
                    <label className="project-data-field">
                      {t('data.name')}
                      <input
                        type="text"
                        value={title}
                        disabled={saving}
                        onChange={(event) => {
                          setTitle(event.currentTarget.value);
                          setIssue(null);
                        }}
                      />
                    </label>
                  )}
                  {source.kind === 'markdown' ? (
                    <p className="project-data-meta">
                      {t('data.markdownSnapshot')}
                    </p>
                  ) : source.kind === 'json' ? (
                    <label className="project-data-field">
                      {t('data.jsonPath')}
                      <select
                        value={source.tablePath}
                        disabled={saving}
                        onChange={(event) => {
                          setSource({
                            ...source,
                            tablePath: event.currentTarget.value,
                          });
                          resetMapping();
                        }}
                      >
                        {source.file.tables.map(({ path }) => (
                          <option key={path} value={path}>
                            {path || t('data.jsonRoot')}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label className="project-data-field">
                      {t(
                        source.kind === 'spreadsheet'
                          ? 'data.worksheet'
                          : 'data.delimiter',
                      )}
                      <select
                        value={
                          source.kind === 'spreadsheet'
                            ? source.worksheetId
                            : delimiter
                        }
                        disabled={saving}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          if (source.kind === 'spreadsheet')
                            setSource({ ...source, worksheetId: value });
                          else setDelimiter(value as Delimiter | 'auto');
                          resetMapping();
                        }}
                      >
                        {source.kind === 'spreadsheet'
                          ? source.workbook.worksheets.map(({ id, name }) => (
                              <option key={id} value={id}>
                                {name}
                              </option>
                            ))
                          : delimiterOptions.map(([id, label]) => (
                              <option key={id} value={id}>
                                {id === 'auto' &&
                                parsedDelimited &&
                                delimiter === 'auto'
                                  ? t('data.delimiter.detected', {
                                      delimiter: t(
                                        delimiterOptions.find(
                                          ([value]) =>
                                            value === parsedDelimited.delimiter,
                                        )![1],
                                      ),
                                    })
                                  : t(label)}
                              </option>
                            ))}
                      </select>
                    </label>
                  )}
                </div>
                {source.kind !== 'json' && source.kind !== 'markdown' && (
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={header}
                      disabled={saving}
                      onChange={(event) => {
                        setHeader(event.currentTarget.checked);
                        resetMapping();
                      }}
                    />
                    {t('data.header')}
                  </label>
                )}
                {source.kind === 'spreadsheet' && (
                  <p className="project-data-meta">
                    {t('data.spreadsheetValues')}
                  </p>
                )}
                {refreshing && !header && (
                  <p className="project-data-meta">
                    {t('data.refreshPosition')}
                  </p>
                )}
              </>
            )}
            {source?.kind === 'json' && jsonTable && (
              <>
                <fieldset
                  className="project-data-column-picker"
                  disabled={saving}
                >
                  <legend>{t('data.jsonColumns')}</legend>
                  <div className="project-data-column-list">
                    {jsonTable.fields.map(({ path, name }) => (
                      <label key={path} className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={!excludedJsonFields.has(path)}
                          onChange={(event) => {
                            const included = event.currentTarget.checked;
                            setExcludedJsonFields((current) => {
                              const next = new Set(current);
                              if (included) next.delete(path);
                              else next.add(path);
                              return next;
                            });
                            setIssue(null);
                          }}
                        />
                        <span>{name}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {!!jsonColumns.length && (
                  <DatasetTable
                    key={`${source.generation}:${source.tablePath}:${jsonColumns.map(({ index }) => index).join(',')}`}
                    locale={locale}
                    columns={jsonColumns.map(({ field }) => field)}
                    rowCount={jsonTable.rows.length}
                    cell={(row, column) =>
                      jsonTable.rows[row]?.[jsonColumns[column].index]
                    }
                    busy={saving}
                  />
                )}
              </>
            )}
            {source && preview && (
              <DatasetTable
                key={`${source.generation}:${source.kind === 'spreadsheet' ? source.worksheetId : delimiter}:${header}`}
                locale={locale}
                columns={preview.fields.map((field, index) => ({
                  ...field,
                  type:
                    refreshTarget?.fields[index]?.type ??
                    overrides[index] ??
                    field.type,
                }))}
                rowCount={preview.rows.length}
                cell={(row, column) => preview.rows[row]?.[column]}
                busy={saving}
                onTypeChange={
                  refreshing
                    ? undefined
                    : (index, type) => {
                        setOverrides((current) => ({
                          ...current,
                          [index]: type,
                        }));
                        setIssue(null);
                      }
                }
              />
            )}
          </>
        ) : selected ? (
          <>
            {datasetField}
            {selected.source.format === 'derived' &&
              typeof selected.source.sourceTitle === 'string' && (
                <p className="project-data-meta">
                  {t('data.transform.derivedFrom', {
                    name: selected.source.sourceTitle,
                  })}
                </p>
              )}
            {selected.source.format === 'derived' && rerunIssue && (
              <p className="project-data-meta">{t(rerunIssue)}</p>
            )}
            <DatasetTable
              key={selected.id}
              locale={locale}
              columns={selected.fields}
              rowCount={selected.rows.length}
              cell={(row, column) =>
                selected.rows[row]?.[selected.fields[column].id]
              }
              busy={saving}
              editing={{
                fields: selected.fields,
                cancelButton: cancelCellEdit,
                onEditingChange: setCellEditing,
                onSave: (rowIndex, fieldId, value) =>
                  changeDataset(
                    () =>
                      onEditCell({
                        datasetId: selected.id,
                        rowIndex,
                        fieldId,
                        value,
                      }),
                    false,
                  ),
              }}
            />
            <div className="project-data-remove">
              {removeId === selected.id ? (
                <>
                  <p>{t('data.removeQuestion', { title: selected.title })}</p>
                  <button
                    type="button"
                    className="button"
                    ref={cancelRemove}
                    disabled={savedActionsDisabled}
                    onClick={() => {
                      nextFocus.current = 'remove';
                      setRemoveId(null);
                      setIssue(null);
                    }}
                  >
                    {t('project.cancel')}
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={savedActionsDisabled}
                    onClick={() =>
                      void changeDataset(async () => {
                        const failure = await onRemove(selected.id);
                        if (failure) return failure;
                        nextFocus.current = 'saved';
                        setRemoveId(null);
                        setSelectedId('');
                        return null;
                      })
                    }
                  >
                    {t('data.confirmRemove')}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="button"
                    ref={exportButton}
                    disabled={savedActionsDisabled}
                    onClick={() => {
                      nextFocus.current = 'dataset';
                      switchMode({ kind: 'export' });
                    }}
                  >
                    {t('data.exportAction')}
                  </button>
                  {canRefreshDataset(selected) && (
                    <button
                      type="button"
                      className="button"
                      ref={refreshButton}
                      disabled={savedActionsDisabled}
                      onClick={() => {
                        nextFocus.current = 'file';
                        switchMode({ kind: 'refresh', target: selected });
                      }}
                    >
                      {t('data.refresh')}
                    </button>
                  )}
                  {selected.fields.some(({ type }) => type !== 'json') && (
                    <button
                      type="button"
                      className="button"
                      ref={transformButton}
                      disabled={savedActionsDisabled || !selected.rows.length}
                      onClick={() =>
                        switchMode({ kind: 'transform', target: selected })
                      }
                    >
                      {t('data.transform.action')}
                    </button>
                  )}
                  {savedTransform && rerunSource && (
                    <button
                      type="button"
                      className="button"
                      ref={rerunButton}
                      disabled={savedActionsDisabled}
                      onClick={() =>
                        switchMode({
                          kind: 'transform',
                          target: rerunSource,
                          rerun: {
                            snapshot: selected,
                            recipe: savedTransform.recipe,
                          },
                        })
                      }
                    >
                      {t('data.transform.rerun')}
                    </button>
                  )}
                  {savedTransform &&
                    mappingFields &&
                    recipeTargetDatasets(
                      datasets,
                      selected.id,
                      savedTransform.sourceDatasetId,
                    ).length > 0 && (
                      <button
                        type="button"
                        className="button"
                        ref={applyRecipeButton}
                        disabled={savedActionsDisabled}
                        onClick={() =>
                          switchMode({
                            kind: 'mapRecipe',
                            snapshot: selected,
                            original: rerunSource,
                            sourceId: savedTransform.sourceDatasetId,
                            recipe: savedTransform.recipe,
                            fields: mappingFields,
                          })
                        }
                      >
                        {t('data.transform.applyToDataset')}
                      </button>
                    )}
                  <button
                    type="button"
                    className="button"
                    ref={removeButton}
                    disabled={savedActionsDisabled}
                    onClick={() => {
                      setRemoveId(selected.id);
                      setIssue(null);
                    }}
                  >
                    {t('data.remove')}
                  </button>
                </>
              )}
            </div>
          </>
        ) : (
          <p>{t('data.noDatasets')}</p>
        )}
      </div>
      {displayedIssue && (
        <p className="error project-data-error" role="alert">
          {t(displayedIssue.key)}{' '}
          {displayedIssue.row !== undefined &&
          displayedIssue.column !== undefined
            ? t('data.error.position', {
                row: displayedIssue.row,
                column: displayedIssue.column,
              })
            : displayedIssue.row !== undefined
              ? t('data.error.row', { row: displayedIssue.row })
              : ''}
        </p>
      )}
      {saving && (
        <p className="project-data-working" role="status">
          {t('project.saving')}
        </p>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="button"
          disabled={savedActionsDisabled}
          onClick={close}
        >
          {t(refreshing ? 'project.cancel' : 'office.close')}
        </button>
        {mode.kind !== 'saved' && source && (
          <button
            type="button"
            className="button primary"
            disabled={
              saving ||
              !hasImportableRows ||
              (!refreshing && !title.trim()) ||
              !!refreshIssue
            }
            onClick={commitImport}
          >
            {t(refreshing ? 'data.refreshApply' : 'data.import')}
          </button>
        )}
      </div>
    </Dialog>
  );
}
