export const sqlLimit = 128 * 1024;
type Column = { name: string; type: string; nullable: boolean };
type Reference = { columns: string[]; table: string; target: string[] };
export type SqlTable = {
  name: string;
  columns: Column[];
  primary: string[];
  unique: string[][];
  references: Reference[];
};
type Failure = 'limit' | 'syntax' | 'key' | 'reference' | 'diagram';
export class SqlError extends Error {
  constructor(
    public readonly reason: Failure,
    public readonly line?: number,
  ) {
    super(reason);
  }
}
export function requireSql(
  condition: unknown,
  reason: Failure,
): asserts condition {
  if (!condition) throw new SqlError(reason);
}
const types = new Set([
  'SMALLINT',
  'INTEGER',
  'BIGINT',
  'TEXT',
  'BOOLEAN',
  'DATE',
  'TIMESTAMP',
  'REAL',
  'BLOB',
]);
const namePattern = /^[\p{L}\p{M}\p{N}_ -]{1,63}$/u;
const typePattern =
  /^(?:(?:VAR)?CHAR\(([1-9]\d{0,4})\)|(?:NUMERIC|DECIMAL)\(([1-9]\d?),(0|[1-9]\d?)\))$/;
function validType(type: string) {
  if (types.has(type)) return true;
  const found = typePattern.exec(type);
  if (!found || found[0] !== type) return false;
  return found[1]
    ? Number(found[1]) <= 65535
    : Number(found[2]) <= 38 && Number(found[3]) <= Number(found[2]);
}
function nameIsValid(name: string) {
  return name.trim() === name && namePattern.test(name);
}
const signature = (columns: string[]) => JSON.stringify(columns);

export function checkSchema(tables: SqlTable[]) {
  requireSql(tables.length > 0 && tables.length <= 24, 'limit');
  const lookup = new Map(tables.map((t) => [t.name, t]));
  requireSql(lookup.size === tables.length, 'key');
  const pairs = new Map<string, number>();
  let count = 0;
  for (const t of tables) {
    requireSql(nameIsValid(t.name), 'syntax');
    requireSql(
      t.columns.length > 0 && t.columns.length <= 19 && t.unique.length <= 19,
      'limit',
    );
    const columns = new Map(t.columns.map((c) => [c.name, c]));
    requireSql(columns.size === t.columns.length, 'key');
    for (const c of t.columns)
      requireSql(nameIsValid(c.name) && validType(c.type), 'syntax');
    const keys = t.primary.length ? [t.primary, ...t.unique] : t.unique;
    requireSql(new Set(keys.map(signature)).size === keys.length, 'key');
    for (const key of keys) {
      requireSql(
        key.length &&
          new Set(key).size === key.length &&
          key.every((k) => columns.has(k)),
        'key',
      );
    }
    for (const key of t.primary) requireSql(!columns.get(key)!.nullable, 'key');
    const seen = new Set<string>();
    for (const ref of t.references) {
      const pair = signature([t.name, ref.table].sort());
      const links = (pairs.get(pair) ?? 0) + 1;
      requireSql(++count <= 48 && links <= 8, 'limit');
      pairs.set(pair, links);
      const target = lookup.get(ref.table);
      requireSql(
        target &&
          target !== t &&
          ref.columns.length > 0 &&
          ref.columns.length === ref.target.length &&
          new Set(ref.columns).size === ref.columns.length,
        'reference',
      );
      const identity = JSON.stringify([ref.columns, ref.table, ref.target]);
      requireSql(!seen.has(identity), 'reference');
      seen.add(identity);
      requireSql(
        [target.primary, ...target.unique].some(
          (key) => signature(key) === signature(ref.target),
        ),
        'reference',
      );
      ref.columns.forEach((name, index) => {
        const local = columns.get(name),
          remote = target.columns.find((c) => c.name === ref.target[index]);
        requireSql(local && remote && remote.type === local.type, 'reference');
      });
    }
  }
}

