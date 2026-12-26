import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { translate } from '@koxora/i18n';
import { native } from './native-core';
import { editingShortcut } from './shortcuts';

const keywords =
  /(\b(?:sequenceDiagram|participant|actor|classDiagram|stateDiagram-v2|flowchart|digraph|graph|erDiagram|direction|class|gantt|section|title|dateFormat|after|milestone|PK|FK|UK|LR|TD|TB)\b|"[^"\n]*"|(?:[<|.>*-]{2,}|[{}#]))/g;
const jsonToken =
  /("(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi;
function syntax(line: string, json: boolean) {
  if (line.trimStart().startsWith('%%')) return <i>{line}</i>;
  // Bound highlighting independently of validation. All tokens remain text nodes.
  if (line.length > 512) return line;
  if (json)
    return line.split(jsonToken).map((token, i, parts) =>
      i % 2 ? (
        <span
          key={i}
          className={
            token.startsWith('"')
              ? parts[i + 1]?.trimStart().startsWith(':')
                ? 'source-keyword'
                : 'source-symbol'
              : 'source-literal'
          }
        >
          {token}
        </span>
      ) : (
        token
      ),
    );
  return line.split(keywords).map((token, i) =>
    i % 2 ? (
      <span
        key={i}
        className={/^\w/.test(token) ? 'source-keyword' : 'source-symbol'}
      >
        {token}
      </span>
    ) : (
      token
    ),
  );
}

export function DiagramSourceField({
  locale,
  text,
  json = false,
  invalid = false,
  onBlur,
  revealId,
  revealRequest,
  onComposing,
  field,
  invalidLine,
  locked,
  onChange,
}: {
  locale: string;
  text: string;
  json?: boolean;
  invalid?: boolean;
  onBlur?: () => void;
  revealId?: string;
  revealRequest?: number;
  onComposing?: (active: boolean, value: string) => void;
  field: RefObject<HTMLTextAreaElement | null>;
  invalidLine?: number;
  locked: boolean;
  onChange: (text: string) => void;
}) {
  const linuxDesktop = Boolean(
    native && navigator.platform.startsWith('Linux'),
  );
  const lines = useMemo(() => text.split('\n'), [text]);
  const [focused, setFocused] = useState(false);
  const gutter = useRef<HTMLDivElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(1);
  const [visible, setVisible] = useState({ start: 0, end: 70 });
  useLayoutEffect(() => {
    const input = field.current!;
    function sync() {
      const height = parseFloat(getComputedStyle(input).lineHeight);
      if (!height) return;
      const start = Math.max(0, Math.floor(input.scrollTop / height) - 5);
      const end = start + Math.ceil(input.clientHeight / height) + 12;
      if (gutter.current)
        gutter.current.style.transform =
          'translateY(' + -input.scrollTop + 'px)';
      if (mirror.current)
        mirror.current.style.transform =
          'translate(' + -input.scrollLeft + 'px,' + -input.scrollTop + 'px)';
      setVisible((previous) =>
        previous.start === start && previous.end === end
          ? previous
          : { start, end },
      );
    }
    const observer = new ResizeObserver(sync);
    observer.observe(input);
    input.addEventListener('scroll', sync);
    sync();
    return () => {
      observer.disconnect();
      input.removeEventListener('scroll', sync);
    };
  }, [field]);
  // On blur the page encoder restores two-space indentation. Only direct
  // entries of the page arrays are selectable, never a nested port ID.
  const target = useMemo(
    () => (revealId ? lines.indexOf('      "id": "' + revealId + '",') : -1),
    [lines, revealId],
  );
  useLayoutEffect(() => {
    const input = field.current!;
    if (target < 0 || document.activeElement === input) return;
    const height = parseFloat(getComputedStyle(input).lineHeight);
    input.scrollTo(0, Math.max(0, target - 2) * height);
  }, [field, target, revealId, revealRequest]);
  const highlighted = focused || target < 0 ? active : target + 1;
  const selected = lines.slice(visible.start, visible.end);
  const offset = { paddingTop: 'calc(0.8em + ' + visible.start + 'lh)' };
  const mark = (line: number) =>
    line === invalidLine
      ? 'source-error'
      : line === highlighted
        ? 'source-active'
        : undefined;
  return (
    <div dir="ltr" className="source-code">
      <div aria-hidden="true" className="source-gutter">
        <div ref={gutter} style={offset}>
          {selected.map((_, i) => (
            <div className={mark(i + visible.start + 1)} key={i}>
              {i + visible.start + 1}
            </div>
          ))}
        </div>
      </div>
      <div className="source-lines">
        <div
          aria-hidden="true"
          ref={mirror}
          className="source-mirror"
          style={offset}
        >
          {selected.map((line, i) => (
            <div className={mark(i + visible.start + 1)} key={i}>
              {syntax(line, json) || ' '}
            </div>
          ))}
        </div>
        <textarea
          data-linux-desktop={linuxDesktop || undefined}
          wrap="off"
          ref={field}
          aria-label={translate(
            locale,
            json ? 'source.pageCode' : 'import.graph.source',
          )}
          aria-invalid={invalid || Boolean(invalidLine)}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          onCompositionStart={(event) =>
            onComposing?.(true, event.currentTarget.value)
          }
          onCompositionEnd={(event) =>
            onComposing?.(false, event.currentTarget.value)
          }
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={text}
          readOnly={locked}
          onKeyDown={(event) => {
            // WebKitGTK exposes the field's native undo stack but omits
            // the Ctrl+Z binding in the embedded Linux window. Keep this
            // local to the text field, including incomplete source drafts.
            if (
              locked ||
              !linuxDesktop ||
              event.defaultPrevented ||
              !event.ctrlKey
            )
              return;
            const action = editingShortcut(event.nativeEvent);
            if (action !== 'undo' && action !== 'redo') return;
            event.preventDefault();
            if (document.queryCommandEnabled(action))
              document.execCommand(action);
          }}
          onSelect={(event) =>
            setActive(
              text.slice(0, event.currentTarget.selectionStart).split('\n')
                .length,
            )
          }
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  );
}
