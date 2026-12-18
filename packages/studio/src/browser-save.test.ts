import { expect, it } from 'vitest';
import { projectFilename } from './browser-save';

it('suggests a portable, bounded project name with one file extension', () => {
  expect(projectFilename(' Diagram Ω  ')).toBe('Diagram Ω.koxora');
  expect(projectFilename('Plan.KOXORA')).toBe('Plan.koxora');
  expect(projectFilename('NUL')).toBe('_NUL.koxora');
  expect(projectFilename(' .. ')).toBe('Koxora.koxora');
  expect(projectFilename('Work/Plan:Q3?')).toBe('Work-Plan-Q3-.koxora');
  expect(projectFilename('🧩'.repeat(120))).toBe('🧩'.repeat(45) + '.koxora');
});
