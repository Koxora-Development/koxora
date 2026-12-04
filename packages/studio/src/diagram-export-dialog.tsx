import { useLayoutEffect, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Dialog } from '@koxora/ui';
import {
  DiagramExportError,
  diagramExportSize,
  type createDiagramExport,
  type DiagramExportPlan,
} from './diagram-export';
import './project-data.css';

export type DiagramExportSelection = Pick<
  Parameters<typeof createDiagramExport>[1],
  'format' | 'background' | 'scale'
>;

const formats = ['svg', 'png', 'jpeg'] as const;
const scales = [1, 2, 3] as const;
const alphaBackgrounds = ['transparent', 'page'] as const;
const jpegBackgrounds = ['page', 'white'] as const;

type DialogSelection = Pick<DiagramExportSelection, 'format' | 'scale'> & {
  alphaBackground: (typeof alphaBackgrounds)[number];
  jpegBackground: (typeof jpegBackgrounds)[number];
};

export function DiagramExportDialog({
  locale,
  plan,
  planError,
  onExport,
  onClose,
}: {
  locale: string;
  plan: DiagramExportPlan | null;
  planError: MessageKey | null;
  onExport: (selection: DiagramExportSelection) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const [selection, setSelection] = useState<DialogSelection>({
    format: 'svg',
    alphaBackground: 'transparent',
    jpegBackground: 'page',
    scale: 1,
  });
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState<MessageKey | null>(null);
  const submitting = useRef(false);
  const exportButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (feedback && !working) exportButton.current?.focus();
  }, [feedback, working]);
  const raster = selection.format !== 'svg';
  const jpeg = selection.format === 'jpeg';
  const scale = raster ? selection.scale : 1;
  const background = jpeg
    ? selection.jpegBackground
    : selection.alphaBackground;
  const backgrounds = jpeg ? jpegBackgrounds : alphaBackgrounds;
  let size: ReturnType<typeof diagramExportSize> | undefined;
  let issue = planError;
  if (plan) {
    try {
      size = diagramExportSize(plan, scale, selection.format);
    } catch (error) {
      issue =
        error instanceof DiagramExportError
          ? `diagramExport.error.${error.code}`
          : 'diagramExport.error.encoding';
    }
  }

  function change(patch: Partial<DialogSelection>) {
    setSelection((current) => ({ ...current, ...patch }));
    setFeedback(null);
  }

  function changeBackground(value: string) {
    if (jpeg) {
      const jpegBackground = jpegBackgrounds.find((item) => item === value);
      if (jpegBackground) change({ jpegBackground });
      return;
    }
    const alphaBackground = alphaBackgrounds.find((item) => item === value);
    if (alphaBackground) change({ alphaBackground });
  }

  async function exportImage() {
    if (!size || submitting.current) return;
    submitting.current = true;
    setWorking(true);
    setFeedback(null);
    try {
      if (await onExport({ format: selection.format, background, scale }))
        onClose();
      else setFeedback('export.cancelled');
    } catch (error) {
      setFeedback(
        error instanceof DiagramExportError
          ? `diagramExport.error.${error.code}`
          : 'diagramExport.error.save',
      );
    } finally {
      submitting.current = false;
      setWorking(false);
    }
  }
  function close() {
    if (!submitting.current) onClose();
  }

  const number = new Intl.NumberFormat(locale);
  const message = issue ?? feedback;

  return (
    <Dialog
      title={t('diagramExport.title')}
      className="project-data-dialog diagram-export-dialog"
      onCancel={close}
    >
      <form
        className="diagram-export-form"
        onSubmit={(event) => {
          event.preventDefault();
          void exportImage();
        }}
      >
        <div className="project-data-body">
          {plan && (
            <>
              <p className="diagram-export-page">{plan.title}</p>
              <div className="project-data-fields">
                <label className="project-data-field">
                  {t('diagramExport.format')}
                  <select
                    value={selection.format}
                    onChange={(event) => {
                      const format = formats.find(
                        (item) => item === event.currentTarget.value,
                      );
                      if (format) change({ format });
                    }}
                    disabled={working}
                  >
                    {formats.map((format) => (
                      <option key={format} value={format}>
                        {t(`diagramExport.format.${format}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="project-data-field">
                  {t('diagramExport.background')}
                  <select
                    value={background}
                    onChange={(event) =>
                      changeBackground(event.currentTarget.value)
                    }
                    disabled={working}
                  >
                    {backgrounds.map((background) => (
                      <option key={background} value={background}>
                        {t(`diagramExport.background.${background}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {raster && (
                  <label className="project-data-field">
                    {t('diagramExport.scale')}
                    <select
                      value={selection.scale}
                      onChange={(event) => {
                        const scale = scales.find(
                          (item) => item === Number(event.currentTarget.value),
                        );
                        if (scale) change({ scale });
                      }}
                      disabled={working}
                    >
                      {scales.map((scale) => (
                        <option key={scale} value={scale}>
                          {t('diagramExport.scaleOption', { scale })}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {size && (
                <p className="project-data-meta" aria-live="polite">
                  {t('diagramExport.dimensions', {
                    width: number.format(size.width),
                    height: number.format(size.height),
                  })}
                </p>
              )}
              {plan.warnings.length > 0 && (
                <ul className="diagram-export-warnings">
                  {plan.warnings.map((warning) => (
                    <li key={warning}>
                      {t(`diagramExport.warning.${warning}`)}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {message && (
            <p
              className={message === 'export.cancelled' ? undefined : 'error'}
              role={message === 'export.cancelled' ? 'status' : 'alert'}
            >
              {t(message)}
            </p>
          )}
          {working && <p role="status">{t('diagramExport.working')}</p>}
        </div>
        <div className="dialog-actions">
          <button
            type="button"
            className="button"
            onClick={close}
            disabled={working}
          >
            {t(plan ? 'project.cancel' : 'office.close')}
          </button>
          {plan && (
            <button
              type="submit"
              className="button primary"
              ref={exportButton}
              disabled={working || !size}
            >
              {t('diagramExport.confirm')}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
