/**
 * A record's status lifecycle, read from the code (swarm-fixes round 2026-10-05, finding 7).
 *
 * Three facts, each read where the code states it, and joined only where they agree:
 *
 * 1. **The statuses** — an enum the code declares: a SQL `CHECK (status IN ('A', 'B', …))` on the
 *    record's own column (the database's word, so it binds the record outright), or a TypeScript
 *    declaration — `const S = ['A', 'B'] as const`, `z.enum([...])`, `type T = 'A' | 'B'`, a string
 *    `enum` — that a field of the same name is declared with (`status: z.enum(S)`, `status: T`). A
 *    TypeScript enum binds a record only when every status the code writes to that record's field
 *    is one of its members and no other enum declared for that field also fits; otherwise nothing.
 * 2. **The writes** — inside a function, the field set to a literal status: an assignment
 *    (`invoice.status = 'PAID'`), the patch of an update call (`repo.transition(id, { status:
 *    'PAID' })` — the last object-literal argument; an earlier one is the filter), or a SQL
 *    `UPDATE t SET status = 'PAID'`. A write is credited to a record only when the call it is part
 *    of (or, for an assignment, the function itself) reaches exactly one record whose lifecycle
 *    has that field and that status. Repository calls also resolve literal/constant arguments through
 *    the parameter that the method actually writes to the column (lifecycle-methods.ts). The writer is
 *    the calling function node; an unreadable argument is reported, never guessed.
 * 3. **The prior status** — `from` only when the same function compares the field to exactly one
 *    status (`if (x.status !== 'SUBMITTED') throw …`, a filter `{ status: 'COMPILED' }`, a SQL
 *    `WHERE status = 'FAILED'`).
 *
 * Pure over what the adapter collected; `linkLifecycles` writes `GraphNode.lifecycle` on table nodes.
 */
import type { GraphEdge, GraphNode, LifecycleSource, LifecycleTransition, RecordLifecycle } from '@farsight/graph';
import { walk, isNode, memberChain, type AstNode } from './walk.js';
import type { StatusMethods } from './lifecycle-methods.js';

/** A field that holds a status: `status`, `state`, `bcSyncStatus`, `bc_sync_status`. */
export const STATUS_KEY = /^(status|state)$|(Status|State|_status|_state)$/;
/** `bcSyncStatus` and `bc_sync_status` are one field. */
export const fieldKey = (s: string): string => s.replace(/_/g, '').toLowerCase();

export interface EnumDecl {
  kind: LifecycleSource['kind'];
  name?: string;
  values: string[];
  /** `z.enum(NAME)` / `(typeof NAME)[number]`: the values live in another declaration */
  ref?: string;
  file: string;
  line: number;
}
export interface FieldUse {
  field: string;
  enumName?: string;
  values?: string[];
  file: string;
  line: number;
}
export interface StatusWrite {
  operation?: LifecycleTransition['operation'];
  checked?: true;
  unread?: LifecycleTransition['unread'];
  /** The caller's record expression, retained only until extraction finishes. */
  object?: string[];
  /** Immutable loaded aliases proven to read this same record's table and identifier. */
  aliases?: string[][];
  /** Source order within this function, retained only until lifecycle linking. */
  at?: number;
  fromId: string;
  field: string;
  value: string;
  line: number;
  via: LifecycleTransition['via'];
  /** update-call: the call's member chain (`repos.invoices.transition`) */
  callee?: string[];
  /** The table named by SQL, or proven by a repository method's write. */
  table?: string;
  /** Exact table identity retained from a resolved write, including schema-as-code table nodes. */
  tableId?: string;
  /** one arm of a ternary of literals: the condition under which this status is the one written, in words */
  when?: string;
  /** Internal call-site identity, used to replace syntax-only patches with proven method writes. */
  callAt?: number;
  callEnd?: number;
  /** Prior status checked by this particular repository call, rather than the whole caller. */
  prior?: string | null;
}
export interface StatusCompare {
  fromId: string;
  field: string;
  value: string;
  object?: string[];
  table?: string;
  at?: number;
  /** A top-level status refusal that unconditionally throws, suitable for a called guard. */
  guard?: true;
}

