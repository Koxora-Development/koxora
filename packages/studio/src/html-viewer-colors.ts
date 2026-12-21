import {
  additionalPalettes,
  interfaceColors,
  readPersonalPalette,
  type PersonalPalette,
} from './interface-colors';
import type { InterfacePalette } from './preferences';

export type HtmlViewerStyle = {
  palette: InterfacePalette;
  dark: boolean;
  personal?: PersonalPalette;
};

// Only the resolved colours belong in a shared document. Keep the original
// light viewer as the default, independent of the Studio window theme.
const palettes = {
  classic: [
    ['#f3f5f8', '#ffffff', '#20233d', '#4a5167', '#d5dbe6', '#21499f'],
    ['#0b0e1a', '#101323', '#f3f4ff', '#a1a7be', '#282d46', '#b59aff'],
  ],
  lagoon: [
    ['#e8f4f4', '#fcffff', '#12363e', '#3c6068', '#b6d2d6', '#006358'],
    ['#15323b', '#0e2028', '#edfffa', '#adcfce', '#385a62', '#6ae9c8'],
  ],
  amber: [
    ['#f9f0e5', '#fffcf7', '#39231e', '#704e43', '#ddc8b6', '#8d3909'],
    ['#382827', '#251b1b', '#fff7ec', '#e0bfae', '#654840', '#ffc47d'],
  ],
  contrast: [
    ['#f2f4ff', '#ffffff', '#000000', '#232431', '#292b37', '#0025a2'],
    ['#151515', '#000000', '#ffffff', '#ebebeb', '#e7e7e7', '#ffed62'],
  ],
} as const;

export function htmlViewerColors(
  { palette, dark, personal }: HtmlViewerStyle = {
    palette: 'classic',
    dark: false,
  },
) {
  const design =
    palette === 'custom' || palette === 'marketplace'
      ? readPersonalPalette(personal)
      : Object.hasOwn(additionalPalettes, palette)
        ? additionalPalettes[palette as keyof typeof additionalPalettes]
        : undefined;
  if (design) {
    const colors = interfaceColors(design, dark);
    return {
      background: colors['surface-muted'],
      surface: colors.surface,
      ink: colors.ink,
      muted: colors.muted,
      line: colors.line,
      accent: colors.accent,
    };
  }
  const styles = Object.hasOwn(palettes, palette)
    ? palettes[palette as keyof typeof palettes]
    : palettes.classic;
  const [background, surface, ink, muted, line, accent] = styles[dark ? 1 : 0];
  return { background, surface, ink, muted, line, accent };
}
