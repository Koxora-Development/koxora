import { expect, it } from 'vitest';
import { editingShortcut, helpShortcut, isMacPlatform } from './shortcuts';

const ordinary = {
  key: 'z',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  isComposing: false,
};

it.each([
  ['a', 'selectAll'],
  ['C', 'copy'],
  ['v', 'paste'],
  ['d', 'duplicate'],
  ['Z', 'undo'],
  ['y', 'redo'],
])(
  'resolves %s with Ctrl or Cmd and leaves other combinations alone',
  (key, action) => {
    for (const modifier of ['ctrlKey', 'metaKey']) {
      const event = { ...ordinary, [modifier]: true, key };
      expect(editingShortcut(event)).toBe(action);
      expect(editingShortcut({ ...event, shiftKey: true })).toBe(
        action === 'undo' ? 'redo' : null,
      );
      expect(editingShortcut({ ...event, altKey: true })).toBeNull();
      expect(editingShortcut({ ...event, isComposing: true })).toBeNull();
    }
    expect(editingShortcut({ ...ordinary, key })).toBeNull();
    expect(
      editingShortcut({ ...ordinary, key, ctrlKey: true, metaKey: true }),
    ).toBeNull();
  },
);

it('reserves plain F1 for Studio and preserves modified and composing keys', () => {
  const f1 = { ...ordinary, key: 'F1' };
  expect(helpShortcut(f1 as KeyboardEvent)).toBe(true);
  for (const modifier of [
    'ctrlKey',
    'metaKey',
    'altKey',
    'shiftKey',
    'isComposing',
  ])
    expect(helpShortcut({ ...f1, [modifier]: true } as KeyboardEvent)).toBe(
      false,
    );
  expect(isMacPlatform('MacIntel')).toBe(true);
  expect(isMacPlatform('Linux x86_64')).toBe(false);
});
