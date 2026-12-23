// Some models return a literal tool protocol in message.content. It uses
// XML-like delimiters but is not an XML document. No DOM, DTD, external
// entities, dynamic dispatch or provider-supplied code is involved.
export function hasToolCalls(answer: string) {
  return /^[\t ]*<tool_call>/m.test(answer.trimStart());
}

function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid Studio tool call');
}

const entities: Record<string, string> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
};

function parameter(
  key: string,
  raw: string,
  readJson: (value: string) => unknown,
) {
  // Decode exactly once, after finding boundaries. Keep labels and source
  // literal, even if they look like numbers, booleans or JSON.
  const text = raw.replace(
    /&(lt|gt|amp|quot|apos);/g,
    (_, name: string) => entities[name],
  );
  if (key === 'text' || key === 'label') {
    // Some models put both delimiters on their own lines.
    const block = /^\r?\n([\s\S]*?)\r?\n$/u.exec(text);
    return block ? block[1] : text;
  }
  const value = text.trim();
  switch (key) {
    case 'x':
    case 'y':
    case 'dx':
    case 'dy':
    case 'row':
    case 'column': {
      const number = readJson(value);
      check(typeof number === 'number');
      return number;
    }
    case 'documents':
    case 'layers':
    case 'shapes':
    case 'connections': {
      const array = readJson(value);
      check(Array.isArray(array));
      return array;
    }
    default:
      return value;
  }
}

// Sticky matches must consume the entire reply in order. Never pick an
// executable subset out of prose, a quoted example or a broken batch.
export function readToolCalls(
  input: string,
  readJson: (value: string) => unknown,
  maxActions: number,
) {
  const open = /<tool_call>\s*<function=([A-Za-z]{1,32})>\s*/y;
  const argument = /<parameter=([A-Za-z]{1,32})>([^<]*)<\/parameter>\s*/y;
  const close = /<\/function>\s*<\/tool_call>\s*/y;
  const actions: Record<string, unknown>[] = [];
  let at = 0;
  while (at < input.length) {
    check(actions.length < maxActions);
    open.lastIndex = at;
    const start = open.exec(input);
    check(start);
    at = open.lastIndex;
    const values = new Map<string, unknown>();
    if (start[1] !== 'tool') values.set('op', start[1]);
    while (input.startsWith('<parameter=', at)) {
      argument.lastIndex = at;
      const match = argument.exec(input);
      check(match);
      const key = match[1] === 'action' ? 'op' : match[1];
      check(!values.has(key) && values.size < 8);
      values.set(key, parameter(key, match[2], readJson));
      at = argument.lastIndex;
    }
    close.lastIndex = at;
    check(close.test(input));
    at = close.lastIndex;
    // The generic wrapper carries an action. A direct Studio tool call
    // has just its name and still needs to match the live tool allowlist.
    if (start[1] === 'tool' && values.size === 1 && values.has('name'))
      values.set('op', 'tool');
    check(values.has('op'));
    actions.push(Object.fromEntries(values));
  }
  return actions;
}
