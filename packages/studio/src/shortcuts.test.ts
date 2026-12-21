import { expect, it } from 'vitest';
import {
  editingShortcut,
  helpShortcut,
  isMacPlatform,
  shortcutKey,
} from './shortcuts';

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

it('uses physical keys for Cyrillic commands without remapping Latin layouts', () => {
  const undo = { ...ordinary, ctrlKey: true, key: 'я', code: 'KeyZ' };
  expect(editingShortcut(undo)).toBe('undo');
  expect(editingShortcut({ ...undo, shiftKey: true, key: 'Я' })).toBe('redo');
  expect(editingShortcut({ ...undo, ctrlKey: false })).toBeNull();
  expect(editingShortcut({ ...undo, isComposing: true })).toBeNull();
  expect(editingShortcut({ ...undo, altKey: true })).toBeNull();
  expect(editingShortcut({ ...undo, key: 'y' })).toBe('redo');
  expect(editingShortcut({ ...undo, key: 'Dead' })).toBeNull();
  expect(editingShortcut({ ...undo, key: 'ф', code: 'KeyA' })).toBe(
    'selectAll',
  );
  expect(shortcutKey({ key: 'і', code: 'KeyS' })).toBe('s');
  expect(shortcutKey({ key: 'з', code: 'KeyP' })).toBe('p');
  expect(shortcutKey({ key: 'б', code: 'Comma' })).toBe(',');
  expect(shortcutKey({ key: 'я' })).toBe('я');
});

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
