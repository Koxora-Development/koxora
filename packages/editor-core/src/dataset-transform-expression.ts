import type {
  DatasetArithmeticOperator,
  DatasetCalculationOperand,
} from './dataset-transform';
import { DelimitedDataError, parseDatasetCellInput } from './delimited-data';

export type DatasetExpressionOperator = DatasetArithmeticOperator | 'negate';
export type DatasetExpressionToken =
  | DatasetCalculationOperand
  | { kind: 'operator'; operator: DatasetExpressionOperator };

export interface DatasetExpressionField {
  id: string;
  name: string;
  position: number;
}

export const MAX_DATASET_EXPRESSION_TOKENS = 128;
export const MAX_DATASET_EXPRESSION_LENGTH = 16_384;

const maxParenthesisDepth = 64;
const maxReadableNameLength = 96;
const numericField = { type: 'number', nullable: false } as const;

export class DatasetExpressionError extends Error {
  constructor(
    public readonly code:
      | 'expressionSyntax'
      | 'expressionColumn'
      | 'expressionLimit'
      | 'constantValue',
  ) {
    super(code);
  }
}

export function datasetExpressionFieldReference(
  field: DatasetExpressionField,
  fields: readonly DatasetExpressionField[],
): string {
  const { name, position } = field;
  const canUseName =
    name.trim().length > 0 &&
    name.length <= maxReadableNameLength &&
    !Array.from(name).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || (code >= 127 && code <= 159);
    }) &&
    fields.filter((candidate) => candidate.name === name).length === 1;
  return canUseName ? `[${name.replaceAll(']', ']]')}]` : `$${position}`;
}

export function parseDatasetExpression(
  input: string,
  fields: readonly DatasetExpressionField[],
): DatasetExpressionToken[] {
  if (input.length > MAX_DATASET_EXPRESSION_LENGTH)
    throw new DatasetExpressionError('expressionLimit');

  const tokens: DatasetExpressionToken[] = [];
  const literalPattern = /(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+\-−]?\d+)?/iy;
  const positionPattern = /[1-9]\d*/y;
  let offset = 0;

  function peek(): string {
    while (offset < input.length && /\s/u.test(input[offset])) offset++;
    return input[offset] ?? '';
  }

  function emit(token: DatasetExpressionToken) {
    if (tokens.length === MAX_DATASET_EXPRESSION_TOKENS)
      throw new DatasetExpressionError('expressionLimit');
    tokens.push(token);
  }

  function emitField(matching: readonly DatasetExpressionField[]) {
    if (matching.length !== 1)
      throw new DatasetExpressionError('expressionColumn');
    emit({ kind: 'field', fieldId: matching[0].id });
  }

  function readName(): string {
    let name = '';
    offset++;
    while (offset < input.length) {
      const end = input.indexOf(']', offset);
      if (end === -1) break;
      name += input.slice(offset, end);
      offset = end + 1;
      if (input[offset] !== ']') return name;
      name += ']';
      offset++;
    }
    throw new DatasetExpressionError('expressionSyntax');
  }

  function primary(depth: number) {
    const character = peek();
    if (character === '(') {
      if (depth >= maxParenthesisDepth)
        throw new DatasetExpressionError('expressionLimit');
      offset++;
      sum(depth + 1);
      if (peek() !== ')') throw new DatasetExpressionError('expressionSyntax');
      offset++;
      return;
    }
    if (character === '[') {
      const name = readName();
      emitField(fields.filter((field) => field.name === name));
      return;
    }
    if (character === '$') {
      positionPattern.lastIndex = ++offset;
      const match = positionPattern.exec(input);
      if (!match) throw new DatasetExpressionError('expressionSyntax');
      offset = positionPattern.lastIndex;
      const position = Number(match[0]);
      emitField(fields.filter((field) => field.position === position));
      return;
    }

    literalPattern.lastIndex = offset;
    const literal = literalPattern.exec(input);
    if (!literal) throw new DatasetExpressionError('expressionSyntax');
    offset = literalPattern.lastIndex;
    const value = literal[0].replace('−', '-');
    try {
      parseDatasetCellInput(numericField, value);
    } catch (error) {
      if (error instanceof DelimitedDataError)
        throw new DatasetExpressionError('constantValue');
      throw error;
    }
    emit({ kind: 'constant', value });
  }

  function signed(depth: number) {
    let negations = 0;
    let signs = 0;
    for (
      let character = peek();
      character === '+' || character === '-' || character === '−';
      character = peek()
    ) {
      if (++signs > MAX_DATASET_EXPRESSION_TOKENS)
        throw new DatasetExpressionError('expressionLimit');
      if (character !== '+') negations++;
      offset++;
    }
    primary(depth);
    for (let index = 0; index < negations; index++)
      emit({ kind: 'operator', operator: 'negate' });
  }

  function product(depth: number) {
    signed(depth);
    for (
      let character = peek();
      character === '*' ||
      character === '×' ||
      character === '/' ||
      character === '÷';
      character = peek()
    ) {
      offset++;
      signed(depth);
      const operator =
        character === '*' || character === '×' ? 'multiply' : 'divide';
      emit({ kind: 'operator', operator });
    }
  }

  function sum(depth: number) {
    product(depth);
    for (
      let character = peek();
      character === '+' || character === '-' || character === '−';
      character = peek()
    ) {
      offset++;
      product(depth);
      emit({
        kind: 'operator',
        operator: character === '+' ? 'add' : 'subtract',
      });
    }
  }

  sum(0);
  if (peek()) throw new DatasetExpressionError('expressionSyntax');
  return tokens;
}

const binaryOperators = {
  add: { symbol: '+', precedence: 1 },
  subtract: { symbol: '−', precedence: 1 },
  multiply: { symbol: '×', precedence: 2 },
  divide: { symbol: '÷', precedence: 2 },
} satisfies Record<
  DatasetArithmeticOperator,
  { symbol: string; precedence: number }
>;

export function formatDatasetExpression(
  tokens: readonly DatasetExpressionToken[],
  fields: readonly DatasetExpressionField[],
): string {
  if (tokens.length > MAX_DATASET_EXPRESSION_TOKENS) return '?';
  const stack: { text: string; precedence: number }[] = [];

  for (const token of tokens) {
    switch (token.kind) {
      case 'constant':
        stack.push({ text: token.value, precedence: 4 });
        break;
      case 'field': {
        const field = fields.find(({ id }) => id === token.fieldId);
        const text = field
          ? datasetExpressionFieldReference(field, fields)
          : '?';
        stack.push({ text, precedence: 4 });
        break;
      }
      case 'operator': {
        const right = stack.pop();
        if (!right) return '?';
        if (token.operator === 'negate') {
          const text = right.precedence < 3 ? `(${right.text})` : right.text;
          stack.push({ text: `−${text}`, precedence: 3 });
          break;
        }
        const left = stack.pop();
        if (!left) return '?';
        const { symbol, precedence } = binaryOperators[token.operator];
        const leftText =
          left.precedence < precedence ? `(${left.text})` : left.text;
        const rightText =
          right.precedence <= precedence ? `(${right.text})` : right.text;
        stack.push({ text: `${leftText} ${symbol} ${rightText}`, precedence });
        break;
      }
    }
  }
  return stack.length === 1 ? stack[0].text : '?';
}
