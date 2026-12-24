/** Parameter-to-column summaries. Kept only during extraction; the graph retains ordinary lifecycle moves. */
import type { GraphEdge, GraphNode } from '@farsight/graph';
import { STATUS_KEY, literalArms, type StatusWrite } from './lifecycle.js';
import { currentRead } from './repository.js';
import { isNode, walk, type AstNode } from './walk.js';

type Imports = Map<string, Map<string, { file: string; name: string }>>;
type Reexports = Map<string, { stars: string[]; named: Map<string, { file: string; name: string }> }>;
type Scope = Map<string, AstNode | undefined>;
interface Parameter {
  index: number;
  path: string[];
}
interface Sink {
  write: StatusWrite;
  value: Parameter;
  prior?: Parameter;
}
interface Call {
  fromId: string;
  file: string;
  at: number;
  line: number;
  callee: string[];
  args: AstNode[];
  source: string;
  scope: Scope;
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
function chain(n: unknown): string[] {
  const x = bare(n);
  if (!x) return [];
  if (x.type === 'Identifier') return [String(x.name)];
  if (x.type === 'ThisExpression') return ['this'];
  if (x.type !== 'MemberExpression' && x.type !== 'StaticMemberExpression') return [];
  const p = x.computed
    ? isNode(x.property) && typeof x.property.value === 'string'
      ? x.property.value
      : undefined
    : key(x.property);
  const base = chain(x.object);
  return base.length && p ? [...base, p] : [];
}

function property(n: unknown, name: string): AstNode | undefined {
  const obj = bare(n);
  if (obj?.type !== 'ObjectExpression') return undefined;
  let value: AstNode | undefined;
  for (const p of (obj.properties as AstNode[]) ?? []) {
    // A spread or a dynamic key might replace the property, so leave it unread.
    if (p.type !== 'Property' || (p.computed && !isNode(p.key))) return undefined;
    if (p.computed && typeof (p.key as AstNode).value !== 'string') return undefined;
    if (key(p.key) === name) value = bare(p.value);
  }
  return value;
}

const isFunction = (n: AstNode) => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type);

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

export class StatusMethods {
  private modules = new Map<string, Scope>();
  private namespaces = new Map<string, Set<string>>();
  private sinks = new Map<string, Sink[]>();
  private calls: Call[] = [];
  private targets = new Map<string, Map<string, { to: string; meta: { deferred: boolean } }>>();

  constructor(
    private imports: Imports,
    private reexports: Reexports,
  ) {}

  /** Before relationship deduplication, even when public occurrence evidence is disabled. */
  linkCall(fromId: string, to: string, at: number, deferred: boolean): void {
    const id = `${fromId}|${at}`;
    const targets = this.targets.get(id) ?? new Map();
    targets.set(to, { to, meta: { deferred } });
    this.targets.set(id, targets);
  }

