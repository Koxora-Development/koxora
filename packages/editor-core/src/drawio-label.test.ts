import { describe, expect, it } from 'vitest';
import { isRichText, plainText } from '@koxora/project';
import { appendCaption, drawioLabel, drawioFont } from './drawio-label';
import { DrawioError } from './drawio-source';
import { DrawioStyle } from './drawio-style';

function convert(input: string) {
  const losses = new Set<string>();
  const result = drawioLabel(input, true, 'left', losses);
  if (result.richText) {
    expect(isRichText(result.richText)).toBe(true);
    expect(plainText(result.richText)).toBe(result.text);
  }
  return { ...result, losses: [...losses] };
}

describe('draw.io labels', () => {
  it.each([
    ['Plan<div>Build</div>', 'Plan\nBuild'],
    ['<div>Plan</div> <div>Build</div>', 'Plan\nBuild'],
    ['<p>Plan</p>\n  <p>Build</p>\n', 'Plan\nBuild'],
    ['<div>Before</div><div><br></div><div>After</div>', 'Before\n\nAfter'],
    ['<p>Før</p><p></p><p>بعد</p>', 'Før\n\nبعد'],
    ['A<br/>B<br />C<br><br>D', 'A\nB\nC\n\nD'],
    ['1 &lt; 2 &amp; 3 &gt; 2 · &#x1f680;', '1 < 2 & 3 > 2 · 🚀'],
    ['&lt;b&gt;Plan&lt;/b&gt;&amp;lt;', '<b>Plan</b>&lt;'],
    ['A < 7\r\nB', 'A < 7\nB'],
  ])('keeps the plain text of %s', (source, text) => {
    expect(convert(source)).toEqual({ text, losses: [] });
  });
  it('restores surrounding styles and alignment after nested tags', () => {
    const result = convert(
      '<div align="right"><b>LAN <i>10</i> G</b> <u>bit</u></div><div>次</div>',
    );
    expect(result.losses).toEqual([]);
    expect(result.richText?.paragraphs).toEqual([
      {
        align: 'right',
        runs: [
          { text: 'LAN ', style: { fontWeight: 700 } },
          { text: '10', style: { fontWeight: 700, fontStyle: 'italic' } },
          { text: ' G', style: { fontWeight: 700 } },
          { text: ' ', style: {} },
          { text: 'bit', style: { textDecoration: 'underline' } },
        ],
      },
      { align: 'left', runs: [{ text: '次', style: {} }] },
    ]);
  });
  it('maps font names, color and pixel sizes to portable tokens only', () => {
    const source =
      '<font face="Times New Roman" color="#f07">A</font><span style="font-family: JetBrains Mono; font-size: 15.5px; color: rgb(10, 52, 200); font-weight: 700">B</span>';
    const result = convert(source);
    expect(result.losses).toEqual([]);
    expect(result.richText?.paragraphs[0].runs).toEqual([
      { text: 'A', style: { fontFamily: 'times', textColor: '#ff0077' } },
      {
        text: 'B',
        style: {
          fontFamily: 'jetbrains-mono',
          fontSize: 15.5,
          textColor: '#0a34c8',
          fontWeight: 700,
        },
      },
    ]);
    expect(drawioFont('Arial', new Set())).toBe('arial');
  });
  it('keeps plain and formatted connector captions in order', () => {
    const a = appendCaption({ text: 'Main' }, convert('<b>Extra</b>'), 'left');
    const label = appendCaption(a, { text: 'Other' }, 'left');
    expect(label.text).toBe('Main\nExtra\nOther');
    expect(plainText(label.richText!)).toBe(label.text);
    expect(label.richText!.paragraphs[1].runs[0].style).toEqual({
      fontWeight: 700,
    });
  });
  it.each([
    '<script>secret</script>',
    '<span hidden>secret</span>',
    '<style>secret</style>',
    '<details><summary>Open me</summary>secret</details>',
    '<dialog>secret</dialog>',
    '<div style="filter:opacity(0)">secret</div>',
    '<span style="display:none">secret</span>',
    '<span style=visibility:hidden>secret</span>',
    '<div style="opac&#105;ty: 0">secret</div>',
    '<span style="color:transparent">secret</span>',
    '<span style="color:rgba(0,0,0,0)">secret</span>',
    '<span style="color:rgb(255 255 255 / 0%)">secret</span>',
    '<span style="color:#ff000000 !important">secret</span>',
    '<font color="#0000">secret</font>',
    '<span style="font:0px Arial">secret</span>',
    '<b style="font-size:0px">secret</b>',
    '<span title="> hidden>secret</span>',
    '<svg><text>secret</text></svg>',
  ])('never exposes suppressed content in %s', (label) => {
    expect(convert(label)).toMatchObject({ text: '', losses: ['hiddenLabel'] });
  });
  it.each([
    'background-color: transparent; color: rgb(0,0,0)',
    'font-size:0.9em',
    'display:inline',
    'opacity:1',
    'color:rgba(255,0,0,0.5)',
  ])('retains visible content for %s', (style) => {
    expect(convert('<span style="' + style + '">OK</span>')).toMatchObject({
      text: 'OK',
      losses: ['html'],
    });
  });
  it('does not store markup, event handlers, remote fonts or URLs', () => {
    const result = convert(
      '<img title="> hidden" src="https://example.invalid/x"><a href="javascript:alert(1)"><span onclick="hidden()" style="font-family:url(bad); color:var(--x); font-size:123px">Label</span></a>',
    );
    expect(result).toEqual({ text: 'Label', losses: ['html', 'fontFamily'] });
    expect(drawioLabel('<b>literal</b>', false, 'center', new Set())).toEqual({
      text: '<b>literal</b>',
    });
  });
  it('respects native and import budgets', () => {
    expect(() =>
      new DrawioStyle('noLabel=1;html=1').text('a'.repeat(16385)),
    ).toThrow(DrawioError);
    expect(new DrawioStyle('fontColor=#00000000').text('private')).toEqual({
      text: '',
    });
    expect(convert('<b>'.repeat(32) + 'a' + '</b>'.repeat(32)).text).toBe('a');
    expect(convert('a'.repeat(4096)).text).toHaveLength(4096);
    for (const input of [
      '<i>'.repeat(33),
      '<br>'.repeat(1025),
      'a'.repeat(4097),
      'a'.repeat(16385),
    ])
      expect(() => convert(input)).toThrow(DrawioError);
    expect(() =>
      appendCaption({ text: 'x'.repeat(4095) }, { text: 'y' }, 'center'),
    ).toThrow(DrawioError);
  });
});