/** A record identified by `row.id` or a filter's `{ id: row.id }`, never another status argument. */
export function statusWriteObject(
  args: AstNode[],
  aliases: Map<string, AstNode | undefined> = new Map(),
  table?: string,
): string[] | undefined {
  const id = (name: string) => /^(id|uuid|key)$/.test(name) || /(?:Id|_id)$/.test(name);
  const record = (n: unknown): string[] | undefined => {
    const c = memberChain(n);
    return c.length > 1 && id(c.at(-1)!) ? c.slice(0, -1) : undefined;
  };
  const first = args[0];
  if (!first) return undefined;
  const direct = record(first);
  if (direct) return direct;
  let filtered: string[] | undefined;
  if (first.type === 'ObjectExpression')
    for (const p of (first.properties as AstNode[]) ?? []) {
      if (p.type !== 'Property' || !id(keyName(p.key) ?? '')) continue;
      const object = record(p.value);
      if (object) filtered = object;
    }
  if (filtered) return filtered;
  const identity = (n: AstNode | undefined): string => {
    if (n?.type === 'ObjectExpression') {
      const p = ((n.properties as AstNode[]) ?? []).find((p) => p.type === 'Property' && id(keyName(p.key) ?? ''));
      return p ? memberChain(p.value).join('.') : '';
    }
    return memberChain(n).join('.');
  };
  const target = identity(first);
  if (!target) return direct ?? filtered;
  const matches = [...aliases].filter(([, init]) => {
    while (init && ['AwaitExpression', 'TSAsExpression', 'TSNonNullExpression'].includes(init.type))
      init = (init.argument ?? init.expression) as AstNode;
    if (init?.type !== 'CallExpression') return false;
    const c = memberChain(init.callee);
    return (
      c.length >= 2 &&
      !!table &&
      c.slice(0, -1).includes(table) &&
      /^(get|find|load|fetch|read|lookup|select)/i.test(c.at(-1)!) &&
      identity((init.arguments as AstNode[])?.[0]) === target
    );
  });
  if (matches.length === 1) return [matches[0]![0]];
  return direct ?? filtered;
}

const strLit = (n: unknown): string | undefined =>
  isNode(n) && (n.type === 'Literal' || n.type === 'StringLiteral') && typeof n.value === 'string'
    ? n.value
    : undefined;
const keyName = (k: unknown): string | undefined =>
  isNode(k) ? (typeof k.name === 'string' ? k.name : typeof k.value === 'string' ? k.value : undefined) : undefined;
/** every element a string literal, at least two of them: an enumeration, not a list of one */
function literalList(n: unknown): string[] | undefined {
  if (!isNode(n) || n.type !== 'ArrayExpression') return undefined;
  const els = (n.elements as unknown[]) ?? [];
  const out = els.map(strLit);
  return out.length >= 2 && out.every((x): x is string => x !== undefined) ? out : undefined;
}
function unionList(n: unknown): string[] | undefined {
  if (!isNode(n) || n.type !== 'TSUnionType') return undefined;
  const out = ((n.types as AstNode[]) ?? []).map((x) => (x.type === 'TSLiteralType' ? strLit(x.literal) : undefined));
  return out.length >= 2 && out.every((x): x is string => x !== undefined) ? out : undefined;
}
/** `(typeof NAME)[number]` → NAME */
function typeofIndexRef(n: unknown): string | undefined {
  if (!isNode(n) || n.type !== 'TSIndexedAccessType') return undefined;
  let o = n.objectType as AstNode | undefined;
  if (o?.type === 'TSParenthesizedType') o = o.typeAnnotation as AstNode;
  return o?.type === 'TSTypeQuery' && isNode(o.exprName) && typeof (o.exprName as AstNode).name === 'string'
    ? String((o.exprName as AstNode).name)
    : undefined;
}
/** `z.enum([...])` or `z.enum(NAME)` → its values or its reference */
function zodEnum(n: unknown): { values?: string[]; ref?: string } | undefined {
  if (!isNode(n) || n.type !== 'CallExpression') return undefined;
  const c = memberChain(n.callee);
  if (c.length !== 2 || c[0] !== 'z' || c[1] !== 'enum') return undefined;
  const a = ((n.arguments as AstNode[]) ?? [])[0];
  const values = literalList(a);
  if (values) return { values };
  return isNode(a) && a.type === 'Identifier' ? { ref: String(a.name) } : undefined;
}