  addModule(program: AstNode, file: string): void {
    const scope: Scope = new Map();
    const namespaces = new Set<string>();
    for (const statement of (program.body as AstNode[]) ?? []) {
      const n =
        statement.type === 'ExportNamedDeclaration' && isNode(statement.declaration)
          ? statement.declaration
          : statement;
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
      if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
        const name = chain(n.left ?? n.argument)[0];
        if (name && scope.has(name)) scope.set(name, undefined);
      }
    });
    this.modules.set(file, scope);
    this.namespaces.set(file, namespaces);
  }

  addFunction(
    declaration: AstNode,
    body: AstNode | null,
    fromId: string,
    source: string,
    line: (at: number) => number,
  ): void {
    if (!body) return;
    const fn =
      declaration.type === 'MethodDefinition'
        ? bare(declaration.value)
        : declaration.type === 'VariableDeclarator'
          ? bare(declaration.init)
          : declaration;
    const params = (fn?.params as AstNode[]) ?? [];
    const names = params.map((p) => (p.type === 'Identifier' ? String(p.name) : undefined));
    const scope: Scope = new Map(params.flatMap((p) => bindings(p).map((name) => [name, undefined] as const)));
    const invalid = new Set<string>();
    walk(body, (n, parents) => {
      if (isFunction(n)) {
        for (const name of bindings(n.id)) scope.set(name, undefined);
        const parent = parents.at(-1);
        if (parent?.type !== 'CallExpression' || !((parent.arguments as AstNode[]) ?? []).includes(n)) return false;
        for (const p of (n.params as AstNode[]) ?? [])
          for (const name of bindings(p)) {
            scope.set(name, undefined);
            invalid.add(name);
          }
      }
      if (n.type === 'VariableDeclarator') {
        const decl = parents.at(-1);
        const direct = parents.at(-2) === body && decl?.kind === 'const';
        for (const name of bindings(n.id)) {
          if (names.includes(name)) invalid.add(name);
          scope.set(name, direct && !scope.has(name) ? bare(n.init) : undefined);
        }
      }
      if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
        const name = chain(n.left ?? n.argument)[0];
        if (name) {
          invalid.add(name);
          scope.set(name, undefined);
        }
      }
    });
    const param = (n: unknown): Parameter | undefined => {
      const c = chain(n);
      const index = names.indexOf(c[0]);
      return index >= 0 && c[0] && !invalid.has(c[0]) ? { index, path: c.slice(1) } : undefined;
    };
    const file = fromId.split('::')[1]!;
    const found: Sink[] = [];
    walk(body, (n, parents) => {
      if (isFunction(n)) {
        const parent = parents.at(-1);
        if (parent?.type !== 'CallExpression' || !((parent.arguments as AstNode[]) ?? []).includes(n)) return false;
      }
      if (n.type === 'AssignmentExpression' && n.operator === '=') {
        const c = chain(n.left);
        const field = c.at(-1);
        const value = param(n.right);
        if (c.length > 1 && field && STATUS_KEY.test(field) && value)
          found.push({ write: { fromId, field, value: '', line: line(n.start ?? 0), via: 'assignment' }, value });
      }
      if (n.type === 'CallExpression') {
        const callee = chain(n.callee);
        const args = (n.arguments as AstNode[]) ?? [];
        if (callee.length)
          this.calls.push({ fromId, file, at: n.start ?? 0, line: line(n.start ?? 0), callee, args, source, scope });
        if (/^(update|patch|upsert|insert|create)$/.test(callee.at(-1) ?? '')) {
          const objs = args.filter((a) => a.type === 'ObjectExpression');
          const patch = objs.at(-1);
          for (const p of (patch?.properties as AstNode[]) ?? []) {
            const field = key(p.key);
            const value = field ? param(property(patch, field)) : undefined;
            if (p.type !== 'Property' || p.computed || !field || !STATUS_KEY.test(field) || !value) continue;
            const priors = objs
              .slice(0, -1)
              .map((o) => param(property(o, field)))
              .filter((p): p is Parameter => !!p);
            found.push({
              write: { fromId, field, value: '', line: line(n.start ?? 0), via: 'update-call', callee },
              value,
              ...(priors.length === 1 ? { prior: priors[0] } : {}),
            });
          }
        }
      }
      // SQL templates bind interpolations by position; query strings bind $n to the driver's array.
      if (!['Literal', 'StringLiteral', 'TemplateLiteral'].includes(n.type)) return;
      const expressions = (n.expressions as AstNode[]) ?? [];
      const text =
        n.type === 'TemplateLiteral'
          ? ((n.quasis as AstNode[]) ?? [])
              .map(
                (q, i) =>
                  `${(q.value as { cooked?: string })?.cooked ?? ''}${i < expressions.length ? `$${i + 1}` : ''}`,
              )
              .join('')
          : typeof n.value === 'string'
            ? n.value
            : '';
      if (!/\b(update|insert)\b/i.test(text)) return;
      const parent = parents.at(-1);
      const args = parent?.type === 'CallExpression' ? ((parent.arguments as AstNode[]) ?? []) : [];
      const array = args.find((a) => a.type === 'ArrayExpression');
      const values = expressions.length ? expressions : ((array?.elements as AstNode[]) ?? []);
      for (const m of text.matchAll(/\binsert\s+into\s+([\w."`]+)\s*\(([^)]+)\)\s*values\s*\(([^)]+)\)/gi)) {
        const columns = m[2]!.split(',').map((s) => s.trim().replace(/["`]/g, ''));
        const slots = m[3]!.split(',').map((s) => /^\s*\$(\d+)\s*$/.exec(s));
        for (const [i, field] of columns.entries()) {
          const slot = slots[i];
          const value = slot ? param(values[Number(slot[1]) - 1]) : undefined;
          if (STATUS_KEY.test(field) && value)
            found.push({
              write: {
                fromId,
                field,
                value: '',
                line: line(n.start ?? 0),
                via: 'sql',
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
        const slots = (s: string) =>
          [...s.matchAll(/\b(\w+)\s*=\s*\$(\d+)\b(?!\s*[+|])/g)]
            .filter((x) => STATUS_KEY.test(x[1]!))
            .map((x) => ({ field: x[1]!, ref: param(values[Number(x[2]) - 1]) }));
        for (const s of slots(set!)) {
          if (!s.ref) continue;
          const priors = slots(where).filter((p) => p.field === s.field && p.ref);
          found.push({
            write: {
              fromId,
              field: s.field,
              value: '',
              line: line(n.start ?? 0),
              via: 'sql',
              table: m[1]!.replace(/["`]/g, '').split('.').pop()!.toLowerCase(),
            },
            value: s.ref,
            ...(priors.length === 1 ? { prior: priors[0]!.ref } : {}),
          });
        }
      }
    });
    this.sinks.set(fromId, found);
  }

  private lookup(file: string, name: string, seen = new Set<string>()): { file: string; node: AstNode } | undefined {
    const id = `${file}::${name}`;
    if (seen.has(id) || seen.size > 16) return undefined;
    seen.add(id);
    const scope = this.modules.get(file);
    if (scope?.has(name)) {
      const node = scope.get(name);
      return node ? { file, node } : undefined;
    }
    const re = this.reexports.get(file);
    const named = re?.named.get(name);
    if (named) return this.lookup(named.file, named.name, seen);
    const hits = (re?.stars ?? []).flatMap((f) => this.lookup(f, name, new Set(seen)) ?? []);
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
  ): StatusWrite[] {
    const out = new Map<string, GraphEdge[]>();
    for (const e of edges) if (e.kind === 'calls') out.set(e.from, [...(out.get(e.from) ?? []), e]);
    const replaced = new Set<string>();
    const writes: StatusWrite[] = [];
    for (const call of this.calls) {
      const tail = call.callee.at(-1)!;
      const recorded = this.targets.get(`${call.fromId}|${call.at}`);
      const targets = recorded
        ? [...recorded.values()]
        : (out.get(call.fromId) ?? []).filter((e) => {
            const name = nodes.get(e.to)?.name;
            const matches = name === tail || name?.endsWith(`.${tail}`);
            return (
              matches &&
              (e.occurrences?.length
                ? e.occurrences.some((o) => o.span?.start === call.at)
                : e.meta?.line === call.line)
            );
          });
      if (
        !targets.length ||
        (call.callee[0] === 'db' && call.callee.length === 3 && /^(update|patch|upsert|insert|create)$/.test(tail))
      )
        continue;
      replaced.add(`${call.fromId}|${call.at}`);
      if (targets.length !== 1 || targets[0]!.meta?.deferred) continue;
      for (const sink of this.sinks.get(targets[0]!.to) ?? []) {
        let tables = tablesOf(sink.write);
        if (!tables.size && sink.write.via === 'assignment') tables = tablesOf({ ...sink.write, fromId: call.fromId });
        if (tables.size !== 1) continue;
        const argument = (ref: Parameter) => {
          let n = call.args[ref.index];
          for (const p of ref.path) n = property(n, p);
          return n;
        };
        const arms = literalArms(bare(argument(sink.value)), call.source, (n) => this.value(n, call));
        if (!arms.length) {
          const node = nodes.get(call.fromId);
          if (node && !node.tags.includes('unresolved:status-write')) node.tags.push('unresolved:status-write');
          currentRead()?.report({
            code: 'unsupported',
            severity: 'warning',
            adapter: 'ts-js',
            path: call.file,
            line: call.line,
            nodeId: call.fromId,
            reason: 'status-write',
            message: `Status argument to ${call.callee.join('.')} was not read; no lifecycle transition was inferred from this call.`,
          });
          continue;
        }
        const prior = sink.prior ? this.value(argument(sink.prior), call) : undefined;
        for (const arm of arms)
          writes.push({
            fromId: call.fromId,
            field: sink.write.field,
            value: arm.value,
            line: call.line,
            via: 'update-call',
            table: [...tables][0]!.split('::').pop()!,
            ...(sink.prior ? { prior: prior ?? null } : {}),
            ...(arm.when ? { when: arm.when } : {}),
          });
      }
    }
    return [...old.filter((w) => w.callAt === undefined || !replaced.has(`${w.fromId}|${w.callAt}`)), ...writes];
  }
}
