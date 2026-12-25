/** Parameter-to-column summaries. Kept only during extraction; the graph retains ordinary lifecycle moves. */
import type { GraphEdge, GraphNode } from '@farsight/graph';
import {
  STATUS_KEY,
  STATUS_SETTER,
  literalArms,
  fieldKey,
  statusWriteObject,
  type StatusCompare,
  type StatusWrite,
} from './lifecycle.js';
import { patchSql } from './lifecycle-patch-sql.js';
import { currentRead } from './repository.js';
import { isNode, walk, type AstNode } from './walk.js';

type Imports = Map<string, Map<string, { file: string; name: string }>>;
type Reexports = Map<string, { stars: string[]; named: Map<string, { file: string; name: string }> }>;
type Scope = Map<string, AstNode | undefined>;
interface Parameter {
  index: number;
  path: string[];
  fallback?: string | null;
  optional?: true;
  fallbackUnsafe?: true;
}
interface Sink {
  write: StatusWrite;
  value: Parameter;
  prior?: Parameter;
  assigned?: Parameter;
  assignedObject?: string[];
  tableRef?: string;
  patch?: true;
  priorField?: string;
  forwarded?: true;
}
interface Call {
  fromId: string;
  file: string;
  at: number;
  end: number;
  line: number;
  callee: string[];
  args: AstNode[];
  source: string;
  scope: Scope;
  path: string[];
  accounted: boolean;
  construct: boolean;
  tableRef?: string;
}

function bare(n: unknown): AstNode | undefined {
  let x = isNode(n) ? n : undefined;
  while (
    x &&
    ['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression'].includes(x.type)
  )
    x = isNode(x.expression) ? x.expression : undefined;
  return x;
}
const key = (n: unknown): string | undefined =>
  isNode(n) ? (typeof n.name === 'string' ? n.name : typeof n.value === 'string' ? n.value : undefined) : undefined;

/** Unlike the general member reader, a dynamic/computed property must never collapse to its receiver. */
function chain(n: unknown, calls = false): string[] {
  const x = bare(n);
  if (!x) return [];
  if (x.type === 'Identifier') return [String(x.name)];
  if (x.type === 'ThisExpression') return ['this'];
  if (x.type === 'Super') return ['super'];
  if (calls && (x.type === 'CallExpression' || x.type === 'NewExpression')) return chain(x.callee, true);
  if (x.type !== 'MemberExpression' && x.type !== 'StaticMemberExpression') return [];
  const p = x.computed
    ? isNode(x.property) && typeof x.property.value === 'string'
      ? x.property.value
      : undefined
    : key(x.property);
  const base = chain(x.object, calls);
  return base.length && p ? [...base, p] : [];
}

function property(n: unknown, name: string): AstNode | undefined {
  const obj = bare(n);
  if (obj?.type !== 'ObjectExpression') return undefined;
  let value: AstNode | undefined;
  for (const p of (obj.properties as AstNode[]) ?? []) {
    // A later explicit key wins; a later spread/dynamic key makes the earlier value unknown.
    if (p.type !== 'Property' || (p.computed && (!isNode(p.key) || typeof p.key.value !== 'string'))) {
      value = undefined;
      continue;
    }
    if (key(p.key) === name) value = bare(p.value);
  }
  return value;
}

const isFunction = (n: AstNode) => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type);

function sqlArgument(n: unknown): boolean {
  const x = bare(n);
  if (!x) return false;
  if (x.type === 'TaggedTemplateExpression') return sqlArgument(x.quasi);
  const text =
    x.type === 'TemplateLiteral'
      ? ((x.quasis as AstNode[]) ?? []).map((q) => (q.value as { cooked?: string })?.cooked ?? '').join(' ')
      : typeof x.value === 'string'
        ? x.value
        : '';
  return /^\s*(update|insert|delete|select|with|create)\b/i.test(text);
}

/** Names bound by a parameter/declaration; property names in destructuring are not bindings. */
function bindings(n: unknown): string[] {
  if (!isNode(n)) return [];
  if (n.type === 'Identifier') return [String(n.name)];
  if (n.type === 'AssignmentPattern') return bindings(n.left);
  if (n.type === 'RestElement') return bindings(n.argument);
  if (n.type === 'ObjectPattern')
    return ((n.properties as AstNode[]) ?? []).flatMap((p) => bindings(p.type === 'Property' ? p.value : p));
  if (n.type === 'ArrayPattern') return ((n.elements as AstNode[]) ?? []).flatMap(bindings);
  return [];
}