/** The enum declarations and the status fields declared with one, anywhere in a file. */
export function collectEnums(
  program: AstNode,
  file: string,
  line: (o: number) => number,
): { decls: EnumDecl[]; uses: FieldUse[] } {
  const decls: EnumDecl[] = [];
  const uses: FieldUse[] = [];
  walk(program, (n) => {
    if (n.type === 'VariableDeclarator' && isNode(n.id) && (n.id as AstNode).type === 'Identifier' && isNode(n.init)) {
      const name = String((n.id as AstNode).name);
      const init = n.init as AstNode;
      const at = line(n.start ?? 0);
      if (init.type === 'TSAsExpression') {
        const values = literalList(init.expression);
        if (values) decls.push({ kind: 'const-array', name, values, file, line: at });
      }
      const z = zodEnum(init);
      if (z)
        decls.push({
          kind: 'zod-enum',
          name,
          values: z.values ?? [],
          ...(z.ref ? { ref: z.ref } : {}),
          file,
          line: at,
        });
    }
    if (n.type === 'TSTypeAliasDeclaration' && isNode(n.id)) {
      const name = String((n.id as AstNode).name);
      const values = unionList(n.typeAnnotation);
      const ref = typeofIndexRef(n.typeAnnotation);
      if (values) decls.push({ kind: 'union', name, values, file, line: line(n.start ?? 0) });
      else if (ref) decls.push({ kind: 'union', name, values: [], ref, file, line: line(n.start ?? 0) });
    }
    if (n.type === 'TSEnumDeclaration' && isNode(n.id)) {
      const body = n.body as AstNode | undefined;
      const members = ((body?.members ?? n.members) as AstNode[]) ?? [];
      const values = members.map((m) => strLit(m.initializer) ?? (m.initializer ? undefined : keyName(m.id)));
      if (values.length >= 2 && values.every((x): x is string => x !== undefined)) {
        decls.push({ kind: 'ts-enum', name: String((n.id as AstNode).name), values, file, line: line(n.start ?? 0) });
      }
    }
    // `status: z.enum(S)` / `status: statusSchema` in an object literal (a zod object, mostly)
    if (n.type === 'Property') {
      const field = keyName(n.key);
      if (field && STATUS_KEY.test(field)) {
        const z = zodEnum(n.value);
        if (z?.values) uses.push({ field, values: z.values, file, line: line(n.start ?? 0) });
        else if (z?.ref) uses.push({ field, enumName: z.ref, file, line: line(n.start ?? 0) });
        else if (isNode(n.value) && (n.value as AstNode).type === 'Identifier')
          uses.push({ field, enumName: String((n.value as AstNode).name), file, line: line(n.start ?? 0) });
      }
    }
    // `status: InvoiceStatus` in an interface or a type literal
    if (n.type === 'TSPropertySignature') {
      const field = keyName(n.key);
      const ann = (n.typeAnnotation as AstNode | undefined)?.typeAnnotation as AstNode | undefined;
      if (field && STATUS_KEY.test(field) && ann) {
        const values = unionList(ann);
        if (values) uses.push({ field, values, file, line: line(n.start ?? 0) });
        else if (
          ann.type === 'TSTypeReference' &&
          isNode(ann.typeName) &&
          typeof (ann.typeName as AstNode).name === 'string'
        ) {
          uses.push({ field, enumName: String((ann.typeName as AstNode).name), file, line: line(n.start ?? 0) });
        } else {
          const ref = typeofIndexRef(ann);
          if (ref) uses.push({ field, enumName: ref, file, line: line(n.start ?? 0) });
        }
      }
    }
  });
  return { decls, uses };
}

