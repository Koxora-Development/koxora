import { translate } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import type { SentFile } from './ai-context';
import { fileBytes, fileLabel, type ChatFile } from './ai-files';

export function ChatPrompt({
  text,
  sentFiles,
}: {
  text: string;
  sentFiles?: SentFile[];
}) {
  return (
    <p className="ai-prompt" dir="auto">
      {text}
      {sentFiles?.length ? (
        <span className="ai-sent-files" role="list">
          {sentFiles.map(({ name, icon }) => (
            <span key={name} role="listitem">
              <Icon name={icon} />
              <bdi>{name}</bdi>
            </span>
          ))}
        </span>
      ) : null}
    </p>
  );
}

export function AiFileList({
  files,
  locale,
  target,
  onRemove,
  busy,
}: {
  files: ChatFile[];
  locale: string;
  target: string;
  onRemove: (file: ChatFile) => void;
  busy: boolean;
}) {
  if (!files.length) return null;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (
    <section
      className="ai-files"
      aria-label={translate(locale, 'ai.filesTo', { target })}
    >
      {files.map((file) => {
        const remove = translate(locale, 'ai.filesRemove', { name: file.name });
        const size = fileBytes(file);
        const label = (
          <>
            <Icon name={fileLabel(file).icon} />
            <bdi>{file.name}</bdi>
            <small>
              {size < 1024 ? size + ' B' : number.format(size / 1024) + ' KiB'}
            </small>
          </>
        );
        return (
          <div key={file.name} className="ai-file">
            <details>
              <summary>{label}</summary>
              {file.mime === 'text/plain' ? (
                <pre dir="auto">{file.data}</pre>
              ) : (
                <small>{file.mime}</small>
              )}
            </details>
            <button
              type="button"
              className="office-tool-button"
              disabled={busy}
              title={remove}
              aria-label={remove}
              onClick={() => onRemove(file)}
            >
              <Icon name="close" />
            </button>
          </div>
        );
      })}
      <p>{translate(locale, 'ai.filesPrivacy')}</p>
    </section>
  );
}
