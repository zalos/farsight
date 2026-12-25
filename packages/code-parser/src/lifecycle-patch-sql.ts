/** Read a dynamic SET list only when its column order and driver values share one patch. */
import { isNode, type AstNode } from './walk.js';

type Scope = Map<string, AstNode | undefined>;
const bare = (n: unknown): AstNode | undefined => {
  let x = isNode(n) ? n : undefined;
  while (
    x &&
    ['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression'].includes(x.type)
  )
    x = isNode(x.expression) ? x.expression : undefined;
  return x;
};
const name = (n: unknown) => (isNode(n) && n.type === 'Identifier' ? String(n.name) : undefined);
const member = (n: AstNode | undefined, key: string) =>
  n?.type === 'MemberExpression' && !n.computed && name(n.property) === key;
const args = (n: AstNode) => (n.arguments as AstNode[]) ?? [];
const literal = (n: AstNode | undefined) => (n && typeof n.value === 'string' ? n.value : undefined);

export interface PatchSql {
  table: string;
  patch: AstNode;
  where: string;
  alias?: string;
  values: AstNode[];
}
export function patchSql(call: AstNode, scope: Scope): PatchSql | undefined {
  const resolve = (n: unknown, seen = new Set<string>()): AstNode | undefined => {
    const x = bare(n),
      id = name(x);
    if (!x || !id || !scope.get(id)) return x;
    if (seen.has(id)) return undefined;
    seen.add(id);
    return resolve(scope.get(id), seen);
  };
  const pieces = (input: unknown, seen = new Set<AstNode>()): (string | AstNode)[] => {
    const n = resolve(input);
    if (!n) return [];
    if (seen.has(n) || seen.size > 32) return [n];
    const next = new Set([...seen, n]);
    const text = literal(n);
    if (text !== undefined) return [text];
    if (
      n.type === 'BinaryExpression' &&
      n.operator === '+' &&
      name(n.left) &&
      isNode(n.right) &&
      typeof n.right.value === 'number'
    )
      return [n];
    if (n.type === 'BinaryExpression' && n.operator === '+') return [...pieces(n.left, next), ...pieces(n.right, next)];
    if (n.type === 'TemplateLiteral')
      return ((n.quasis as AstNode[]) ?? []).flatMap((q, i) => [
        (q.value as { cooked?: string })?.cooked ?? '',
        ...((n.expressions as AstNode[])?.[i] ? pieces((n.expressions as AstNode[])[i], next) : []),
      ]);
    return [n];
  };
  const objectList = (input: unknown, method: string): AstNode | undefined => {
    const n = resolve(input);
    if (n?.type !== 'CallExpression' || args(n).length !== 1) return undefined;
    const c = bare(n.callee);
    return member(c, method) && name(c!.object) === 'Object' ? resolve(args(n)[0]) : undefined;
  };
  const patchKey = (input: unknown, seen = new Set<AstNode>()): string | undefined => {
    const n = resolve(input);
    if (!n || seen.has(n) || seen.size > 32) return undefined;
    seen.add(n);
    if (n.type === 'Identifier') return String(n.name);
    if (n.type === 'MemberExpression' && !n.computed) {
      const root = patchKey(n.object, seen);
      return root && name(n.property) ? `${root}.${name(n.property)}` : undefined;
    }
    return undefined;
  };
  const map = (input: unknown) => {
    const n = resolve(input),
      c = n?.type === 'CallExpression' ? bare(n.callee) : undefined;
    const fn = n ? bare(args(n)[0]) : undefined;
    return member(c, 'map') && fn?.type === 'ArrowFunctionExpression' && (fn.body as AstNode)?.type !== 'BlockStatement'
      ? { input: c!.object, fn, body: bare(fn.body) }
      : undefined;
  };
  const setList = (input: AstNode): { patch: AstNode; offset: number } | undefined => {
    const n = resolve(input),
      c = n?.type === 'CallExpression' ? bare(n.callee) : undefined;
    if (!n || !member(c, 'join') || literal(resolve(args(n)[0]))?.trim() !== ',') return undefined;
    const mapped = map(c!.object);
    if (!mapped) return undefined;
    const entries = objectList(mapped.input, 'entries'),
      keys = objectList(mapped.input, 'keys'),
      patch = entries ?? keys;
    if (!patch) return undefined;
    const params = (mapped.fn.params as AstNode[]) ?? [];
    const first = bare(params[0]),
      key = entries && first?.type === 'ArrayPattern' ? name((first.elements as AstNode[])[0]) : name(first);
    const index = name(params[1]);
    if (!key || !index) return undefined;
    const parts = pieces(mapped.body).filter((p) => p !== '');
    // Only the iteration key, '=', and its matching positional binding may form each assignment.
    const text = parts
      .map((p) =>
        typeof p === 'string'
          ? p
          : name(p) === key
            ? '__column__'
            : p.type === 'BinaryExpression' &&
                p.operator === '+' &&
                name(p.left) === index &&
                isNode(p.right) &&
                typeof p.right.value === 'number'
              ? `__slot_${p.right.value}__`
              : '__unknown__',
      )
      .join('');
    const match = /^\s*["`]?__column__["`]?\s*=\s*\$__slot_(\d+)__\s*$/.exec(text);
    return match ? { patch, offset: Number(match[1]) } : undefined;
  };
  const sqlParts = pieces(args(call)[0]);
  const dynamic = sqlParts.filter((p): p is AstNode => typeof p !== 'string');
  if (dynamic.length !== 1) return undefined;
  const set = setList(dynamic[0]!);
  if (!set) return undefined;
  const text = sqlParts.map((p) => (typeof p === 'string' ? p : '__patch_set__')).join('');
  const query =
    /^\s*UPDATE\s+(?:ONLY\s+)?([\w."`]+)(?:\s+(?:AS\s+)?([\w"]+))?\s+SET\s+__patch_set__\s+(WHERE\b[^;]*);?\s*$/i.exec(
      text,
    );
  if (!query || /\b(SELECT|UPDATE|INSERT|DELETE)\b/i.test(query[3]!)) return undefined;
  const array = resolve(args(call)[1]);
  if (array?.type !== 'ArrayExpression') return undefined;
  const values = (array.elements as AstNode[]) ?? [];
  const spreads = values.flatMap((v, i) => (v?.type === 'SpreadElement' ? [{ v, i }] : []));
  if (spreads.length !== 1 || spreads[0]!.i + 1 !== set.offset) return undefined;
  const spread = spreads[0]!;
  let patch = objectList(spread.v.argument, 'values');
  if (!patch) {
    const mapped = map(spread.v.argument),
      first = bare((mapped?.fn.params as AstNode[])?.[0]);
    const value = first?.type === 'ArrayPattern' ? name((first.elements as AstNode[])[1]) : undefined;
    if (mapped && value && name(mapped.body) === value) patch = objectList(mapped.input, 'entries');
  }
  const id = patchKey(set.patch);
  if (!id || patchKey(patch) !== id) return undefined;
  return {
    table: query[1]!.replace(/["`]/g, '').split('.').pop()!.toLowerCase(),
    patch: set.patch,
    where: query[3]!.split(/\breturning\b/i)[0]!,
    ...(query[2] ? { alias: query[2].replaceAll('"', '') } : {}),
    values: values.slice(0, spread.i),
  };
}
