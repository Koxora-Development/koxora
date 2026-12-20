import { renderStaticScene } from './svg-renderer';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  diagramTextLimit,
  buildScene,
  DiagramTextError,
  importDiagramText,
  exportDiagramText,
  type DiagramOutput,
  type DiagramInput,
} from '@koxora/editor-core';
import type { Page, Project } from '@koxora/project';
import './project-data.css';

const inputs: DiagramInput[] = ['mmd', 'md', 'dot'];
const outputs: DiagramOutput[] = [...inputs, 'json'];
const examples = {
  dot: 'digraph Studio {\n  A [label="Design"];\n  B [label="Release"];\n  A -> B;\n}',
  mmd: 'classDiagram\n  class Account {\n    -String name\n    +open()\n  }\n  Account <|-- SavingsAccount',
  md: '# Studio\n## UML\n### Class\n## Markdown',
};

type Props = { locale: string; onClose: () => void; busy: boolean } & (
  | {
      page: Page;
      onExport: (format: DiagramOutput, content: string) => Promise<boolean>;
    }
  | { page: null; onImport: (project: Project) => Promise<boolean> }
);

export function DiagramTextDialog(props: Props) {
  const { page, locale, onClose } = props;
  const t = (key: MessageKey, values?: Record<string, string>) =>
    translate(locale, key, values);
  const [format, setFormat] = useState<DiagramOutput>('mmd');
  const [input, setInput] = useState('');
  const filePicker = useRef<HTMLInputElement>(null);
  const graph = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  const locked = working || props.busy;
  const preview = useMemo(() => {
    if (!page) return null;
    try {
      return { text: exportDiagramText(page, format) };
    } catch (e) {
      return {
        error:
          e instanceof DiagramTextError ? e.code : ('unsupported' as const),
      };
    }
  }, [page, format]);
  const message =
    error ||
    (preview?.error
      ? t(`export.graph.${preview.error === 'size' ? 'size' : 'unsupported'}`)
      : '');
  useEffect(() => {
    if (page || !input.trim() || format === 'json') return;
    const timer = window.setTimeout(() => {
      try {
        const project = importDiagramText(
          input,
          format,
          name || translate(locale, 'project.untitled'),
          () => crypto.randomUUID(),
          new Date().toISOString(),
        );
        const scene = buildScene(project.documents[0].pages[0]);
        const { x, y, width, height } = scene.bounds!;
        if (!graph.current) return;
        graph.current.setAttribute(
          'viewBox',
          [x - 20, y - 20, width + 40, height + 40].join(' '),
        );
        graph.current.replaceChildren(renderStaticScene(scene, locale));
        setDraft(project);
      } catch (e) {
        setError(
          e instanceof DiagramTextError
            ? e.code === 'size'
              ? translate(locale, 'export.graph.size')
              : translate(locale, 'import.graph.syntax', {
                  line: new Intl.NumberFormat(locale).format(e.line),
                })
            : translate(locale, 'import.graph.fileError'),
        );
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [page, input, format, name, locale]);
  async function load(file: File) {
    if (pending.current) return;
    pending.current = true;
    setWorking(true);
    setError('');
    setDraft(null);
    setInput('');
    setName('');
    try {
      if (file.size > diagramTextLimit) throw new DiagramTextError('size');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      setDraft(null);
      setInput(text);
      setName(
        file.name
          .replace(/\.[^.]*$/, '')
          .replace(/[\p{Cc}\p{Cf}]/gu, '')
          .trim()
          .slice(0, 90),
      );
      setFormat(
        /\.(dot|gv)$/i.test(file.name) || text.trimStart().startsWith('digraph')
          ? 'dot'
          : /\.(md|markdown)$/i.test(file.name) ||
              text.trimStart().startsWith('#')
            ? 'md'
            : 'mmd',
      );
    } catch (e) {
      setError(
        t(
          e instanceof DiagramTextError
            ? 'export.graph.size'
            : 'import.graph.fileError',
        ),
      );
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }
  async function submit() {
    if (pending.current || locked) return;
    pending.current = true;
    setError('');
    setWorking(true);
    try {
      if (props.page) {
        if (preview?.text && (await props.onExport(format, preview.text)))
          onClose();
      } else if (draft) {
        if (await props.onImport(draft)) onClose();
        else setError(t('import.graph.preserve'));
      }
    } catch {
      setError(t(page ? 'export.graph.failed' : 'import.graph.preserve'));
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }
  function close() {
    if (!pending.current) onClose();
  }
  return (
    <Dialog
      title={t(page ? 'export.graph.title' : 'import.graph.title')}
      className="project-data-dialog diagram-export-dialog"
      onCancel={close}
    >
      <form
        className="diagram-export-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="project-data-body">
          <p className="project-data-meta">
            {t(page ? 'export.graph.description' : 'import.graph.description')}
          </p>
          <label className="project-data-field">
            {t('diagramExport.format')}
            <select
              value={format}
              disabled={locked}
              onChange={(event) => {
                const choice = (page ? outputs : inputs).find(
                  (value) => value === event.target.value,
                );
                if (choice) {
                  setDraft(null);
                  setFormat(choice);
                  setError('');
                }
              }}
            >
              {(page ? outputs : inputs).map((key) => (
                <option key={key} value={key}>
                  {t(
                    !page && key === 'mmd'
                      ? 'import.graph.mmd'
                      : `export.graph.${key}`,
                  )}
                </option>
              ))}
            </select>
          </label>
          {!page && (
            <div className="project-data-file-actions">
              <button
                type="button"
                className="button"
                disabled={locked}
                onClick={() => filePicker.current?.click()}
              >
                {t('data.chooseFile')}
              </button>
              {name && <bdi>{name}</bdi>}
              <input
                ref={filePicker}
                hidden
                aria-label={t('import.graph.file')}
                type="file"
                accept=".mmd,.mermaid,.md,.markdown,.dot,.gv"
                disabled={locked}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void load(file);
                }}
              />
            </div>
          )}
          <label className="project-data-field">
            {t(page ? 'export.graph.preview' : 'import.graph.source')}
            <textarea
              className="diagram-text-source"
              wrap="off"
              dir="ltr"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              value={page ? (preview?.text ?? '') : input}
              placeholder={
                !page && format !== 'json' ? examples[format] : undefined
              }
              readOnly={Boolean(page) || locked}
              onChange={(e) => {
                setDraft(null);
                setInput(e.target.value);
                setError('');
              }}
            />
          </label>
          {!page && (
            <svg
              ref={graph}
              aria-label={t('export.graph.preview')}
              role="img"
              className="diagram-text-preview"
              style={{ display: draft ? 'block' : 'none' }}
            />
          )}
        </div>
        {message && (
          <p role="alert" className="error project-data-error">
            {message}
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button"
            disabled={working}
            onClick={close}
          >
            {t('project.cancel')}
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={locked || (page ? !preview?.text : !draft)}
          >
            {t(page ? 'export.saveAs' : 'project.create')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