/** SQL text: `UPDATE t SET <status> = 'X' … WHERE <status> = 'Y'` → the writes and the compares. */
export function sqlStatusFacts(
  text: string,
): { table: string; sets: { field: string; value: string }[]; wheres: { field: string; value: string }[] }[] {
  const out: { table: string; sets: { field: string; value: string }[]; wheres: { field: string; value: string }[] }[] =
    [];
  const t = text.replace(/--[^\n]*/g, ' ');
  for (const m of t.matchAll(/\bupdate\s+(?:only\s+)?([\w."`]+)(?:\s+(?:as\s+)?[\w"]+)?\s+set\b([\s\S]*?)(?=;|$)/gi)) {
    const table = m[1]!.replace(/["`]/g, '').split('.').pop()!.toLowerCase();
    const rest = m[2]!;
    const wi = rest.search(/\bwhere\b/i);
    const setPart = wi >= 0 ? rest.slice(0, wi) : rest;
    const wherePart = wi >= 0 ? rest.slice(wi) : '';
    const pick = (s: string) =>
      [...s.matchAll(/\b(\w+)\s*=\s*'([^']+)'/g)]
        .filter((x) => STATUS_KEY.test(x[1]!))
        .map((x) => ({ field: x[1]!, value: x[2]! }));
    const sets = pick(setPart);
    if (sets.length) out.push({ table, sets, wheres: pick(wherePart) });
  }
  return out;
}

/** `throw …` / `return …`, or a block that ends in one: the branch leaves the function. */
function exits(n: AstNode | undefined): boolean {
  if (!n) return false;
  if (
    n.type === 'ThrowStatement' ||
    n.type === 'ReturnStatement' ||
    n.type === 'ContinueStatement' ||
    n.type === 'BreakStatement'
  )
    return true;
  if (n.type === 'BlockStatement') {
    const b = (n.body as AstNode[]) ?? [];
    return exits(b[b.length - 1]);
  }
  return false;
}

/**
 * Does this comparison, where it sits, mean *the status is the literal* at the code that follows?
 * `if (x.status === 'A') { … }` and `if (x.status !== 'A') throw …` both do; `if (x.status === 'A')
 * throw …` says it is *not* A, and a comparison under `||` or outside an `if` test says nothing.
 */
function priorIs(cmp: AstNode, parents: AstNode[]): boolean {
  let positive = cmp.operator === '===' || cmp.operator === '==';
  let child: AstNode = cmp;
  for (let i = parents.length - 1; i >= 0; i--) {
    const p = parents[i]!;
    if (p.type === 'UnaryExpression' && p.operator === '!') {
      positive = !positive;
      child = p;
      continue;
    }
    if (p.type === 'ParenthesizedExpression' || p.type === 'ChainExpression') {
      child = p;
      continue;
    }
    if (p.type === 'LogicalExpression' && p.operator === '&&') {
      child = p;
      continue;
    }
    if (p.type === 'IfStatement' && p.test === child) return exits(p.consequent as AstNode) ? !positive : positive;
    return false;
  }
  return false;
}

/** Legacy status-named candidate, refined by the method reader or explicitly marked unread. */
export const STATUS_SETTER = /^(set|update|change|move|transition|mark)\w*(status|state)$/i;

/** `x` → `x`, `!x` → `not x`, `a.b` → `a.b`, `a === 'X'` → `a is X`; else the source text, else undefined. */
function condWords(test: AstNode | undefined, source?: string): string | undefined {
  if (!test) return undefined;
  if (test.type === 'ParenthesizedExpression') return condWords(test.expression as AstNode, source);
  if (test.type === 'UnaryExpression' && test.operator === '!') {
    const w = condWords(test.argument as AstNode, source);
    return w ? `not ${w}` : undefined;
  }
  const c = memberChain(test);
  if (
    c.length &&
    (test.type === 'Identifier' || test.type === 'MemberExpression' || test.type === 'StaticMemberExpression')
  )
    return c.join('.');
  if (test.type === 'BinaryExpression' && ['===', '==', '!==', '!='].includes(String(test.operator))) {
    const l = memberChain(test.left);
    const r = strLit(test.right);
    if (l.length && r !== undefined)
      return `${l.join('.')} ${String(test.operator).startsWith('!') ? 'is not' : 'is'} ${r}`;
  }
  if (source && typeof test.start === 'number' && typeof test.end === 'number')
    return source.slice(test.start, test.end).replace(/\s+/g, ' ').slice(0, 80);
  return undefined;
}

/** A literal status, or both arms of a ternary of two literals, each with the condition it is written under. */
export function literalArms(
  n: unknown,
  source?: string,
  resolve: (n: unknown) => string | undefined = strLit,
): { value: string; when?: string }[] {
  const v = resolve(n);
  if (v !== undefined) return [{ value: v }];
  if (!isNode(n) || n.type !== 'ConditionalExpression') return [];
  const a = resolve(n.consequent),
    b = resolve(n.alternate);
  if (a === undefined || b === undefined) return [];
  if (a === b) return [{ value: a }];
  const w = condWords(n.test as AstNode, source);
  return [
    { value: a, ...(w ? { when: w } : {}) },
    { value: b, ...(w ? { when: w.startsWith('not ') ? w.slice(4) : `not ${w}` } : {}) },
  ];
}

/** The status writes and compares inside one function body. */
export function collectStatusFacts(
  body: AstNode | null,
  fromId: string,
  line: (o: number) => number,
  source?: string,
): { writes: StatusWrite[]; compares: StatusCompare[] } {
  const writes: StatusWrite[] = [];
  const compares: StatusCompare[] = [];
  if (!body) return { writes, compares };
  const aliases = new Map<string, AstNode | undefined>();
  walk(body, (n, parents) => {
    if (
      n.type === 'VariableDeclarator' &&
      parents.at(-1)?.kind === 'const' &&
      isNode(n.id) &&
      n.id.type === 'Identifier'
    )
      aliases.set(String(n.id.name), n.init as AstNode);
  });
  const statusProps = (obj: AstNode): { field: string; value: string; at: number; when?: string }[] =>
    ((obj.properties as AstNode[]) ?? []).flatMap((p) => {
      if (p.type !== 'Property') return [];
      const field = keyName(p.key);
      if (!field || !STATUS_KEY.test(field)) return [];
      return literalArms(p.value, source).map((a) => ({
        field,
        value: a.value,
        at: line(p.start ?? 0),
        ...(a.when ? { when: a.when } : {}),
      }));
    });
  walk(body, (n, parents) => {
    if (n.type === 'CallExpression') {
      const args = (n.arguments as AstNode[]) ?? [];
      const callee = memberChain(n.callee);
      const tail = callee.at(-1) ?? '';
      const object = statusWriteObject(args, aliases, callee[0] === 'db' ? callee[1] : undefined);
      const operation =
        callee[0] === 'db' && callee.length === 3
          ? /^(insert|create)$/.test(tail)
            ? ('create' as const)
            : /^(update|patch)$/.test(tail)
              ? ('update' as const)
              : undefined
          : undefined;
      if (STATUS_SETTER.test(tail)) {
        const literals = args.map((a) => literalArms(a, source)).filter((arms) => arms.length);
        if (literals.length === 1)
          for (const arm of literals[0]!)
            writes.push({
              fromId,
              field: /status$/i.test(tail) ? 'status' : 'state',
              value: arm.value,
              line: line(n.start ?? 0),
              via: 'update-call',
              callee,
              callAt: n.start,
              callEnd: n.end,
              at: n.start,
              ...(object ? { object } : {}),
              ...(operation ? { operation } : {}),
              ...(arm.when ? { when: arm.when } : {}),
            });
      }
      const objs = args.filter((a) => isNode(a) && a.type === 'ObjectExpression');
      if (!objs.length) return;
      const casFields = new Set(
        objs.slice(0, -1).flatMap((o) =>
          ((o.properties as AstNode[]) ?? []).flatMap((p) => {
            const field = keyName(p.key);
            const c = memberChain(p.value);
            return field &&
              object &&
              c.length > 1 &&
              fieldKey(c.at(-1)!) === fieldKey(field) &&
              c.slice(0, -1).join('.') === object.join('.')
              ? [fieldKey(field)]
              : [];
          }),
        ),
      );
      // the last object literal is the patch; an earlier one is the filter (`update(where, patch)`)
      objs.forEach((o, i) => {
        for (const s of statusProps(o)) {
          if (i === objs.length - 1)
            writes.push({
              fromId,
              field: s.field,
              value: s.value,
              line: s.at,
              via: 'update-call',
              callee,
              callAt: n.start,
              callEnd: n.end,
              at: n.start,
              ...(object ? { object } : {}),
              ...(operation ? { operation } : {}),
              ...(operation === 'update' && casFields.has(fieldKey(s.field)) ? { checked: true as const } : {}),
              ...(s.when ? { when: s.when } : {}),
            });
          else if (!s.when)
            compares.push({ fromId, field: s.field, value: s.value, at: n.start, ...(object ? { object } : {}) });
        }
      });
      return;
    }
    if (n.type === 'AssignmentExpression' && n.operator === '=') {
      const c = memberChain(n.left);
      const field = c[c.length - 1];
      const value = strLit(n.right);
      if (c.length >= 2 && field && value !== undefined && STATUS_KEY.test(field))
        writes.push({
          fromId,
          field,
          value,
          line: line(n.start ?? 0),
          via: 'assignment',
          object: c.slice(0, -1),
          at: n.start,
        });
      return;
    }
    if (n.type === 'BinaryExpression' && ['===', '!==', '==', '!='].includes(String(n.operator))) {
      for (const [a, b] of [
        [n.left, n.right],
        [n.right, n.left],
      ] as const) {
        const value = strLit(b);
        const c = memberChain(a);
        const field = c[c.length - 1];
        if (value === undefined || !field || !STATUS_KEY.test(field)) continue;
        // only a comparison that says what the status *was* when the write runs
        if (priorIs(n, parents)) {
          const branch = parents.at(-1);
          const top = parents.at(-2) === body;
          const thrown = (x: AstNode | undefined): boolean =>
            x?.type === 'ThrowStatement' || (x?.type === 'BlockStatement' && thrown((x.body as AstNode[])?.at(-1)));
          let earlierReturn = false;
          for (const st of (body.body as AstNode[]) ?? []) {
            if ((st.start ?? 0) >= (branch?.start ?? 0)) break;
            walk(st, (child) => {
              if (child.type === 'ReturnStatement') earlierReturn = true;
            });
          }
          const guard =
            top &&
            branch?.type === 'IfStatement' &&
            branch.test === n &&
            ['!==', '!='].includes(String(n.operator)) &&
            thrown(branch.consequent as AstNode) &&
            !earlierReturn;
          compares.push({
            fromId,
            field,
            value,
            object: c.slice(0, -1),
            at: n.start,
            ...(guard ? { guard: true as const } : {}),
          });
        }
      }
      return;
    }
    const text =
      isNode(n) && (n.type === 'Literal' || n.type === 'StringLiteral') && typeof n.value === 'string'
        ? n.value
        : n.type === 'TemplateLiteral'
          ? ((n.quasis as AstNode[]) ?? []).map((q) => (q.value as { cooked?: string })?.cooked ?? '').join('$x')
          : undefined;
    if (text && /\bupdate\b/i.test(text)) {
      for (const f of sqlStatusFacts(text)) {
        for (const s of f.sets)
          writes.push({
            fromId,
            field: s.field,
            value: s.value,
            line: line(n.start ?? 0),
            via: 'sql',
            table: f.table,
            operation: 'update',
            at: n.start,
          });
        for (const w of f.wheres)
          compares.push({ fromId, field: w.field, value: w.value, table: f.table, at: n.start });
      }
    }
  });
  return { writes, compares };
}

export interface LifecycleFacts {
  decls: EnumDecl[];
  uses: FieldUse[];
  writes: StatusWrite[];
  compares: StatusCompare[];
  /** table id → its SQL CHECK lists */
  checks: Map<string, { column: string; values: string[] }[]>;
  columns?: Map<string, string[]>;
  methods?: StatusMethods;
}

/** the same test-double paths the call resolution sets aside (tsjs.ts TEST_DOUBLE) */
const TEST_DOUBLE = /(^|[/\-_.])(in-?memory|mock|fake|stub|noop|dummy|fixtures?)([/\-_.]|$)/i;
const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Join the facts on the graph: a lifecycle on each table node whose statuses the code declares,
 * with the transitions a function performs. Mutates `nodes` (sets `lifecycle`); returns how many.
 */
export function linkLifecycles(
  repo: string,
  nodes: Map<string, GraphNode>,
  edges: GraphEdge[],
  f: LifecycleFacts,
): number {
  // ── the enum declarations, by name (a name declared twice resolves only in its own file) ──
  const byName = new Map<string, EnumDecl[]>();
  for (const d of f.decls) if (d.name) byName.set(d.name, [...(byName.get(d.name) ?? []), d]);
  const lookup = (name: string, file: string): EnumDecl | undefined => {
    const all = byName.get(name) ?? [];
    return all.length === 1 ? all[0] : all.find((d) => d.file === file);
  };
  const valuesOf = (d: EnumDecl, depth = 0): { values: string[]; root: EnumDecl } | undefined => {
    if (d.values.length) return { values: d.values, root: d };
    if (!d.ref || depth > 3) return undefined;
    const r = lookup(d.ref, d.file);
    return r ? valuesOf(r, depth + 1) : undefined;
  };
  // a fixture or a mock declares the same set to imitate the record; it is not where the record's statuses live
  const real = (d: { file: string }): boolean => !TEST_DOUBLE.test(d.file);
  const sourceOf = (d: EnumDecl): LifecycleSource => ({
    kind: d.kind,
    ...(d.name ? { name: d.name } : {}),
    path: d.file,
    line: d.line,
  });

  // ── which records a write reaches ──
  const out = new Map<string, GraphEdge[]>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e]);
  const writtenFrom = (id: string, hops: number, seen = new Set<string>()): Set<string> => {
    const tables = new Set<string>();
    if (seen.has(id)) return tables;
    seen.add(id);
    for (const e of out.get(id) ?? []) {
      if (e.kind === 'writes' && nodes.get(e.to)?.kind === 'table') tables.add(e.to);
      else if (e.kind === 'calls' && hops > 0 && !e.meta?.deferred)
        for (const t of writtenFrom(e.to, hops - 1, seen)) tables.add(t);
    }
    return tables;
  };
  const tablesOf = (w: StatusWrite): Set<string> => {
    if (w.tableId) return new Set([w.tableId]);
    if (w.table) return new Set([`${repo}::table::${w.table}`]);
    if (w.via === 'update-call' && w.callee?.length) {
      const c = w.callee;
      if (c.length === 3 && c[0] === 'db') return new Set([`${repo}::table::${c[1]}`]);
      const tail = c[c.length - 1]!;
      const tables = new Set<string>();
      for (const e of out.get(w.fromId) ?? []) {
        const to = nodes.get(e.to);
        if (e.kind !== 'calls' || !to || !(to.name === tail || to.name.endsWith(`.${tail}`))) continue;
        for (const t of writtenFrom(e.to, 2)) tables.add(t);
      }
      return tables;
    }
    return writtenFrom(w.fromId, 1);
  };
  // a write in an in-memory twin or a mock imitates the record; the production writer is the one that counts
  f.writes =
    f.methods?.resolve(
      nodes,
      edges,
      tablesOf,
      f.writes,
      (id) =>
        (f.columns?.get(id) ?? []).some((field) => STATUS_KEY.test(field)) ||
        (f.checks.get(id) ?? []).some((c) => STATUS_KEY.test(c.column)),
    ) ?? f.writes;
  const reached = f.writes
    .filter((w) => real({ file: w.fromId.split('::')[1] ?? '' }))
    .map((w) => ({ w, tables: tablesOf(w) }));

  // ── the statuses of each record ──
  let count = 0;
  for (const node of nodes.values()) {
    if (node.kind !== 'table') continue;
    let life: RecordLifecycle | undefined;
    const checks = (f.checks.get(node.id) ?? []).filter((c) => STATUS_KEY.test(c.column));
    const check =
      checks.find((c) => /^(status|state)$/i.test(c.column)) ?? (checks.length === 1 ? checks[0] : undefined);
    if (check) {
      const also = f.decls
        .filter(real)
        .map((d) => ({ d, v: valuesOf(d) }))
        .filter((x) => x.v && sameSet(x.v.values, check.values) && x.v.root === x.d);
      life = {
        field: check.column,
        statuses: check.values,
        transitions: [],
        provenance: [
          { kind: 'sql-check', path: node.loc?.path ?? '', line: node.loc?.line ?? 0 },
          ...also.slice(0, 3).map((x) => sourceOf(x.d)),
        ],
      };
    } else {
      // a TypeScript enum binds the record only when every status written to that field of it fits one enum
      const writtenHere = reached.filter((r) => r.tables.size === 1 && r.tables.has(node.id));
      const fields = [...new Set(writtenHere.map((r) => fieldKey(r.w.field)))];
      const field =
        fields.find((x) => x === 'status' || x === 'state') ?? (fields.length === 1 ? fields[0] : undefined);
      if (!field) continue;
      const values = new Set(writtenHere.filter((r) => fieldKey(r.w.field) === field).map((r) => r.w.value));
      const fits = new Map<string, { values: string[]; src: EnumDecl }>();
      for (const u of f.uses.filter(real)) {
        if (fieldKey(u.field) !== field) continue;
        const d = u.values
          ? { values: u.values, root: { kind: 'zod-enum', values: u.values, file: u.file, line: u.line } as EnumDecl }
          : u.enumName
            ? (() => {
                const x = lookup(u.enumName!, u.file);
                return x ? valuesOf(x) : undefined;
              })()
            : undefined;
        if (!d || ![...values].every((v) => d.values.includes(v))) continue;
        fits.set([...d.values].sort().join('|'), { values: d.values, src: d.root });
      }
      if (fits.size !== 1) continue;
      const only = [...fits.values()][0]!;
      const fieldName = writtenHere.find((r) => fieldKey(r.w.field) === field)!.w.field;
      life = { field: fieldName, statuses: only.values, transitions: [], provenance: [sourceOf(only.src)] };
    }
    node.lifecycle = life;
    count++;
  }

  // ── the transitions, each with the function that performs it ──
  const comparesBy = new Map<string, StatusCompare[]>();
  for (const c of f.compares) comparesBy.set(c.fromId, [...(comparesBy.get(c.fromId) ?? []), c]);
  for (const { w, tables } of reached) {
    const hits = [...tables]
      .map((t) => nodes.get(t))
      .filter(
        (n): n is GraphNode =>
          !!n?.lifecycle && fieldKey(n.lifecycle.field) === fieldKey(w.field) && n.lifecycle.statuses.includes(w.value),
      );
    if (hits.length !== 1) continue;
    const life = hits[0]!.lifecycle!;
    const prior =
      w.operation === 'create'
        ? []
        : w.prior !== undefined
          ? w.prior !== null && life.statuses.includes(w.prior) && w.prior !== w.value
            ? [w.prior]
            : []
          : [
              ...new Set(
                (comparesBy.get(w.fromId) ?? [])
                  .filter(
                    (c) =>
                      fieldKey(c.field) === fieldKey(life.field) &&
                      life.statuses.includes(c.value) &&
                      c.value !== w.value,
                    // Comparisons on another instance do not constrain the row being written.
                  )
                  .filter(
                    (c) =>
                      (!c.object ||
                        [w.object, ...(w.aliases ?? [])].some((object) => object?.join('.') === c.object!.join('.'))) &&
                      (!c.table || tables.has(`${repo}::table::${c.table}`)) &&
                      (c.at === undefined || w.at === undefined || c.at <= w.at),
                  )
                  .map((c) => c.value),
              ),
            ];
    const unread = new Set(w.unread ?? []);
    if (!w.operation) unread.add('operation');
    if (
      !w.checked &&
      !prior.length &&
      (!w.object || (comparesBy.get(w.fromId) ?? []).some((c) => fieldKey(c.field) === fieldKey(w.field)))
    )
      unread.add('prior');
    if (w.checked || prior.length || w.operation === 'create') unread.delete('prior');
    const tr: LifecycleTransition = {
      ...(prior.length === 1 ? { from: prior[0] } : {}),
      to: w.value,
      by: w.fromId,
      via: w.via,
      line: w.line,
      ...(w.operation ? { operation: w.operation } : {}),
      ...(w.checked ? { checked: true as const } : {}),
      ...(unread.size ? { unread: [...unread] } : {}),
      ...(w.when && w.callAt !== undefined ? { writeSite: `${w.callAt}:${w.callEnd}` } : {}),
      ...(w.when ? { when: w.when } : {}),
    };
    if (
      life.transitions.some(
        (x) =>
          x.to === tr.to && x.by === tr.by && x.from === tr.from && x.when === tr.when && x.writeSite === tr.writeSite,
      )
    )
      continue;
    life.transitions.push(tr);
  }
  for (const node of nodes.values()) {
    const life = node.lifecycle;
    if (!life) continue;
    life.transitions.sort(
      (a, b) =>
        life.statuses.indexOf(a.to) - life.statuses.indexOf(b.to) ||
        a.by.localeCompare(b.by) ||
        (a.line ?? 0) - (b.line ?? 0),
    );
  }
  return count;
}

