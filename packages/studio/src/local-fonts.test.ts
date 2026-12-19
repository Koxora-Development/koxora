import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fontStack, FONT_FAMILIES, readAppearance } from '@koxora/editor-core';
import {
  isFontFamily,
  isRichText,
  fromPlainText,
  sha256,
  BUNDLED_FONT_KEYS,
} from '@koxora/project';
import { fontFormat, readFontFile } from './local-fonts';
import {
  fromTextDocument,
  textSchema,
  toTextDocument,
} from './rich-text-schema';

const assets = 'apps/studio-web/public';
const sample = () =>
  new Uint8Array(readFileSync(`${assets}/fonts/nunito-latin-400-normal.woff2`));

it('ships the two matching local WOFF2 subsets and OFL notices for each bundled family', () => {
  expect(BUNDLED_FONT_KEYS).toHaveLength(17);
  const css = readFileSync('packages/studio/src/bundled-fonts.css', 'utf8');
  expect(css).not.toContain('https://');
  for (const key of BUNDLED_FONT_KEYS) {
    for (const subset of ['latin', 'latin-ext']) {
      const file = `${key}-${subset}-400-normal.woff2`;
      const buffer = new Uint8Array(readFileSync(`${assets}/fonts/${file}`))
        .buffer;
      expect(fontFormat(buffer)).toBe('woff2');
      expect(css).toContain(`/fonts/${file}`);
    }
    const family = fontStack(key).split(',')[0].replaceAll('"', '');
    expect(css).toContain(`font-family: '${family}'`);
    expect(
      readFileSync(`${assets}/licenses/font-${key}.txt`, 'utf8'),
    ).toContain('SIL OPEN FONT LICENSE Version 1.1');
  }
});

it('derives only a portable digest from the font and sanitizes the local label', async () => {
  const bytes = sample();
  const face = await readFontFile(new File([bytes], 'Sample Name.woff2'));
  expect(face.name).toBe('Sample Name');
  expect(face.id).toBe(`koxora-font-${await sha256(bytes)}`);
  const second = await readFontFile(
    new File([bytes], 'Safe\u202E<script>{:};.WOFF2'),
  );
  expect(second.id).toBe(face.id);
  expect(second.name).toBe('Safescript');
  expect(fontStack(face.id)).toBe(`"${face.id}", ${FONT_FAMILIES.sans}`);
  expect(readAppearance({ fontFamily: face.id }).fontFamily).toBe(face.id);
  const rich = fromPlainText('Portable');
  rich.paragraphs[0].runs[0].style.fontFamily = face.id;
  expect(isRichText(rich)).toBe(true);
  expect(fromTextDocument(toTextDocument(rich))).toEqual(rich);
  const rule = textSchema.marks.fontFamily.spec.parseDOM![0];
  expect('style' in rule && rule.getAttrs?.(fontStack(face.id))).toEqual({
    value: face.id,
  });
});

it.each([
  '__proto__',
  'constructor',
  'koxora-font-bad',
  'https://invalid.example/a.woff2',
  'koxora-font-' + 'a'.repeat(65),
  'koxora-font-' + 'A'.repeat(64),
  'koxora-font-' + 'a'.repeat(64) + '";background:url(x)',
])('rejects untrusted font styles: %s', (key) => {
  expect(isFontFamily(key)).toBe(false);
  expect(readAppearance({ fontFamily: key }).fontFamily).toBe('sans');
  expect(fontStack(key)).toBe(FONT_FAMILIES.sans);
  const rich = fromPlainText('Safe');
  Object.assign(rich.paragraphs[0].runs[0].style, { fontFamily: key });
  expect(isRichText(rich)).toBe(false);
});

it('rejects wrong extensions, oversized, malformed or excessive compressed files before decoding', async () => {
  const huge = sample();
  new DataView(huge.buffer).setUint32(16, 16 * 1024 * 1024 + 1);
  const oversizedTable = sample();
  oversizedTable.set([0, 0x90, 0x80, 0x80, 0x00], 48);
  for (const file of [
    new File([sample()], 'bad.ttf'),
    new File([sample()], 'bad.woff2.txt'),
    new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'large.woff2'),
    new File([sample().slice(0, 50)], 'short.woff2'),
    new File([huge], 'huge.woff2'),
    new File([oversizedTable], 'oversized-table.woff2'),
    new File(['<html>'], 'bad.woff'),
  ]) {
    await expect(readFontFile(file)).rejects.toMatchObject({
      reason: 'invalid',
    });
  }
});

it('bounds SFNT and WOFF directory offsets before native decoding', () => {
  const bytes = new ArrayBuffer(80);
  const view = new DataView(bytes);
  view.setUint16(4, 1);
  view.setUint32(20, 28);
  view.setUint32(24, 52);
  view.setUint32(0, 0x00010000);
  expect(fontFormat(bytes)).toBe('ttf');
  view.setUint32(0, 0x4f54544f);
  expect(fontFormat(bytes)).toBe('otf');
  view.setUint32(20, 29);
  expect(fontFormat(bytes)).toBeUndefined();
  view.setUint32(0, 0x774f4646);
  view.setUint32(4, 0x00010000);
  view.setUint32(8, 80);
  view.setUint16(12, 1);
  view.setUint32(16, 68);
  view.setUint32(48, 64);
  view.setUint32(52, 16);
  view.setUint32(56, 40);
  expect(fontFormat(bytes)).toBe('woff');
  view.setUint32(56, 0xffffffff);
  expect(fontFormat(bytes)).toBeUndefined();
});
