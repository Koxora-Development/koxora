import { presetColors } from './palette-presets';

export const overrideRoles = [
  'surface',
  'panel',
  'ink',
  'muted',
  'line',
  'accent',
  'primary',
  'canvas',
  'grid',
] as const;
export const editorRoles = [
  'editorBackground',
  'editorText',
  'editorKeyword',
  'editorSymbol',
  'editorComment',
  'editorCaret',
] as const;
const allRoles = [...overrideRoles, ...editorRoles] as const;
export type PaletteRole = (typeof allRoles)[number];
export type EditorRole = (typeof editorRoles)[number];
export type PaletteOverrides = Partial<Record<PaletteRole, string>>;

export interface PersonalPalette {
  version: 1;
  name: string;
  accent: string;
  surface: string;
  brightness: number;
  contrast: number;
  light?: PaletteOverrides;
  dark?: PaletteOverrides;
  radius?: number;
}

export const personalDefaults: PersonalPalette = {
  version: 1,
  name: '',
  accent: '#6551cb',
  surface: '#8896bd',
  brightness: 50,
  contrast: 50,
};

export const additionalPalettes = {
  forest: { ...personalDefaults, accent: '#277344', surface: '#83b57b' },
  rose: { ...personalDefaults, accent: '#b02f65', surface: '#e6849e' },
  slate: { ...personalDefaults, accent: '#396486', surface: '#71879c' },
};

// Catalog previews and downloaded JSON may list the same roles in a
// different order. Emit them in a stable order for comparison and storage.
function orderedColors(values: PaletteOverrides): PaletteOverrides {
  const result: PaletteOverrides = {};
  for (const role of allRoles)
    if (Object.hasOwn(values, role)) result[role] = values[role];
  return result;
}

export function readPersonalPalette(
  value: unknown,
): PersonalPalette | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const {
    version,
    name,
    accent,
    surface,
    brightness,
    contrast,
    light,
    dark,
    radius,
  } = value as Record<string, unknown>;
  const color = (v: unknown): v is string =>
    typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const overrides = (v: unknown): v is PaletteOverrides =>
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype ||
      Object.getPrototypeOf(v) === null) &&
    Object.entries(v).every(
      ([key, value]) => allRoles.some((role) => role === key) && color(value),
    );
  const percent = (v: unknown): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100;
  if (
    version !== 1 ||
    typeof name !== 'string' ||
    name.length > 40 ||
    !color(accent) ||
    !color(surface) ||
    !percent(brightness) ||
    !percent(contrast) ||
    (light !== undefined && !overrides(light)) ||
    (dark !== undefined && !overrides(dark)) ||
    (radius !== undefined && (!percent(radius) || radius > 12))
  )
    return;
  return {
    version,
    name: name.trim(),
    accent,
    surface,
    brightness,
    contrast,
    ...(light && { light: orderedColors(light) }),
    ...(dark && { dark: orderedColors(dark) }),
    ...(radius !== undefined && { radius }),
  };
}

function channels(hex: string) {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
}

