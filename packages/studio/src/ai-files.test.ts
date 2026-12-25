import { describe, expect, it } from 'vitest';
import { acceptedFiles, fileBytes, fileLabel, readChatFiles } from './ai-files';
import { aiError, feedbackText } from './ai-context';

describe('chat files', () => {
  const text = (name: string, content = 'abc') => new File([content], name);
  const read = (...files: File[]) => readChatFiles([], files, 'ollama');
  it('decodes UTF-8 once and checks binary signatures independently of reported MIME types', async () => {
    const jpg = new File([new Uint8Array([255, 216, 255, 1])], 'diagram.JPG', {
      type: 'text/plain',
    });
    const files = await read(text('Ziele.md', '\ufeffA → B\r\n'), jpg);
    expect(files).toEqual([
      { name: 'Ziele.md', mime: 'text/plain', data: 'A → B\r\n' },
      { name: 'diagram.JPG', mime: 'image/jpeg', data: '/9j/AQ==' },
    ]);
    if (typeof files === 'string') throw new Error(files);
    expect(files.map(fileBytes)).toEqual([9, 4]);
    expect(files.map(fileLabel)).toStrictEqual([
      { name: 'Ziele.md', icon: 'file' },
      { name: 'diagram.JPG', icon: 'picture' },
    ]);
    expect(await readChatFiles(files, [jpg], 'ollama')).toBe(
      'ai.filesDuplicate',
    );
    expect(
      await readChatFiles(
        files,
        [text('a.txt'), text('b.txt'), text('c.txt')],
        'ollama',
      ),
    ).toBe('ai.filesLimit');
  });
  it('rejects a whole invalid selection, including disguised binaries and unsafe labels', async () => {
    for (const file of [
      text('a.txt', '\0'),
      text('a.md', '   '),
      text('x.png'),
      text('x.zip'),
      text('x\u202e.md'),
      text('x:secret.txt'),
      text('../x.txt'),
      text('a'.repeat(252) + '.log'),
      new File([new Uint8Array([0xe3, 0xff])], 'broken.txt'),
    ])
      expect(await read(text('ok.md'), file)).toBe('ai.filesInvalid');
    expect(
      await read(text('a.csv', 'ö'.repeat(128 * 1024)), text('b.txt')),
    ).toBe('ai.filesLimit');
    expect(await read(text('a.png', 'a'.repeat(4 * 1024 * 1024 + 1)))).toBe(
      'ai.filesLimit',
    );
  });
  it('limits PDFs to the two supported provider protocols', async () => {
    for (const provider of [
      'ollama',
      'compatible',
      'openai',
      'anthropic',
    ] as const) {
      const files = await readChatFiles(
        [],
        [text('sample.pdf', '%PDF-1.6')],
        provider,
      );
      if (provider === 'ollama' || provider === 'compatible') {
        expect(acceptedFiles(provider)).not.toContain('.pdf');
        expect(files).toBe('ai.filesPdf');
      } else {
        expect(acceptedFiles(provider)).toContain('.pdf');
        expect(files).toEqual([
          { name: 'sample.pdf', mime: 'application/pdf', data: 'JVBERi0xLjY=' },
        ]);
      }
    }
  });
});

it('limits diagnostics to expected provider errors', () => {
  const text = (code: string) =>
    feedbackText(
      'en',
      aiError({ code, message: 'Local model not found', status: 404 }),
    );
  expect(text('notFound')).toContain('HTTP 404');
  expect(text('notFound')).toContain('Local model not found');
  for (const code of ['auth', 'network', 'timeout', '__proto__'])
    expect(text(code)).not.toContain('Local model not found');
  for (const code of [
    'truncated',
    'refused',
    'emptyReply',
    'reasoningLimit',
    'contextLimit',
    'incomplete',
    'streamFormat',
    'unsupportedTool',
    'sharePage',
  ]) {
    expect(aiError(code)).toBe('ai.' + code);
    expect(text(code)).not.toContain('Local model not found');
  }
  expect(aiError(new Error('Private error'))).toBe('ai.failed');
});
