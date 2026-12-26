import { translate } from '@koxora/i18n';
import { SqlError } from '@koxora/editor-core';
export function schemaError(locale: string, error: unknown) {
  if (error instanceof SqlError) {
    if (error.reason === 'syntax')
      return error.line === undefined
        ? translate(locale, 'sql.diagram')
        : translate(locale, 'import.graph.syntax', { line: error.line });
    return translate(locale, `sql.${error.reason}`);
  }
  return translate(locale, 'sql.diagram');
}