function mix(from: string, to: string, amount: number) {
  const end = channels(to);
  return (
    '#' +
    channels(from)
      .map((start, i) =>
        Math.round(start + (end[i] - start) * amount)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Keep the system's light/dark choice. Tint surfaces within a bounded range
// and find the smallest adjustment that keeps text legible on all three.
function generatedColors(input: PersonalPalette, dark: boolean) {
  const { accent, surface: tint, brightness, contrast } = input;
  const paper = dark ? '#000000' : '#ffffff';
  const ink = dark ? '#ffffff' : '#000000';
  const base = mix('#808080', tint, 0.8);
  const surface = mix(
    paper,
    base,
    dark ? 0.07 + brightness * 0.0016 : 0.23 - brightness * 0.0016,
  );
  const muted = mix(surface, ink, 0.035 + contrast * 0.0004);
  const soft = mix(surface, accent, 0.115);
  const backgrounds = [surface, muted, soft];
  function legible(seed: string, minimum: number) {
    for (let i = 0; i < 32; i++) {
      const color = mix(seed, ink, i / 32);
      if (
        backgrounds.every(
          (background) => contrastRatio(color, background) >= minimum,
        ) &&
        contrastRatio(color, paper) >= minimum
      )
        return color;
    }
    return ink;
  }
  const action = legible(accent, 4.65 + contrast * 0.029);
  return {
    surface,
    'surface-muted': muted,
    ink: mix(ink, base, 0.18 - contrast * 0.0018),
    muted: legible(base, 4.6 + contrast * 0.04),
    line: mix(surface, ink, 0.22 + contrast * 0.0045),
    accent: action,
    'accent-soft': soft,
    cyan: legible(mix(tint, accent, 0.4), 4.6 + contrast * 0.015),
    primary: action,
    'primary-ink': paper,
  };
}

// Keep valid choices exact. Otherwise find the nearest usable shade on the
// way to a known safe endpoint, testing the actual rounded RGB values.
function adjust(seed: string, end: string, readable: (hex: string) => boolean) {
  if (readable(seed)) return seed;
  let low = 0,
    high = 1;
  for (let i = 0; i < 10; i++) {
    const middle = (low + high) / 2;
    if (readable(mix(seed, end, middle))) high = middle;
    else low = middle;
  }
  return mix(seed, end, high);
}

function resolve(input: PersonalPalette, dark: boolean, preset?: string) {
  const base =
    preset && Object.hasOwn(presetColors, preset)
      ? presetColors[preset as keyof typeof presetColors][dark ? 1 : 0]
      : generatedColors(input, dark);
  const chosen = dark ? input.dark : input.light;
  // Match the CSS fallbacks for pickers without overriding the browser's
  // existing color-mix or high-contrast rules for uncustomized roles.
  const canvasMix = (surface: string, panel: string) =>
    mix(surface, panel, 0.65);
  if (!chosen || !overrideRoles.some((role) => chosen[role])) {
    if (preset === 'classic') {
      return {
        colors: base,
        canvas: dark ? '#0b0e1a' : '#f4f5fb',
        grid: dark ? '#282e49' : '#cfd3e5',
      };
    }
    const canvas = canvasMix(base.surface, base['surface-muted']);
    if (preset === 'contrast')
      return { colors: base, canvas, grid: mix(canvas, base.ink, 0.6) };
    return { colors: base, canvas, grid: mix(canvas, base.accent, 0.42) };
  }
  const paper = dark ? '#000000' : '#ffffff';
  const ink = dark ? '#ffffff' : '#000000';
  const minimum = 4.5 + Math.max(0, input.contrast - 50) * 0.05;
  const readable = (hex: string) => contrastRatio(ink, hex) >= minimum;
  const background = (seed: string) => adjust(seed, paper, readable);
  const surface = background(chosen.surface ?? base.surface);
  const panel = adjust(
    chosen.panel ?? base['surface-muted'],
    paper,
    (hex) =>
      readable(hex) && (!!chosen.canvas || readable(canvasMix(surface, hex))),
  );
  const canvas = chosen.canvas
    ? background(chosen.canvas)
    : canvasMix(surface, panel);
  const soft = background(
    mix(surface, chosen.accent ?? (preset ? base.accent : input.accent), 0.115),
  );
  const backgrounds = [surface, panel, canvas, soft];
  const legible = (hex: string, threshold = minimum) =>
    backgrounds.every((bg) => contrastRatio(hex, bg) >= threshold);
  const foreground = (seed: string) => adjust(seed, ink, legible);
  const accent = foreground(chosen.accent ?? base.accent);
  const colors = {
    surface,
    'surface-muted': panel,
    ink: foreground(chosen.ink ?? base.ink),
    muted: foreground(chosen.muted ?? base.muted),
    line:
      chosen.line || chosen.surface || chosen.panel || chosen.canvas
        ? adjust(chosen.line ?? base.line, ink, (hex) => legible(hex, 3))
        : base.line,
    accent,
    'accent-soft': soft,
    cyan: foreground(base.cyan),
    // The data dialog also uses the primary button fill as a text color.
    primary: adjust(
      chosen.primary ?? (preset ? base.primary : accent),
      ink,
      (hex) => legible(hex) && contrastRatio(hex, paper) >= minimum,
    ),
    'primary-ink': paper,
  };
  const grid = chosen.grid
    ? adjust(chosen.grid, ink, (hex) => contrastRatio(hex, canvas) >= 3)
    : mix(canvas, accent, 0.42);
  return { colors, canvas, grid };
}

export function interfaceColors(input: PersonalPalette, dark: boolean) {
  return resolve(readPersonalPalette(input) ?? personalDefaults, dark).colors;
}

export function resolvedPalette(
  input: PersonalPalette,
  dark: boolean,
  preset?: string,
): Record<(typeof overrideRoles)[number], string> {
  const { colors, canvas, grid } = resolve(
    readPersonalPalette(input) ?? personalDefaults,
    dark,
    preset,
  );
  return {
    surface: colors.surface,
    panel: colors['surface-muted'],
    ink: colors.ink,
    muted: colors.muted,
    line: colors.line,
    accent: colors.accent,
    primary: colors.primary,
    canvas,
    grid,
  };
}

// Syntax tokens are painted both on the document background and on a
// highlighted line. A change here must never recolor the drawing canvas.
export function editorColors(
  design: PersonalPalette,
  dark: boolean,
  preset?: string,
) {
  const { colors, canvas } = resolve(design, dark, preset);
  const chosen = dark ? design.dark : design.light;
  const paper = dark ? '#000000' : '#ffffff';
  const ink = dark ? '#ffffff' : '#000000';
  const editorBackground = adjust(
    chosen?.editorBackground ?? canvas,
    paper,
    (value) => contrastRatio(ink, value) >= 5.2,
  );
  const active = mix(editorBackground, colors.accent, 0.06);
  const text = (value: string) =>
    adjust(
      value,
      ink,
      (color) =>
        contrastRatio(color, editorBackground) >= 4.5 &&
        contrastRatio(color, active) >= 4.5,
    );
  const editorText = text(chosen?.editorText ?? colors.ink);
  return {
    editorBackground,
    editorText,
    editorKeyword: text(chosen?.editorKeyword ?? colors.accent),
    editorSymbol: text(chosen?.editorSymbol ?? colors.cyan),
    editorComment: text(chosen?.editorComment ?? colors.muted),
    editorCaret: text(chosen?.editorCaret ?? editorText),
  };
}

export function presetDefaults(palette: string): PersonalPalette {
  return Object.hasOwn(additionalPalettes, palette)
    ? additionalPalettes[palette as keyof typeof additionalPalettes]
    : personalDefaults;
}

export function paletteVariables(
  palette: string,
  personal: PersonalPalette | undefined,
  dark: boolean,
): Record<string, string> {
  const preset =
    palette === 'custom' || palette === 'marketplace' ? undefined : palette;
  if (preset === 'classic' && !personal) return {};
  const design = readPersonalPalette(personal) ?? presetDefaults(palette);
  const { colors, canvas, grid } = resolve(design, dark, preset);
  const variables = Object.fromEntries(
    Object.entries(colors).map(([role, color]) => ['--design-' + role, color]),
  );
  const chosen = dark ? design.dark : design.light;
  if (
    chosen?.canvas ||
    (palette === 'classic' && !chosen?.surface && !chosen?.panel)
  )
    variables['--design-canvas'] = canvas;
  if (
    chosen?.grid ||
    (palette === 'classic' &&
      !chosen?.surface &&
      !chosen?.panel &&
      !chosen?.canvas &&
      !chosen?.accent)
  )
    variables['--design-grid'] = grid;
  if (chosen && editorRoles.some((role) => chosen[role])) {
    const syntax = editorColors(design, dark, preset);
    for (const role of editorRoles)
      variables['--design-' + role] = syntax[role];
  }
  if (design.radius !== undefined)
    variables['--design-radius'] = design.radius + 'px';
  return variables;
}