export function parseSql(input: string): SqlTable[] {
  requireSql(
    input.length <= sqlLimit &&
      new TextEncoder().encode(input).length <= sqlLimit,
    'limit',
  );
  const tokens: { value: string; line: number }[] = [];
  // A sticky scanner has no skip-ahead path. Reject every unknown character.
  const scan =
    /\s+|--[^\r\n]*|"[^"\r\n]*"|[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[(),;]/uy;
  let index = 0,
    line = 1;
  while (index < input.length) {
    const value = scan.exec(input)?.[0];
    if (!value) throw new SqlError('syntax', line);
    index += value.length;
    if (/^\s/u.test(value)) line += value.split(/\r\n?|\n/u).length - 1;
    else if (!value.startsWith('--')) tokens.push({ value, line });
    requireSql(tokens.length <= 32768, 'limit');
  }
  let at = 0;
  const fail = (reason: Failure = 'syntax', atToken = at): never => {
    throw new SqlError(reason, tokens[atToken]?.line ?? line);
  };
  const read = () => tokens[at++]?.value ?? fail();
  const take = (value: string) => {
    if (tokens[at]?.value.toUpperCase() !== value) return false;
    at++;
    return true;
  };
  const need = (value: string) => {
    if (!take(value)) fail();
  };
  function identifier() {
    const token = read();
    if (token.startsWith('"')) {
      const value = token.slice(1, -1);
      if (!nameIsValid(value)) fail('syntax', at - 1);
      return value;
    }
    if (
      !/^[a-zA-Z_]\w{0,62}$/.test(token) ||
      /^(CREATE|TABLE|PRIMARY|FOREIGN|UNIQUE|CHECK|DEFAULT|NULL|KEY|CONSTRAINT|REFERENCES|NOT|AS|SELECT|DROP|INSERT|DELETE|UPDATE|ALTER|INDEX|FROM|WHERE)$/i.test(
        token,
      )
    )
      fail('syntax', at - 1);
    return token.toLowerCase();
  }
  function names() {
    need('(');
    const list = [identifier()];
    while (take(',')) list.push(identifier());
    need(')');
    return list;
  }
  function dataType() {
    const start = at;
    let value = read().toUpperCase();
    if (value === 'INT') value = 'INTEGER';
    if (['CHAR', 'VARCHAR', 'DECIMAL', 'NUMERIC'].includes(value)) {
      need('(');
      const size = read();
      const scale =
        value === 'CHAR' || value === 'VARCHAR'
          ? ''
          : (need(','), ',' + read());
      need(')');
      value += '(' + size + scale + ')';
    }
    if (!validType(value)) fail('syntax', start);
    return value;
  }
  const tables: SqlTable[] = [];
  while (at < tokens.length) {
    need('CREATE');
    need('TABLE');
    const table: SqlTable = {
      name: identifier(),
      columns: [],
      primary: [],
      unique: [],
      references: [],
    };
    tables.push(table);
    requireSql(tables.length <= 24, 'limit');
    const nullable = new Set<string>();
    function primary(key: string[]) {
      if (table.primary.length) fail('key');
      table.primary = key;
    }
    function reference(columns: string[]) {
      table.references.push({ columns, table: identifier(), target: names() });
    }
    need('(');
    do {
      if (take('PRIMARY')) {
        need('KEY');
        primary(names());
      } else if (take('UNIQUE')) table.unique.push(names());
      else if (take('FOREIGN')) {
        need('KEY');
        const key = names();
        need('REFERENCES');
        reference(key);
      } else {
        const column: Column = {
          name: identifier(),
          type: dataType(),
          nullable: true,
        };
        table.columns.push(column);
        requireSql(table.columns.length <= 19, 'limit');
        let explicit = false;
        while (at < tokens.length) {
          if (take('NOT')) {
            need('NULL');
            if (explicit) fail('syntax', at - 1);
            explicit = true;
            column.nullable = false;
          } else if (take('NULL')) {
            if (explicit) fail('syntax', at - 1);
            explicit = true;
            nullable.add(column.name);
          } else if (take('PRIMARY')) {
            need('KEY');
            primary([column.name]);
          } else if (take('UNIQUE')) table.unique.push([column.name]);
          else if (take('REFERENCES')) reference([column.name]);
          else break;
        }
      }
    } while (take(','));
    need(')');
    need(';');
    for (const c of table.columns)
      if (table.primary.includes(c.name)) {
        if (nullable.has(c.name)) fail('key');
        c.nullable = false;
      }
  }
  if (!tables.length) fail();
  checkSchema(tables);
  return tables;
}

export function sqlText(tables: SqlTable[]) {
  checkSchema(tables);
  const quote = (name: string) => '"' + name + '"';
  const list = (columns: string[]) => '(' + columns.map(quote).join(', ') + ')';
  const text = tables
    .map((t) => {
      const lines = t.columns.map(
        (c) => quote(c.name) + ' ' + c.type + (c.nullable ? '' : ' NOT NULL'),
      );
      if (t.primary.length) lines.push('PRIMARY KEY ' + list(t.primary));
      for (const key of t.unique) lines.push('UNIQUE ' + list(key));
      for (const ref of t.references)
        lines.push(
          'FOREIGN KEY ' +
            list(ref.columns) +
            ' REFERENCES ' +
            quote(ref.table) +
            ' ' +
            list(ref.target),
        );
      return (
        'CREATE TABLE ' +
        quote(t.name) +
        ' (\n  ' +
        lines.join(',\n  ') +
        '\n);\n'
      );
    })
    .join('\n');
  requireSql(new TextEncoder().encode(text).length <= sqlLimit, 'limit');
  // The normalized output can be longer than the original shorthand.
  // Never offer a download that this reader cannot consume.
  parseSql(text);
  return text;
}