/**
 * A constant object whose every value is a list of string literals (gates lane, 2026-10-10):
 * a transition table (`const T = { DRAFT: ['SUBMITTED'], SUBMITTED: ['VERIFIED', …] }`) or a role
 * table (`const ROLES = { approve: ['ops.approver'] } as const`). Kept apart from the lifecycle's
 * own reads above — `parsers/src/preconditions.ts` reads it inverted to give a `? → X` move its
 * prior statuses, and by member to name the role a guard is handed.
 */
export interface ConstTable {
  name: string;
  file: string;
  line: number;
  entries: Record<string, string[]>;
}

/** Every `const NAME = { key: ['a', …], … }` in a file (through `as const` and `satisfies`), two keys or more. */
export function constTables(program: AstNode, file: string, line: (o: number) => number): ConstTable[] {
  const out: ConstTable[] = [];
  walk(program, (n) => {
    if (n.type !== 'VariableDeclarator' || !isNode(n.id) || (n.id as AstNode).type !== 'Identifier') return;
    let init = n.init as AstNode | undefined;
    while (
      init &&
      (init.type === 'TSAsExpression' ||
        init.type === 'TSSatisfiesExpression' ||
        init.type === 'ParenthesizedExpression')
    )
      init = init.expression as AstNode;
    if (!init || init.type !== 'ObjectExpression') return;
    const entries: Record<string, string[]> = {};
    for (const p of (init.properties as AstNode[]) ?? []) {
      if (p.type !== 'Property') return;
      const key = keyName(p.key);
      let v = p.value as AstNode | undefined;
      while (v && (v.type === 'TSAsExpression' || v.type === 'TSSatisfiesExpression')) v = v.expression as AstNode;
      if (!key || !v || v.type !== 'ArrayExpression') return;
      const vals = ((v.elements as unknown[]) ?? []).map(strLit);
      if (!vals.every((x): x is string => x !== undefined)) return;
      entries[key] = vals;
    }
    const keys = Object.keys(entries);
    if (keys.length < 2 || !keys.some((k) => entries[k]!.length)) return;
    out.push({ name: String((n.id as AstNode).name), file, line: line(n.start ?? 0), entries });
  });
  return out;
}

