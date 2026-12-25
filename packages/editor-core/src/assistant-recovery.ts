type Row = Record<string, unknown>;

// Some models mix SVG attribute syntax into JSON. Only repair the exact
// malformed object key outside strings. Never edit a quoted label or infer
// missing content at the end of a truncated answer.
export function repairStyleKeys(text: string) {
  let quoted = false,
    start = 0,
    output = '';
  for (let i = 0; i < text.length; i++) {
    if (quoted && text[i] === '\\') {
      i++;
    } else if (text[i] === '"') {
      let previous = i - 1;
      while (previous >= 0 && /\s/.test(text[previous])) previous--;
      if (
        !quoted &&
        text.startsWith('"style={', i) &&
        (text[previous] === ',' || text[previous] === '{')
      ) {
        output += text.slice(start, i) + '"style":{';
        start = i + '"style={'.length;
        i = start - 1;
      } else quoted = !quoted;
    }
  }
  return output + text.slice(start);
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid assistant diagram');
}

// Work only on freshly parsed rows. A dashed rectangle represents a frame.
// Studio supports dashed connections but only solid shape outlines. Put the
// frames behind the devices and keep all other styles for strict validation.
function adaptDash(item: Row, frame: boolean) {
  const style = item.style as Row | undefined;
  if (!style || !Object.hasOwn(style, 'strokeDasharray')) return false;
  const pattern = style.strokeDasharray;
  check(typeof pattern === 'string' && /^[1-9]\d?, ?[1-9]\d?$/.test(pattern));
  if (frame) {
    check(item.kind === 'rectangle');
    if (!Object.hasOwn(style, 'labelPosition')) style.labelPosition = 'above';
  } else {
    check(!Object.hasOwn(item, 'lineStyle'));
    item.lineStyle = 'dashed';
  }
  delete style.strokeDasharray;
  return true;
}

// The diagram operation already appends a page. Merge only an exact,
// same-title blank-page preamble, never an arbitrary batch of edits.
// The caller always requires review and still compiles the entire diagram
// through assistantPlans, including all alias, field and geometry checks.
export function reviewDiagram(
  actions: Row[],
  active: string,
  repaired: boolean,
) {
  const diagram = actions[actions.length - 1];
  const preamble = actions.length === 2 ? actions[0] : undefined;
  if (
    actions.length > 2 ||
    diagram.op !== 'diagram' ||
    diagram.format !== 'json' ||
    (preamble &&
      (preamble.op !== 'newPage' || preamble.title !== diagram.title))
  ) {
    check(!repaired);
    return null;
  }
  if (preamble) {
    check(
      Object.keys(preamble).every((key) =>
        ['op', 'title', 'page'].includes(key),
      ),
    );
    check((preamble.page ?? active) === (diagram.page ?? active));
    check(preamble.page !== null);
  }
  let changed = repaired || !!preamble || !Object.hasOwn(diagram, 'page');
  check(Array.isArray(diagram.shapes) && Array.isArray(diagram.connections));
  const frames: Row[] = [];
  const devices = diagram.shapes.filter((item: Row) => {
    if (!adaptDash(item, true)) return true;
    frames.push(item);
    return false;
  });
  if (frames.length) {
    // Within a layer Studio paints connections first. Keep background frames
    // below those links, without accepting any undeclared layer references.
    const { layers } = diagram;
    check(Array.isArray(layers) && layers.length === 1);
    const [base] = layers;
    check(typeof base.id === 'string' && !Object.hasOwn(base, 'parent'));
    const items = [...diagram.shapes, ...diagram.connections];
    check(items.every((item) => item.layer === base.id));
    const background = { id: 'frames', title: 'Frames' };
    diagram.layers = [background, base];
    for (const item of frames) item.layer = background.id;
    diagram.shapes = [...frames, ...devices];
    changed = true;
  }
  for (const edge of diagram.connections) {
    if (adaptDash(edge, false)) changed = true;
  }
  if (!changed) return null;
  if (!Object.hasOwn(diagram, 'page')) diagram.page = active;
  check(diagram.page === active);
  return diagram;
}
