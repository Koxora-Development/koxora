export interface PersonalPalette {
  version: 1;
  name: string;
  accent: string;
  surface: string;
  brightness: number;
  contrast: number;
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

export function readPersonalPalette(
  value: unknown,
): PersonalPalette | undefined {
  if (!value || typeof value !== 'object') return;
  const { version, name, accent, surface, brightness, contrast } =
    value as Record<string, unknown>;
  const color = (v: unknown): v is string =>
    typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const percent = (v: unknown): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100;
  if (
    version !== 1 ||
    typeof name !== 'string' ||
    name.length > 40 ||
    !color(accent) ||
    !color(surface) ||
    !percent(brightness) ||
    !percent(contrast)
  )
    return;
  return { version, name: name.trim(), accent, surface, brightness, contrast };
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
export function interfaceColors(input: PersonalPalette, dark: boolean) {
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

export function paletteVariables(
  palette: string,
  personal: PersonalPalette | undefined,
  dark: boolean,
) {
  const design =
    palette === 'custom' || palette === 'marketplace'
      ? (personal ?? personalDefaults)
      : Object.hasOwn(additionalPalettes, palette)
        ? additionalPalettes[palette as keyof typeof additionalPalettes]
        : undefined;
  if (!design) return {};
  return Object.fromEntries(
    Object.entries(interfaceColors(design, dark)).map(([role, color]) => [
      '--design-' + role,
      color,
    ]),
  );
}