/** A constant list of strings by name (`const ROLES: readonly Role[] = ['a', 'b']`). */
export interface ConstList {
  name: string;
  file: string;
  line: number;
  values: string[];
}

/**
 * Every `const NAME = ['a', …]` in a file whose elements are all string literals, through `as const` and
 * `satisfies` **and** a plain type annotation (outsider round 2026-10-13, F4). The enum reader above takes only
 * the `as const` form of two or more, which is right for a record's statuses; a role list handed to a guard is
 * often typed instead (`VENDOR_ACCOUNT_APPROVER_ROLES: readonly OpsRole[] = [...]`) and may hold one role.
 * Read only by `parsers/src/preconditions.ts` to name the roles a guard is handed — never as a lifecycle.
 */
export function constLists(program: AstNode, file: string, line: (o: number) => number): ConstList[] {
  const out: ConstList[] = [];
  walk(program, (n) => {
    if (n.type !== 'VariableDeclarator' || !isNode(n.id) || (n.id as AstNode).type !== 'Identifier') return;
    let init = n.init as AstNode | undefined;
    while (
      init &&
      (init.type === 'TSAsExpression' ||
        init.type === 'TSSatisfiesExpression' ||
        init.type === 'ParenthesizedExpression')
    )
      init = init.expression as AstNode;
    if (!init || init.type !== 'ArrayExpression') return;
    const vals = ((init.elements as unknown[]) ?? []).map(strLit);
    if (!vals.length || !vals.every((x): x is string => x !== undefined)) return;
    out.push({ name: String((n.id as AstNode).name), file, line: line(n.start ?? 0), values: vals });
  });
  return out;
}

/** The keys whose list holds `to`: the statuses a transition table lets a record leave for `to`. */
export function priorStatusesIn(table: ConstTable, to: string): string[] {
  return Object.keys(table.entries).filter((k) => table.entries[k]!.includes(to));
}