/** Only unconditional, balanced WHERE equalities establish a compare-and-set binding. */
function statusPredicates(where: string, table: string, alias?: string) {
  const text = where
    .replace(/'(?:''|[^'])*'|--[^\n]*|\/\*[\s\S]*?\*\//g, ' __literal__ ')
    .replace(/^\s*where\b/i, '')
    .split(/\breturning\b/i)[0]!;
  const mentions = [...text.matchAll(/\b[A-Za-z_]\w*\b/g)].some((m) => STATUS_KEY.test(m[0]));
  const slots: { field: string; index: number }[] = [];
  if (!mentions || /\b(or|not)\b/i.test(text)) return { mentions, slots };
  const peel = (s: string): string | undefined => {
    let value = s.trim();
    while (value.startsWith('(')) {
      let depth = 0,
        end = -1;
      for (let i = 0; i < value.length; i++) {
        if (value[i] === '(') depth++;
        if (value[i] === ')') {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }
      if (end < 0) return undefined;
      if (end !== value.length - 1) break;
      value = value.slice(1, -1).trim();
    }
    return value;
  };
  const value = peel(text);
  if (value === undefined) return { mentions, slots };
  const parts: string[] = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++;
    if (value[i] === ')') depth--;
    if (depth < 0) return { mentions, slots: [] };
    if (depth === 0 && /^\band\b/i.test(value.slice(i))) {
      parts.push(value.slice(start, i));
      i += 2;
      start = i + 1;
    }
  }
  if (depth !== 0) return { mentions, slots: [] };
  parts.push(value.slice(start));
  for (const part of parts) {
    const stripped = peel(part);
    if (stripped === undefined) continue;
    const m = /^\s*(?:(\w+)\.)?["`]?(\w+)["`]?\s*=\s*\$(\d+)(?:::[\w.]+)?\s*$/.exec(stripped);
    if (m && STATUS_KEY.test(m[2]!) && (!m[1] || m[1] === table || m[1] === alias))
      slots.push({ field: m[2]!, index: Number(m[3]) - 1 });
  }
  return { mentions, slots };
}

export class StatusMethods {
  private modules = new Map<string, Scope>();
  private namespaces = new Map<string, Set<string>>();
  private moduleNames = new Map<string, Set<string>>();
  private sinks = new Map<string, Sink[]>();
  private guards = new Map<string, { object: Parameter; field: string; value: string }[]>();
  private calls: Call[] = [];
  private negative = new Set<string>();
  private unread = new Set<string>();
  private sqlStatusTables = new Set<string>();
  private references = new Map<string, Map<string, Parameter>>();
  private tableResolver?: (file: string, name: string) => string | undefined;
  private targets = new Map<string, Map<string, { to: string; meta: { deferred: boolean } }>>();

  constructor(
    private imports: Imports,
    private reexports: Reexports,
  ) {}

  setTableResolver(resolve: (file: string, name: string) => string | undefined): void {
    this.tableResolver = resolve;
  }

  /** Before relationship deduplication, even when public occurrence evidence is disabled. */
  linkCall(fromId: string, to: string, at: number, end: number, deferred: boolean): void {
    const id = `${fromId}|${at}|${end}`;
    const targets = this.targets.get(id) ?? new Map();
    targets.set(to, { to, meta: { deferred } });
    this.targets.set(id, targets);
  }

  addModule(program: AstNode, file: string): void {
    const scope: Scope = new Map();
    const namespaces = new Set<string>();
    const names = new Set<string>();
    for (const statement of (program.body as AstNode[]) ?? []) {
      const n =
        statement.type === 'ExportNamedDeclaration' && isNode(statement.declaration)
          ? statement.declaration
          : statement;
      const declared = key(n.id);
      if (declared) names.add(declared);
      if (n.type === 'VariableDeclaration')
        for (const d of (n.declarations as AstNode[]) ?? []) for (const name of bindings(d.id)) names.add(name);
      if (n.type === 'ImportDeclaration')
        for (const s of (n.specifiers as AstNode[]) ?? []) {
          const name = key(s.local);
          if (name) names.add(name);
        }
      if (n.type === 'VariableDeclaration' && n.kind === 'const')
        for (const d of (n.declarations as AstNode[]) ?? [])
          if (isNode(d.id) && d.id.type === 'Identifier') scope.set(String(d.id.name), bare(d.init));
      if (n.type === 'TSEnumDeclaration' && isNode(n.id)) {
        const members = ((n.body as AstNode | undefined)?.members ?? n.members) as AstNode[] | undefined;
        scope.set(String(n.id.name), {
          type: 'ObjectExpression',
          properties: (members ?? []).map((m) => ({ type: 'Property', key: m.id, value: m.initializer })),
        });
      }
      if (n.type === 'ImportDeclaration')
        for (const s of (n.specifiers as AstNode[]) ?? [])
          if (s.type === 'ImportNamespaceSpecifier' && isNode(s.local)) namespaces.add(String(s.local.name));
    }
    // Explicit mutation invalidates a constant object/enum too. Never keep its initializer as its current value.
    walk(program, (n) => {
      if (
        n.type === 'AssignmentExpression' ||
        n.type === 'UpdateExpression' ||
        (n.type === 'UnaryExpression' && n.operator === 'delete')
      ) {
        const name = chain(n.left ?? n.argument)[0];
        if (name && scope.has(name)) scope.set(name, undefined);
      }
    });
    this.modules.set(file, scope);
    this.namespaces.set(file, namespaces);
    this.moduleNames.set(file, names);
  }

  addFunction(
    declaration: AstNode,
    body: AstNode | null,
    fromId: string,
    source: string,
    line: (at: number) => number,
    compares: StatusCompare[] = [],
  ): void {
    if (!body) return;
    const fn =
      declaration.type === 'MethodDefinition'
        ? bare(declaration.value)
        : declaration.type === 'VariableDeclarator'
          ? bare(declaration.init)
          : declaration;
    const params = (fn?.params as AstNode[]) ?? [];
    const references = new Map<string, Parameter>();
    const bind = (n: AstNode, ref: Parameter): void => {
      if (n.type === 'AssignmentPattern' && isNode(n.left))
        return bind(n.left, {
          ...ref,
          ...(bare(n.right)?.type === 'ObjectExpression' &&
          ((bare(n.right)!.properties as AstNode[]) ?? []).length === 0
            ? {}
            : { fallbackUnsafe: true as const }),
        });
      if (n.type === 'Identifier') references.set(String(n.name), ref);
      if (n.type === 'ObjectPattern')
        for (const p of (n.properties as AstNode[]) ?? []) {
          const name = key(p.key);
          if (p.type === 'Property' && !p.computed && name && isNode(p.value))
            bind(p.value, { ...ref, path: [...ref.path, name] });
        }
    };
    params.forEach((p, index) => bind(p, { index, path: [] }));
    const scope: Scope = new Map(params.flatMap((p) => bindings(p).map((name) => [name, undefined] as const)));
    const invalid = new Set<string>();
    const rebound = new Set<string>();
    walk(body, (n, parents) => {
      if (isFunction(n)) {
        for (const name of bindings(n.id)) scope.set(name, undefined);
        const parent = parents.at(-1);
        if (parent?.type !== 'CallExpression' || !((parent.arguments as AstNode[]) ?? []).includes(n)) return false;
        for (const p of (n.params as AstNode[]) ?? [])
          for (const name of bindings(p)) {
            scope.set(name, undefined);
            invalid.add(name);
            rebound.add(name);
          }
      }
      if (n.type === 'VariableDeclarator') {
        const decl = parents.at(-1);
        const direct = parents.at(-2) === body && decl?.kind === 'const';
        for (const name of bindings(n.id)) {
          if (references.has(name)) {
            invalid.add(name);
            rebound.add(name);
          }
          scope.set(
            name,
            direct && !scope.has(name) && isNode(n.id) && n.id.type === 'Identifier' ? bare(n.init) : undefined,
          );
        }
      }
      if (
        n.type === 'AssignmentExpression' ||
        n.type === 'UpdateExpression' ||
        (n.type === 'UnaryExpression' && n.operator === 'delete')
      ) {
        const name = chain(n.left ?? n.argument)[0];
        if (name) {
          invalid.add(name);
          if (bare(n.left ?? n.argument)?.type === 'Identifier') rebound.add(name);
          scope.set(name, undefined);
        }
      }
    });
    const param = (n: unknown, assigned = false): Parameter | undefined => {
      const c = chain(n);
      const ref = c[0] ? references.get(c[0]) : undefined;
      return ref && !(assigned ? rebound : invalid).has(c[0]!)
        ? { ...ref, path: [...ref.path, ...c.slice(1)] }
        : undefined;
    };
    const paramValue = (input: unknown): Parameter | undefined => {
      const direct = param(input);
      if (direct) return direct;
      const n = bare(input);
      if (n?.type !== 'LogicalExpression' || n.operator !== '??') return undefined;
      const ref = param(n.left),
        fallback = bare(n.right);
      return ref && !ref.fallbackUnsafe && fallback && (fallback.value === null || typeof fallback.value === 'string')
        ? { ...ref, fallback: fallback.value as string | null }
        : ref;
    };
    this.references.set(fromId, new Map([...references].filter(([name]) => !invalid.has(name))));
    const file = fromId.split('::')[1]!;
    const found: Sink[] = [];
    let closedWrite = false;
    let unread = false;
    walk(body, (n, parents) => {
      if (isFunction(n)) {
        const parent = parents.at(-1);
        if (parent?.type !== 'CallExpression' || !((parent.arguments as AstNode[]) ?? []).includes(n)) return false;
      }
      if (n.type === 'AssignmentExpression' && n.operator !== '=') {
        const c = chain(n.left);
        if (!c.length || STATUS_KEY.test(c.at(-1)!)) unread = true;
      }
      if (n.type === 'AssignmentExpression' && n.operator === '=') {
        const c = chain(n.left);
        const field = c.at(-1);
        const value = param(n.right);
        const assigned = isNode(n.left) ? param(n.left.object, true) : undefined;
        if (!c.length || (field && STATUS_KEY.test(field) && !value && !literalArms(bare(n.right), source).length))
          unread = true;
        if (c.length > 1 && field && STATUS_KEY.test(field) && value && assigned)
          found.push({
            write: { fromId, field, value: '', line: line(n.start ?? 0), via: 'assignment' },
            value,
            assigned,
            assignedObject: chain((n.left as AstNode).object),
          });
      }
      if (n.type === 'CallExpression' || n.type === 'NewExpression') {
        const callee = chain(n.callee, true);
        const args = (n.arguments as AstNode[]) ?? [];
        const receiver = isNode(n.callee) ? bare(n.callee.object) : undefined;
        const receiverTail = receiver?.type === 'CallExpression' ? chain(receiver.callee).at(-1) : undefined;
        const builder =
          receiver?.type === 'CallExpression' &&
          ((receiverTail === 'update' && callee.at(-1) === 'set') ||
            (receiverTail === 'insert' && callee.at(-1) === 'values'));
        const tableArg = builder ? bare(((receiver.arguments as AstNode[]) ?? [])[0]) : undefined;
        const tableRef = tableArg?.type === 'Identifier' ? String(tableArg.name) : undefined;
        const direct =
          (callee[0] === 'db' &&
            callee.length === 3 &&
            /^(update|patch|upsert|insert|create)$/.test(callee.at(-1) ?? '')) ||
          builder;
        const operation =
          direct && callee.at(-1) !== 'upsert'
            ? /^(insert|create|values)$/.test(callee.at(-1)!)
              ? ('create' as const)
              : ('update' as const)
            : undefined;
        const builderStage = callee[0] === 'db' && callee.length === 2 && ['update', 'insert'].includes(callee[1]!);
        const sql =
          ['query', 'exec', 'execute', 'prepare', 'run'].includes(callee.at(-1) ?? '') && args.some(sqlArgument);
        const prepared =
          receiver?.type === 'CallExpression' &&
          receiverTail === 'prepare' &&
          ((receiver.arguments as AstNode[]) ?? []).some(sqlArgument);
        const dynamic =
          !scope.has('Object') &&
          !this.moduleNames.get(file)?.has('Object') &&
          ['query', 'exec', 'execute', 'run'].includes(callee.at(-1) ?? '')
            ? patchSql(n, scope)
            : undefined;
        const patch = dynamic ? param(dynamic.patch) : undefined;
        if (dynamic && patch) {
          closedWrite = true;
          const predicates = statusPredicates(dynamic.where, dynamic.table, dynamic.alias);
          const priors = predicates.slots
            .map((m) => ({ field: m.field, ref: param(dynamic.values[m.index]) }))
            .filter((p) => !!p.ref);
          found.push({
            write: {
              fromId,
              field: '',
              value: '',
              line: line(n.start ?? 0),
              via: 'sql',
              operation: 'update',
              table: dynamic.table,
              ...(predicates.mentions && priors.length === 0 ? { unread: ['prior' as const] } : {}),
            },
            value: patch,
            patch: true,
            ...(priors.length === 1 ? { prior: priors[0]!.ref, priorField: priors[0]!.field } : {}),
          });
        }
        if (!callee.length) unread = true;
        if (callee.length)
          this.calls.push({
            fromId,
            file,
            at: n.start ?? 0,
            end: n.end ?? 0,
            line: line(n.start ?? 0),
            callee,
            args,
            source,
            scope,
            path: parents.flatMap((parent, i) => {
              const child = parents[i + 1] ?? n;
              if (['IfStatement', 'ConditionalExpression'].includes(parent.type)) {
                if (child === parent.test) return [];
                return [`${parent.start}:${child === parent.alternate ? 'alternate' : 'consequent'}`];
              }
              if (parent.type === 'LogicalExpression') return child === parent.right ? [`${parent.start}:right`] : [];
              if (/^(For|While|DoWhile|SwitchCase|CatchClause|TryStatement)/.test(parent.type))
                return [`${parent.start}:${child.start}`];
              return [];
            }),
            accounted: direct || builderStage || sql || prepared || !!dynamic,
            construct: n.type === 'NewExpression',
            ...(tableRef ? { tableRef } : {}),
          });
        if (/^(update|patch|upsert|insert|create)$/.test(callee.at(-1) ?? '') || builder) {
          const objs = args.filter((a) => a.type === 'ObjectExpression');
          const last = bare(args.at(-1));
          const patch = last?.type === 'ObjectExpression' ? last : undefined;
          if (
            direct &&
            patch &&
            ((patch.properties as AstNode[]) ?? []).every((p) => p.type === 'Property' && !p.computed)
          )
            closedWrite = true;
          else if (direct || ((patch?.properties as AstNode[]) ?? []).some((p) => STATUS_KEY.test(key(p.key) ?? '')))
            unread = true;
          for (const p of (patch?.properties as AstNode[]) ?? []) {
            const field = key(p.key);
            const value = field ? param(property(patch, field)) : undefined;
            if (p.type !== 'Property' || p.computed || !field || !STATUS_KEY.test(field)) continue;
            if (!direct || (!value && !literalArms(bare(property(patch, field)), source).length)) {
              unread = true;
              continue;
            }
            if (!value) continue;
            const priors = objs
              .slice(0, -1)
              .map((o) => param(property(o, field)))
              .filter((p): p is Parameter => !!p);
            found.push({
              write: {
                fromId,
                field,
                value: '',
                line: line(n.start ?? 0),
                via: 'update-call',
                ...(operation ? { operation } : {}),
                ...(!builder ? { callee } : {}),
              },
              value,
              ...(tableRef ? { tableRef } : {}),
              ...(priors.length === 1 ? { prior: priors[0] } : {}),
            });
          }
        }
      }
      // SQL templates bind interpolations by position; query strings bind $n to the driver's array.
      if (!['Literal', 'StringLiteral', 'TemplateLiteral'].includes(n.type)) return;
      const expressions = (n.expressions as AstNode[]) ?? [];
      const parent = parents.at(-1);
      const tagged = parent?.type === 'TaggedTemplateExpression';
      const rawText =
        n.type === 'TemplateLiteral'
          ? ((n.quasis as AstNode[]) ?? [])
              .map(
                (q, i) =>
                  `${(q.value as { cooked?: string })?.cooked ?? ''}${i < expressions.length ? (tagged ? `$${i + 1}` : ' __unread_sql__ ') : ''}`,
              )
              .join('')
          : typeof n.value === 'string'
            ? n.value
            : '';
      let slotIndex = 0;
      const text = rawText.replace(/'(?:''|[^'])*'|\?/g, (token) => (token === '?' ? `$${++slotIndex}` : token));
      if (!/\b(update|insert)\b/i.test(text)) return;
      const args = parent?.type === 'CallExpression' ? ((parent.arguments as AstNode[]) ?? []) : [];
      const array = args
        .map((a) => (a.type === 'Identifier' ? scope.get(String(a.name)) : a))
        .find((a) => a?.type === 'ArrayExpression');
      const values = tagged ? expressions : ((array?.elements as AstNode[]) ?? []);
      for (const m of text.matchAll(/\binsert\s+into\s+([\w."`]+)\s*\(([^)]+)\)\s*values\s*\(([^)]+)\)/gi)) {
        closedWrite = true;
        const columns = m[2]!.split(',').map((s) => s.trim().replace(/["`]/g, ''));
        const entries = m[3]!.split(',');
        const slots = entries.map((s) => /^\s*\$(\d+)\s*$/.exec(s));
        if (columns.some((field) => STATUS_KEY.test(field)))
          this.sqlStatusTables.add(
            `${fromId.split('::')[0]}::table::${m[1]!.replace(/["`]/g, '').split('.').pop()!.toLowerCase()}`,
          );
        for (const [i, field] of columns.entries()) {
          const slot = slots[i];
          const bound = slot ? values[Number(slot[1]) - 1] : undefined;
          const value = paramValue(bound);
          if (
            STATUS_KEY.test(field) &&
            !value &&
            !(slot ? literalArms(bare(bound), source).length : /^\s*'[^']*'\s*$/.test(entries[i] ?? ''))
          )
            unread = true;
          if (STATUS_KEY.test(field) && value)
            found.push({
              write: {
                fromId,
                field,
                value: '',
                line: line(n.start ?? 0),
                via: 'sql',
                ...(!/\bon\s+(conflict|duplicate\s+key)\b/i.test(text) ? { operation: 'create' as const } : {}),
                table: m[1]!.replace(/["`]/g, '').split('.').pop()!.toLowerCase(),
              },
              value,
            });
        }
      }
      for (const m of text
        .replace(/--[^\n]*/g, ' ')
        .matchAll(/\bupdate\s+(?:only\s+)?([\w."`]+)(?:\s+(?:as\s+)?[\w"]+)?\s+set\b([\s\S]*?)(?=;|$)/gi)) {
        const [set, where = ''] = m[2]!.split(/\bwhere\b/i);
        // A SET-list hole or nested SELECT prevents a complete negative proof. A placeholder
        // directly after a column's '=' is still a value binding, not an unknown assignment list.
        if (/\bselect\b/i.test(m[2]!) || /(?:^|,)\s*(?:\$\d+|__unread_sql__)/i.test(set!)) unread = true;
        const assignments = [...set!.matchAll(/(?:^|,)\s*(?:(\w+)\.)?["`]?(\w+)["`]?\s*=/g)];
        if (assignments.length) closedWrite = true;
        const table = m[1]!.replace(/["`]/g, '').split('.').pop()!.toLowerCase();
        if (assignments.some((a) => STATUS_KEY.test(a[2]!)))
          this.sqlStatusTables.add(`${fromId.split('::')[0]}::table::${table}`);
        const alias = /^\s*update\s+(?:only\s+)?[\w."`]+\s+(?:as\s+)?(?!set\b)(\w+)/i.exec(m[0])?.[1];
        const sets = [
          ...set!.matchAll(
            /(?:^|,)\s*(?:(\w+)\.)?["`]?(\w+)["`]?\s*=\s*(?:\$(\d+)\b(?!\s*[+|])|COALESCE\(\s*\$(\d+)(?:::[\w.]+)?\s*,\s*(?:(\w+)\.)?["`]?(\w+)["`]?\s*\))/gi,
          ),
        ]
          .filter(
            (x) =>
              STATUS_KEY.test(x[2]!) &&
              (!x[1] || x[1] === table || x[1] === alias) &&
              (!x[4] || (fieldKey(x[6]!) === fieldKey(x[2]!) && (!x[5] || x[5] === table || x[5] === alias))),
          )
          .map((x) => {
            const value = paramValue(values[Number(x[3] ?? x[4]) - 1]);
            return { field: x[2]!, ref: value && x[4] ? { ...value, optional: true as const } : value };
          });
        const predicates = statusPredicates(where, table, alias);
        const priorSlots = predicates.slots.map((p) => ({ field: p.field, ref: param(values[p.index]) }));
        const fixed = [...set!.matchAll(/(?:^|,)\s*(?:(\w+)\.)?["`]?(\w+)["`]?\s*=\s*'[^']*'/g)].map((a) => a[2]);
        if (
          assignments.some(
            (a) => STATUS_KEY.test(a[2]!) && !fixed.includes(a[2]) && !sets.some((s) => s.field === a[2] && s.ref),
          )
        )
          unread = true;
        for (const s of sets) {
          if (!s.ref) {
            unread = true;
            continue;
          }
          const priors = priorSlots.filter((p) => p.field === s.field && p.ref);
          found.push({
            write: {
              fromId,
              field: s.field,
              value: '',
              line: line(n.start ?? 0),
              via: 'sql',
              operation: 'update',
              table,
              ...(predicates.mentions && !priors.length ? { unread: ['prior' as const] } : {}),
            },
            value: s.ref,
            ...(priors.length === 1 ? { prior: priors[0]!.ref } : {}),
          });
        }
      }
    });
    this.sinks.set(fromId, found);
    this.guards.set(
      fromId,
      compares
        .filter((c) => c.guard)
        .flatMap((c) => {
          const root = c.object?.[0];
          const ref = root ? references.get(root) : undefined;
          return ref && !invalid.has(root!)
            ? [
                {
                  object: { index: ref.index, path: [...ref.path, ...c.object!.slice(1)] },
                  field: c.field,
                  value: c.value,
                },
              ]
            : [];
        }),
    );
    if (unread) this.unread.add(fromId);
    if (closedWrite && !unread && !found.length) this.negative.add(fromId);
  }

  private lookup(file: string, name: string, seen = new Set<string>()): { file: string; node: AstNode } | undefined {
    const id = `${file}::${name}`;
    if (seen.has(id)) return undefined;
    seen.add(id);
    const scope = this.modules.get(file);
    if (scope?.has(name)) {
      const node = scope.get(name);
      return node ? { file, node } : undefined;
    }
    const re = this.reexports.get(file);
    const named = re?.named.get(name);
    if (named) return this.lookup(named.file, named.name, seen);
    const hits = (re?.stars ?? []).flatMap((f) => this.lookup(f, name, seen) ?? []);
    return hits.length === 1 ? hits[0] : undefined;
  }

  private value(n: unknown, call: Call, seen = new Set<AstNode>()): string | undefined {
    const x = bare(n);
    if (!x || seen.has(x) || seen.size > 16) return undefined;
    seen.add(x);
    if ((x.type === 'Literal' || x.type === 'StringLiteral') && typeof x.value === 'string') return x.value;
    const c = chain(x);
    const root = c.shift();
    if (!root) return undefined;
    let file = call.file;
    let node: AstNode | undefined;
    let local = false;
    if (call.scope.has(root)) {
      node = call.scope.get(root);
      local = true;
    } else if (this.modules.get(file)?.has(root)) node = this.modules.get(file)?.get(root);
    else {
      const imp = this.imports.get(file)?.get(root);
      const name = this.namespaces.get(file)?.has(root) ? c.shift() : imp?.name;
      const hit = imp && name ? this.lookup(imp.file, name) : undefined;
      if (hit) {
        node = hit.node;
        file = hit.file;
      }
    }
    if (!node || (local && (node.start ?? 0) >= call.at)) return undefined;
    for (const p of c) node = property(node, p);
    return this.value(node, { ...call, file, scope: local ? call.scope : new Map() }, seen);
  }

  resolve(
    nodes: Map<string, GraphNode>,
    edges: GraphEdge[],
    tablesOf: (w: StatusWrite) => Set<string>,
    old: StatusWrite[],
    hasStatusColumn: (id: string) => boolean,
  ): StatusWrite[] {
    const out = new Map<string, GraphEdge[]>();
    for (const e of edges) if (e.kind === 'calls') out.set(e.from, [...(out.get(e.from) ?? []), e]);
    const callsByFunction = new Map<string, Call[]>();
    for (const call of this.calls)
      callsByFunction.set(call.fromId, [...(callsByFunction.get(call.fromId) ?? []), call]);
    // Propagate actual record writes through the call graph. A status-shaped payload is
    // not evidence that a notifier or document pipeline writes a persistent record.
    const recordWriters = new Set(
      edges.filter((e) => e.kind === 'writes' && nodes.get(e.to)?.kind === 'table').map((e) => e.from),
    );
    const callers = new Map<string, string[]>();
    for (const e of edges)
      if (e.kind === 'calls' && !e.meta?.deferred) callers.set(e.to, [...(callers.get(e.to) ?? []), e.from]);
    const pending = [...recordWriters];
    for (let i = 0; i < pending.length; i++)
      for (const caller of callers.get(pending[i]!) ?? []) {
        if (!recordWriters.has(caller)) {
          recordWriters.add(caller);
          pending.push(caller);
        }
      }
    const site = (from: string, start: number | undefined, end: number | undefined) => `${from}|${start}|${end}`;
    const targetsFor = (call: Call) => [...(this.targets.get(site(call.fromId, call.at, call.end))?.values() ?? [])];
    const replaced = new Set<string>();
    const writes: StatusWrite[] = [];
    const oldSites = new Set(
      old.filter((w) => w.callAt !== undefined && tablesOf(w).size > 0).map((w) => site(w.fromId, w.callAt, w.callEnd)),
    );
    const statusTargets = new Map<string, boolean>();
    const reachesStatus = (id: string) => {
      if (!statusTargets.has(id))
        statusTargets.set(
          id,
          [...tablesOf({ fromId: id, field: 'status', value: '', line: 0, via: 'assignment' })].some(
            (t) => hasStatusColumn(t) || this.sqlStatusTables.has(t),
          ),
        );
      return statusTargets.get(id)!;
    };
    const report = (call: Call, reason: string, target?: string) => {
      const node = nodes.get(call.fromId);
      if (node && !node.tags.includes('unresolved:status-write')) node.tags.push('unresolved:status-write');
      const message = `Status write through ${call.callee.join('.')} (${call.file}:${call.line}) was not read: ${reason}.`;
      const targets = new Set(target ? [target] : targetsFor(call).map((t) => t.to));
      for (const edge of out.get(call.fromId) ?? []) {
        if (!targets.has(edge.to) || !edge.resolution) continue;
        if (!edge.resolution.note?.includes(message))
          edge.resolution.note = [edge.resolution.note, message].filter(Boolean).join(' ');
      }
      currentRead()?.report({
        code: 'unsupported',
        severity: 'warning',
        adapter: 'ts-js',
        path: call.file,
        line: call.line,
        nodeId: call.fromId,
        reason: 'status-write',
        message,
      });
    };
    const nativeCall = (call: Call) => {
      const root = call.callee[0]!;
      if (call.scope.has(root) || this.moduleNames.get(call.file)?.has(root)) return false;
      return (
        (call.construct &&
          ['Date', 'Error', 'TypeError', 'RangeError', 'Map', 'Set', 'Array', 'Object'].includes(root)) ||
        ['Math', 'JSON'].includes(root) ||
        (root === 'Date' && call.callee[1] === 'now')
      );
    };
    // A readable fragment is not a proof about the rest of the body. Every forwarding
    // call must also be read before a non-status write can reject a syntax candidate.
    const provenNegative = (id: string, seen = new Set<string>()): boolean => {
      if (seen.has(id) || !this.negative.has(id)) return false;
      const next = new Set([...seen, id]);
      return (callsByFunction.get(id) ?? []).every((call) => {
        if (call.accounted || nativeCall(call)) return true;
        const targets = targetsFor(call);
        return targets.length > 0 && targets.every((t) => !t.meta.deferred && provenNegative(t.to, next));
      });
    };
    const argument = (call: Call, ref: Parameter) => {
      let n = call.args[ref.index];
      for (const p of ref.path) n = property(n, p);
      return n;
    };
    const statusArgument = (call: Call, ref: Parameter): { node?: AstNode; missing: boolean } => {
      let n = bare(call.args[ref.index]);
      if (!n) return { missing: ref.path.length <= 1 };
      for (const [i, p] of ref.path.entries()) {
        if (n?.type !== 'ObjectExpression') return { missing: false };
        const value = property(n, p);
        if (!value)
          return {
            missing:
              i === ref.path.length - 1 &&
              ((n.properties as AstNode[]) ?? []).every((k) => k.type === 'Property' && !k.computed),
          };
        n = value;
      }
      const nullish =
        (n?.type === 'Literal' && n.value === null) ||
        (n?.type === 'Identifier' &&
          n.name === 'undefined' &&
          !call.scope.has('undefined') &&
          !this.moduleNames.get(call.file)?.has('undefined'));
      if (nullish) return { missing: true };
      return { node: n, missing: false };
    };
    const savedTables = (from: string, object: string[]): Set<string> => {
      const tables = new Set<string>();
      if (!object.length) return tables;
      for (const saved of callsByFunction.get(from) ?? []) {
        if (!/^(save|persist|update|insert|upsert|create|set)$/.test(saved.callee.at(-1)!)) continue;
        if (chain(saved.args.at(-1)).join('.') !== object.join('.')) continue;
        if (saved.tableRef) {
          const t = tableOf(saved.file, saved.tableRef, from);
          if (t) tables.add(t);
        } else if (saved.callee[0] === 'db' && saved.callee.length === 3) {
          for (const t of tablesOf({
            fromId: from,
            field: 'status',
            value: '',
            line: saved.line,
            via: 'update-call',
            callee: saved.callee,
          }))
            tables.add(t);
        } else
          for (const target of targetsFor(saved)) {
            if (target.meta.deferred) continue;
            for (const t of tablesOf({
              fromId: target.to,
              field: 'status',
              value: '',
              line: saved.line,
              via: 'assignment',
            }))
              tables.add(t);
          }
      }
      return tables;
    };
    const tableOf = (file: string, name: string, from: string): string | undefined => {
      const resolved = this.tableResolver?.(file, name);
      if (resolved && nodes.get(resolved)?.kind === 'table') return resolved;
      const physical = `${from.split('::')[0]}::table::${name}`;
      return nodes.get(physical)?.kind === 'table' ? physical : undefined;
    };
    // Summaries retain parameter paths through resolved record-writing creation forwards. A whole
    // nested row and a spread of that row still bind the child's actual SQL column.
    const forwardRef = (
      input: unknown,
      path: string[],
      call: Call,
      seen = new Set<AstNode>(),
    ): Parameter | undefined => {
      const n = bare(input);
      if (!n || seen.has(n) || seen.size >= 16) return undefined;
      const next = new Set([...seen, n]);
      if (n.type === 'ObjectExpression' && path.length) {
        const properties = (n.properties as AstNode[]) ?? [];
        for (let i = properties.length - 1; i >= 0; i--) {
          const p = properties[i]!;
          if (p.type === 'SpreadElement') {
            const ref = forwardRef(p.argument, path, call, next);
            return ref ? { ...ref, ...(i > 0 ? { fallbackUnsafe: true as const } : {}) } : undefined;
          }
          if (p.type !== 'Property' || p.computed) return undefined;
          if (key(p.key) === path[0]) return forwardRef(p.value, path.slice(1), call, next);
        }
        return undefined;
      }
      const c = chain(n),
        root = c.shift();
      if (!root) return undefined;
      const ref = this.references.get(call.fromId)?.get(root);
      if (ref) return { ...ref, path: [...ref.path, ...c, ...path] };
      const alias = call.scope.get(root);
      return alias && (alias.start ?? 0) < call.at ? forwardRef(alias, [...c, ...path], call, next) : undefined;
    };
    type MethodRead = { sinks: Sink[]; unread: boolean; creation: boolean };
    const summaries = new Map<string, MethodRead>();
    const readMethod = (id: string, path: string[] = [], work = { left: 4000 }): MethodRead => {
      const cached = path.length ? undefined : summaries.get(id);
      if (cached) return cached;
      const own = this.sinks.get(id) ?? [];
      const creation = own.some((sink) => sink.write.operation === 'create');
      if (path.includes(id) || path.length >= 3) return { sinks: [], unread: creation || reachesStatus(id), creation };
      const result: MethodRead = { sinks: [...own], unread: this.unread.has(id), creation };
      for (const call of callsByFunction.get(id) ?? []) {
        if (--work.left < 0) {
          result.unread = true;
          break;
        }
        const targets = targetsFor(call).filter((t) => !t.meta?.deferred && recordWriters.has(t.to));
        if (!targets.length) {
          if (call.callee[0] === 'this' && call.callee.at(-1) === nodes.get(id)?.name.split('.').at(-1))
            result.unread ||= reachesStatus(id);
          continue;
        }
        const outcomes = targets.map((target) => {
          const child = readMethod(target.to, [...path, id], work);
          const sinks: Sink[] = [];
          result.unread ||= child.unread;
          result.creation ||= child.creation;
          for (const sink of child.sinks) {
            if (--work.left < 0) {
              result.unread = true;
              break;
            }
            // Keep the established update reader's behavior; this pass proves creation forwards.
            if (sink.write.operation !== 'create' || sink.assigned || sink.patch) {
              if (!sink.write.operation) result.unread = true;
              continue;
            }
            const value = forwardRef(call.args[sink.value.index], sink.value.path, call);
            if (value) {
              const forwarded = { ...sink.value, ...value };
              if (forwarded.fallbackUnsafe) delete forwarded.fallback;
              sinks.push({ ...sink, value: forwarded, forwarded: true });
            } else result.unread = true;
          }
          return sinks;
        });
        const signature = (sinks: Sink[]) =>
          JSON.stringify(
            sinks
              .map((s) => [
                s.write.table ?? s.tableRef ?? [...tablesOf(s.write)].sort().join('|'),
                s.write.field,
                s.value.index,
                s.value.path,
                s.value.fallback,
                s.value.fallbackUnsafe,
              ])
              .sort(),
          );
        if (outcomes.some((rows) => signature(rows) !== signature(outcomes[0]!))) {
          result.unread = true;
          continue;
        }
        result.sinks.push(...outcomes[0]!);
      }
      // A bounded or recursive read is contextual; do not reuse it for a shallower path.
      if (!path.length) summaries.set(id, result);
      return result;
    };
    const upserts = new Set(
      this.calls
        .filter((call) => /^(onConflictDoUpdate|onDuplicateKeyUpdate)$/.test(call.callee.at(-1) ?? ''))
        .map((call) => call.fromId + '|' + call.at),
    );
    const oldBySite = new Map<string, StatusWrite[]>();
    for (const w of old) {
      const id = site(w.fromId, w.callAt, w.callEnd);
      const rows = oldBySite.get(id) ?? [];
      rows.push(w);
      oldBySite.set(id, rows);
    }
    const rowKey = (w: StatusWrite) => JSON.stringify([w.tableId, w.field, w.value, w.when]);
    const signature = (rows: StatusWrite[]) => [...new Set(rows.map(rowKey))].sort().join('|');
    for (const call of this.calls) {
      const tail = call.callee.at(-1)!;
      const id = site(call.fromId, call.at, call.end);
      const targets = targetsFor(call);
      // A chained builder names its table at insert/update, before values/set. Keep that
      // identity on literal writes too, rather than pooling every table this function writes.
      if (call.tableRef && call.callee[0] === 'db' && ['values', 'set'].includes(tail)) {
        const tableId = tableOf(call.file, call.tableRef, call.fromId);
        if (tableId)
          for (const w of oldBySite.get(id) ?? []) {
            w.tableId = tableId;
            if (upserts.has(call.fromId + '|' + call.at)) {
              delete w.operation;
              w.unread = [...new Set([...(w.unread ?? []), 'operation' as const])];
            } else w.operation = tail === 'values' ? 'create' : 'update';
          }
        continue;
      }
      // Direct database syntax remains the legacy reader's own evidence.
      if (call.callee[0] === 'db' && call.callee.length === 3 && /^(update|patch|upsert|insert|create)$/.test(tail))
        continue;
      const legacyPotential =
        oldSites.has(id) ||
        ((STATUS_SETTER.test(tail) ||
          call.args.some(
            (a) =>
              a.type === 'ObjectExpression' &&
              ((a.properties as AstNode[]) ?? []).some((p) => STATUS_KEY.test(key(p.key) ?? '')),
          )) &&
          tablesOf({
            fromId: call.fromId,
            field: 'status',
            value: '',
            line: call.line,
            via: 'update-call',
            callee: call.callee,
          }).size > 0) ||
        targets.some((t) => (this.unread.has(t.to) && reachesStatus(t.to)) || this.sinks.get(t.to)?.length);
      const potential =
        legacyPotential ||
        targets.some(
          (t) =>
            readMethod(t.to).sinks.length ||
            (readMethod(t.to).unread &&
              call.args.some((arg) => bare(arg)?.type === 'ObjectExpression') &&
              readMethod(t.to).creation),
        );
      if (!potential) continue;
      const savedAssignment = targets.some((target) =>
        (this.sinks.get(target.to) ?? []).some(
          (sink) =>
            sink.assigned &&
            (savedTables(target.to, sink.assignedObject ?? []).size > 0 ||
              savedTables(call.fromId, chain(argument(call, sink.assigned))).size > 0),
        ),
      );
      if (!targets.some((t) => recordWriters.has(t.to)) && !savedAssignment) {
        replaced.add(id);
        continue;
      }
      if (!targets.length) {
        replaced.add(id);
        continue;
      }
      const outcomes: StatusWrite[][] = [];
      const pending: { reason: string; target?: string }[] = [];
      const newCreations = new Set<string>();
      const note = (reason: string, target?: string, added = false) => {
        const legacyOpaque = !!target && !this.sinks.get(target)?.length && !provenNegative(target);
        if (legacyPotential && added && legacyOpaque)
          report(call, 'the method body does not expose a complete readable parameter-to-column write', target);
        else if (legacyPotential && !added) report(call, reason, target);
        else pending.push({ reason, target });
      };
      let complete = true;
      let unreadBody = false;
      let unreadArgument = false;
      let knownNegative = false;
      for (const target of targets) {
        const rows: StatusWrite[] = [];
        outcomes.push(rows);
        const summary = readMethod(target.to);
        const sinks = summary.sinks;
        if (target.meta?.deferred) {
          complete = false;
          unreadBody = true;
          note('the target is deferred', target.to);
          continue;
        }
        if (!sinks.length) {
          if (!provenNegative(target.to)) {
            complete = false;
            unreadBody = true;
            note('the method body does not expose a complete readable parameter-to-column write', target.to);
          } else knownNegative = true;
          continue;
        }
        const expanded = sinks.flatMap((sink) => {
          if (!sink.patch) return [sink];
          const input = bare(argument(call, sink.value));
          const knownStatus = [...tablesOf(sink.write)].some(hasStatusColumn);
          if (input?.type !== 'ObjectExpression') return knownStatus ? [sink] : [];
          const dynamicKeys = ((input.properties as AstNode[]) ?? []).some((p) => p.type !== 'Property' || p.computed);

          const fields = [
            ...new Set(
              ((input.properties as AstNode[]) ?? [])
                .map((p) => key(p.key))
                .filter((f): f is string => !!f && STATUS_KEY.test(f)),
            ),
          ];
          if (!fields.length && dynamicKeys && knownStatus) return [sink];
          return fields.map((field) => ({
            ...sink,
            write: { ...sink.write, field },
            value: { index: sink.value.index, path: [...sink.value.path, field] },
            prior: sink.priorField === field ? sink.prior : undefined,
          }));
        });
        for (const sink of expanded) {
          const exactTable = sink.tableRef
            ? tableOf(sink.write.fromId.split('::')[1]!, sink.tableRef, sink.write.fromId)
            : undefined;
          let tables = sink.tableRef ? new Set(exactTable ? [exactTable] : []) : tablesOf(sink.write);
          if (sink.assigned) {
            const object = chain(argument(call, sink.assigned));
            // The helper's own save, or this caller's save, must use the assigned object.
            const ownObject = sink.assignedObject ?? [];
            tables = savedTables(target.to, ownObject);
            if (!tables.size) tables = savedTables(call.fromId, object);
          }
          if (tables.size !== 1) {
            if (!sink.forwarded) complete = false;
            unreadBody = true;
            note(
              'the written object does not identify one saved record',
              target.to,
              !!sink.forwarded || !!sink.value.fallbackUnsafe,
            );
            continue;
          }
          const bound = statusArgument(call, sink.value);
          if (
            bound.missing &&
            (sink.value.optional || sink.value.fallback === null) &&
            typeof sink.value.fallback !== 'string'
          )
            continue;
          const input =
            bound.missing && typeof sink.value.fallback === 'string'
              ? { type: 'Literal', value: sink.value.fallback }
              : bound.node;
          const arms = literalArms(bare(input), call.source, (n) => this.value(n, call));
          if (!arms.length) {
            if (!sink.forwarded) complete = false;
            unreadArgument = true;
            note(
              'the status argument is not a resolvable string value',
              target.to,
              !!sink.forwarded || !!sink.value.fallbackUnsafe,
            );
            continue;
          }
          const prior = sink.prior ? this.value(argument(call, sink.prior), call) : undefined;
          const object = sink.assigned
            ? chain(argument(call, sink.assigned))
            : statusWriteObject(call.args, call.scope, nodes.get([...tables][0]!)?.name);
          const priorObject = sink.prior ? chain(argument(call, sink.prior)) : [];
          const checked =
            !!object?.length &&
            priorObject.length > 1 &&
            STATUS_KEY.test(priorObject.at(-1)!) &&
            fieldKey(priorObject.at(-1)!) === fieldKey(sink.write.field) &&
            object.join('.') === priorObject.slice(0, -1).join('.');
          for (const arm of arms) {
            const row: StatusWrite = {
              fromId: call.fromId,
              field: sink.write.field,
              value: arm.value,
              line: call.line,
              via: 'update-call',
              tableId: [...tables][0]!,
              ...(object?.length ? { object } : {}),
              ...(sink.write.operation ? { operation: sink.write.operation } : {}),
              ...(sink.write.unread ? { unread: sink.write.unread } : {}),
              ...(checked ? { checked: true as const } : {}),
              callAt: call.at,
              at: call.at,
              callEnd: call.end,
              ...(prior !== undefined ? { prior } : {}),
              ...(arm.when ? { when: arm.when } : {}),
            };
            rows.push(row);
            if (sink.forwarded && row.operation === 'create') newCreations.add(rowKey(row));
          }
        }
      }
      // An unread body keeps main's syntax-based candidate alongside its diagnostic. A known
      // parameter with an unreadable value, a proven negative, or conflicting targets replaces it.
      const readable = outcomes.filter((rows) => rows.length);
      const disagreement = readable.some((rows) => signature(rows) !== signature(readable[0]!));
      const legacy = old
        .filter((w) => site(w.fromId, w.callAt, w.callEnd) === id)
        .flatMap((w) => [...tablesOf(w)].map((tableId) => ({ ...w, tableId })));
      if (unreadBody)
        for (const w of old)
          if (site(w.fromId, w.callAt, w.callEnd) === id)
            w.unread = [...new Set([...(w.unread ?? []), 'prior' as const])];
      const contradictsLegacy = legacy.length > 0 && readable.some((rows) => signature(rows) !== signature(legacy));
      if (!(unreadBody && !unreadArgument && !knownNegative && !disagreement && !contradictsLegacy)) replaced.add(id);
      if (!complete) continue;
      if (outcomes.some((rows) => signature(rows) !== signature(outcomes[0]!))) {
        note('the production implementations disagree on the record, field or status');
        continue;
      }
      const start = writes.length;
      for (const first of outcomes[0]!) {
        const row = { ...first };
        const matching = outcomes.flatMap((rows) => rows.filter((w) => rowKey(w) === rowKey(row)));
        const unread = [...new Set(matching.flatMap((w) => w.unread ?? []))];
        if (unread.length) row.unread = unread;
        if (!matching.every((w) => w.checked === row.checked)) {
          delete row.checked;
          row.unread = ['prior'];
        }
        if (!matching.every((w) => w.operation === row.operation)) delete row.operation;
        const priors = new Set(
          outcomes.flatMap((rows) => rows.filter((w) => rowKey(w) === rowKey(row)).map((w) => w.prior)),
        );
        if (priors.size === 1) writes.push(row);
        else {
          const { prior: _prior, ...shared } = row;
          writes.push(shared);
        }
      }
      // A new partial-read note belongs to this literal creation call, never an opaque caller above it.
      if (writes.slice(start).some((row) => row.operation === 'create' && newCreations.has(rowKey(row))))
        for (const { reason, target } of pending) report(call, reason, target);
    }
    const resolved = [
      ...old.filter((w) => w.callAt === undefined || !replaced.has(site(w.fromId, w.callAt, w.callEnd))),
      ...writes,
    ];
    const readCache = new Map<string, Set<string>>();
    const readsBy = new Map<string, string[]>();
    for (const edge of edges)
      if (edge.kind === 'reads' && nodes.get(edge.to)?.kind === 'table')
        readsBy.set(edge.from, [...(readsBy.get(edge.from) ?? []), edge.to]);
    const readTables = (id: string, depth = 2, seen = new Set<string>()): Set<string> => {
      if (depth === 2 && readCache.has(id)) return readCache.get(id)!;
      const tables = new Set<string>(readsBy.get(id) ?? []);
      if (seen.has(id)) return tables;
      seen.add(id);
      for (const edge of out.get(id) ?? []) {
        if (edge.kind === 'calls' && depth > 0 && !edge.meta?.deferred)
          for (const table of readTables(edge.to, depth - 1, seen)) tables.add(table);
      }
      if (depth === 2) readCache.set(id, tables);
      return tables;
    };
    const identity = (n: AstNode | undefined) => chain(property(n, 'id') ?? n).join('.');
    for (const w of resolved) {
      if (!w.object?.length) continue;
      const writer = (callsByFunction.get(w.fromId) ?? []).find((c) => c.at === w.callAt && c.end === w.callEnd);
      const tables = tablesOf(w);
      if (!writer || tables.size !== 1 || !identity(writer.args[0])) continue;
      for (const [name, bound] of writer.scope) {
        let init = bound;
        while (init?.type === 'AwaitExpression') init = bare(init.argument);
        if (
          init?.type !== 'CallExpression' ||
          identity((init.arguments as AstNode[])?.[0]) !== identity(writer.args[0])
        )
          continue;
        const load = (callsByFunction.get(w.fromId) ?? []).find((c) => c.at === init!.start && c.end === init!.end);
        if (!load || !/^(get|find|load|fetch|read|lookup|select)/i.test(load.callee.at(-1)!)) continue;
        const targets = targetsFor(load);
        const reads =
          load.callee[0] === 'db' && load.callee.length === 3
            ? [new Set([`${w.fromId.split('::')[0]}::table::${load.callee[1]}`])]
            : targets.every((t) => !t.meta.deferred)
              ? targets.map((t) => readTables(t.to))
              : [];
        if (reads.length && reads.every((set) => set.size === 1 && set.has([...tables][0]!)))
          (w.aliases ??= []).push([name]);
      }
    }
    for (const w of resolved) {
      if (w.via !== 'assignment' || !w.object?.length) continue;
      const operations = new Set(
        (callsByFunction.get(w.fromId) ?? [])
          .filter(
            (c) =>
              c.callee[0] === 'db' && c.callee.length === 3 && chain(c.args.at(-1)).join('.') === w.object!.join('.'),
          )
          .map((c) =>
            /^(insert|create)$/.test(c.callee.at(-1)!)
              ? ('create' as const)
              : /^(update|patch)$/.test(c.callee.at(-1)!)
                ? ('update' as const)
                : undefined,
          ),
      );
      if (operations.size === 1) w.operation = [...operations][0];
    }
    for (const w of resolved) {
      if (!w.object?.length || w.operation === 'create') continue;
      const priors = new Set<string>();
      const writer = (callsByFunction.get(w.fromId) ?? []).find((c) => c.at === w.callAt && c.end === w.callEnd);
      for (const call of callsByFunction.get(w.fromId) ?? []) {
        if (
          !/^(require|assert|ensure|guard)/i.test(call.callee.at(-1)!) ||
          call.line > w.line ||
          (w.callAt !== undefined && call.at >= w.callAt)
        )
          continue;
        if (!call.path.every((part) => writer?.path.includes(part))) continue;
        for (const target of targetsFor(call))
          for (const guard of this.guards.get(target.to) ?? []) {
            const object = [...chain(call.args[guard.object.index]), ...guard.object.path];
            if (fieldKey(guard.field) === fieldKey(w.field) && object.join('.') === w.object.join('.')) {
              priors.add(guard.value);
              w.checked = true;
            }
          }
      }
      if (w.prior === undefined && priors.size === 1) w.prior = [...priors][0];
    }
    return resolved;
  }
}
