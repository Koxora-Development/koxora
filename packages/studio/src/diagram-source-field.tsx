import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { translate } from '@koxora/i18n';
import type { DiagramSource } from '@koxora/editor-core';

const keywords =
  /(\b(?:classDiagram|stateDiagram-v2|flowchart|digraph|graph|erDiagram|direction|class|gantt|section|title|dateFormat|after|milestone|PK|FK|UK|LR|TD|TB)\b|"[^"\n]*"|(?:[<|.>*-]{2,}|[{}#]))/g;
function syntax(line: string) {
  if (line.trimStart().startsWith('%%')) return <i>{line}</i>;
  // Bound highlighting independently of validation. All tokens remain text nodes.
  if (line.length > 512) return line;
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
  source,
  field,
  invalidLine,
  locked,
  onChange,
}: {
  locale: string;
  source: DiagramSource;
  field: RefObject<HTMLTextAreaElement | null>;
  invalidLine?: number;
  locked: boolean;
  onChange: (text: string) => void;
}) {
  const lines = source.text.split('\n');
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
  const selected = lines.slice(visible.start, visible.end);
  const offset = { paddingTop: 'calc(0.8em + ' + visible.start + 'lh)' };
  const mark = (line: number) =>
    line === invalidLine
      ? 'source-error'
      : line === active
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
              {syntax(line) || ' '}
            </div>
          ))}
        </div>
        <textarea
          wrap="off"
          ref={field}
          aria-label={translate(locale, 'import.graph.source')}
          aria-invalid={Boolean(invalidLine)}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={source.text}
          readOnly={locked}
          onSelect={(event) =>
            setActive(
              source.text
                .slice(0, event.currentTarget.selectionStart)
                .split('\n').length,
            )
          }
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  );
}
