import { describe, expect, it } from 'vitest';
import {
  datasetExpressionFieldReference,
  DatasetExpressionError,
  formatDatasetExpression,
  MAX_DATASET_EXPRESSION_LENGTH,
  MAX_DATASET_EXPRESSION_TOKENS,
  parseDatasetExpression,
  type DatasetExpressionOperator,
  type DatasetExpressionToken,
} from './dataset-transform-expression';

const fields = [
  { id: 'quantity', name: 'Quantity', position: 1 },
  { id: 'price', name: 'Unit price', position: 3 },
  { id: 'discount', name: 'Discount', position: 4 },
  { id: 'duplicate-first', name: 'Amount', position: 5 },
  { id: 'duplicate-second', name: 'Amount', position: 7 },
  { id: 'with-brackets', name: 'Charge [EUR]', position: 9 },
];

const field = (fieldId: string): DatasetExpressionToken => ({
  kind: 'field',
  fieldId,
});
const constant = (value: string): DatasetExpressionToken => ({
  kind: 'constant',
  value,
});
const operator = (
  value: DatasetExpressionOperator,
): DatasetExpressionToken => ({ kind: 'operator', operator: value });

describe('dataset arithmetic expressions', () => {
  it('resolves names and respects precedence, grouping and left-to-right order', () => {
    expect(
      parseDatasetExpression(
        '[Quantity] * [Unit price] × (1 − [Discount]) + 3 / 2 ÷ 4',
        fields,
      ),
    ).toEqual([
      field('quantity'),
      field('price'),
      operator('multiply'),
      constant('1'),
      field('discount'),
      operator('subtract'),
      operator('multiply'),
      constant('3'),
      constant('2'),
      operator('divide'),
      constant('4'),
      operator('divide'),
      operator('add'),
    ]);
  });

  it('accepts localized decimals, signed exponents and unary signs', () => {
    expect(
      parseDatasetExpression('-(1,5 + +,25e−1) + −[Quantity]', fields),
    ).toEqual([
      constant('1,5'),
      constant(',25e-1'),
      operator('add'),
      operator('negate'),
      field('quantity'),
      operator('negate'),
      operator('add'),
    ]);
    expect(parseDatasetExpression('1E+3 - --.5', [])).toEqual([
      constant('1E+3'),
      constant('.5'),
      operator('negate'),
      operator('negate'),
      operator('subtract'),
    ]);
  });

  it('uses original column positions for duplicates and escapes closing brackets', () => {
    expect(datasetExpressionFieldReference(fields[4], fields)).toBe('$7');
    expect(datasetExpressionFieldReference(fields[5], fields)).toBe(
      '[Charge [EUR]]]',
    );
    expect(parseDatasetExpression('[Charge [EUR]]] - $7', fields)).toEqual([
      field('with-brackets'),
      field('duplicate-second'),
      operator('subtract'),
    ]);
    for (const missing of ['[Amount]', '[amount]', '[Missing]', '$2', '$90']) {
      expect(() => parseDatasetExpression(missing, fields)).toThrow(
        new DatasetExpressionError('expressionColumn'),
      );
    }
  });

  it('renders from IDs against the current columns and preserves explicit grouping', () => {
    const tokens = parseDatasetExpression(
      '[Quantity] * ([Unit price] * (1 - [Discount])) + $7 - (4 + 3)',
      fields,
    );
    const reordered = [
      { ...fields[4], position: 2 },
      { ...fields[3], position: 3 },
      { ...fields[0], name: 'Units on hand', position: 6 },
      { ...fields[1], name: 'Rate', position: 8 },
      { ...fields[2], position: 9 },
    ];
    const display = formatDatasetExpression(tokens, reordered);
    expect(display).toBe(
      '[Units on hand] × ([Rate] × (1 − [Discount])) + $2 − (4 + 3)',
    );
    expect(parseDatasetExpression(display, reordered)).toEqual(tokens);
    expect(formatDatasetExpression(tokens, reordered.slice(0, -1))).toContain(
      '1 − ?',
    );
  });

  it('uses positional references for field names that are unsuitable for a compact formula', () => {
    for (const name of ['Long'.repeat(50), '\u0001Value', ' ']) {
      const unusual = [{ id: 'other', name, position: 8 }];
      expect(datasetExpressionFieldReference(unusual[0], unusual)).toBe('$8');
      expect(parseDatasetExpression('$8', unusual)).toEqual([field('other')]);
    }
  });

  it.each([
    '',
    '()',
    '1 +',
    '(2 + 3',
    '2 3',
    '2^3',
    '2e',
    '[Quantity',
    '?',
    'SUM(1)',
  ])('rejects malformed or unsupported syntax in %s', (input) => {
    expect(() => parseDatasetExpression(input, fields)).toThrow(
      new DatasetExpressionError('expressionSyntax'),
    );
  });

  it.each([
    '01',
    '1.',
    '1e1000',
    '1e-1000',
    '0.1234567890123456',
    '9007199254740992',
  ])(
    'rejects the unsupported numeric literal %s using the dataset number policy',
    (input) => {
      expect(() => parseDatasetExpression(input, fields)).toThrow(
        new DatasetExpressionError('constantValue'),
      );
    },
  );

  it('bounds text length, parentheses, signs and emitted tokens', () => {
    for (const input of [
      `1${' '.repeat(MAX_DATASET_EXPRESSION_LENGTH)}`,
      `${'('.repeat(65)}1${')'.repeat(65)}`,
      `${'+'.repeat(MAX_DATASET_EXPRESSION_TOKENS + 1)}1`,
      Array.from({ length: 65 }, () => '1').join('+'),
    ]) {
      expect(() => parseDatasetExpression(input, fields)).toThrow(
        new DatasetExpressionError('expressionLimit'),
      );
    }
    const signedValue = `${'−'.repeat(MAX_DATASET_EXPRESSION_TOKENS - 1)}1`;
    const tokens = parseDatasetExpression(signedValue, []);
    expect(tokens).toHaveLength(MAX_DATASET_EXPRESSION_TOKENS);
    expect(formatDatasetExpression(tokens, [])).toBe(signedValue);
  });
});
