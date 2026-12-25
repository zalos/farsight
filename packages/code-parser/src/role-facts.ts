/** Role constants and refusing role predicates; retained only until graph linking. */
import type { GraphNode, GraphEdge } from '@farsight/graph';
import { walk, isNode, type AstNode } from './walk.js';
import { refusalOf } from './preconditions.js';

type Imports = Map<string, Map<string, { file: string; name: string }>>;
type Reexports = Map<string, { stars: string[]; named: Map<string, { file: string; name: string }> }>;
type Scope = Map<string, AstNode | undefined>;
interface Context {
  file: string;
  scope: Scope;
  source: string;
  line: (offset: number) => number;
}
interface Call {
  from: string;
  at: number;
  end: number;
  callee: string[];
  args: AstNode[];
  ctx: Context;
}
interface Check {
  from: string;
  at: number;
  end: number;
  test: AstNode;
  ref?: AstNode;
  ctx: Context;
}
interface Definition {
  roleIndices: number[];
  roleBody: boolean;
}
const bare = (n: unknown): AstNode | undefined => {
  let x = isNode(n) ? n : undefined;
  while (
    x &&
    [
      'TSAsExpression',
      'TSSatisfiesExpression',
      'TSNonNullExpression',
      'ParenthesizedExpression',
      'ChainExpression',
      'AwaitExpression',
    ].includes(x.type)
  )
    x = (x.expression ?? x.argument) as AstNode;
  return x;
};
const key = (n: unknown) =>
  isNode(n) ? (typeof n.name === 'string' ? n.name : typeof n.value === 'string' ? n.value : undefined) : undefined;
const chain = (n: unknown): string[] => {
  const x = bare(n);
  if (!x) return [];
  if (x.type === 'Identifier') return [String(x.name)];
  if (x.type !== 'MemberExpression' && x.type !== 'StaticMemberExpression') return [];
  const p = x.computed
    ? isNode(x.property) && typeof x.property.value === 'string'
      ? x.property.value
      : undefined
    : key(x.property);
  const root = chain(x.object);
  return root.length && p ? [...root, p] : [];
};
const names = (n: unknown): string[] => {
  if (!isNode(n)) return [];
  if (n.type === 'Identifier') return [String(n.name)];
  if (n.type === 'AssignmentPattern') return names(n.left);
  if (n.type === 'RestElement') return names(n.argument);
  if (n.type === 'ObjectPattern')
    return ((n.properties as AstNode[]) ?? []).flatMap((p) => names(p.type === 'Property' ? p.value : p));
  if (n.type === 'ArrayPattern') return ((n.elements as AstNode[]) ?? []).flatMap(names);
  return [];
};
const roleValue = (n: unknown) => {
  const c = chain(n);
  return c.length > 0 && /^(role|roles)$/i.test(c.at(-1)!);
};
/** Return only an allow-list expression, never the role a refusal excludes. */
function allowRef(n: unknown, refuses = true): AstNode | undefined {
  const x = bare(n);
  if (!x) return undefined;
  if (x.type === 'UnaryExpression' && x.operator === '!') return allowRef(x.argument, !refuses);
  if (x.type === 'BinaryExpression' && ['===', '==', '!==', '!='].includes(String(x.operator))) {
    if ((x.operator === '!==' || x.operator === '!=') !== refuses) return undefined;
    if (roleValue(x.left)) return bare(x.right);
    if (roleValue(x.right)) return bare(x.left);
  }
  if (x.type === 'CallExpression' && !refuses && isNode(x.callee) && chain(x.callee).at(-1) === 'includes') {
    const receiver = bare(x.callee.object);
    const arg = ((x.arguments as AstNode[]) ?? [])[0];
    if (roleValue(receiver)) return bare(arg);
    if (roleValue(arg)) return receiver;
  }
  return undefined;
}
function hasRole(n: unknown, callers: Set<string>): boolean {
  let found = false;
  walk(n, (x) => {
    if (roleValue(x) && callers.has(chain(x)[0]!)) found = true;
  });
  return found;
}
function prop(obj: AstNode, name: string): AstNode | undefined {
  let value: AstNode | undefined;
  for (const p of (obj.properties as AstNode[]) ?? []) {
    if (p.type !== 'Property' || (p.computed && typeof (p.key as AstNode)?.value !== 'string')) {
      value = undefined;
      continue;
    }
    if (key(p.key) === name) value = bare(p.value);
  }
  return value;
}

export class RoleFacts {
  private modules = new Map<string, Scope>();
  private exports = new Map<string, Map<string, string>>();
  private namespaces = new Map<string, Set<string>>();
  private definitions = new Map<string, Definition>();
  private calls: Call[] = [];
  private checks: Check[] = [];
  private targets = new Map<string, Set<string>>();
  constructor(
    private imports: Imports,
    private reexports: Reexports,
  ) {}
  linkCall(from: string, to: string, at: number, end: number): void {
    const k = `${from}|${at}|${end}`;
    const set = this.targets.get(k) ?? new Set();
    set.add(to);
    this.targets.set(k, set);
  }
  addModule(program: AstNode, file: string): void {
    const scope: Scope = new Map(),
      exported = new Map<string, string>();
    const namespaces = new Set<string>();
    for (const statement of (program.body as AstNode[]) ?? []) {
      if (statement.type === 'ImportDeclaration')
        for (const spec of (statement.specifiers as AstNode[]) ?? []) {
          if (spec.type === 'ImportNamespaceSpecifier' && key(spec.local)) namespaces.add(key(spec.local)!);
        }
      const exp = statement.type === 'ExportNamedDeclaration';
      const n = exp ? (statement.declaration as AstNode) : statement;
      if (n?.type === 'VariableDeclaration')
        for (const d of (n.declarations as AstNode[]) ?? [])
          for (const name of names(d.id)) {
            scope.set(
              name,
              n.kind === 'const' && isNode(d.id) && d.id.type === 'Identifier' ? bare(d.init) : undefined,
            );
            if (exp) exported.set(name, name);
          }
      if (exp && !statement.source)
        for (const s of (statement.specifiers as AstNode[]) ?? []) {
          const a = key(s.exported),
            b = key(s.local);
          if (a && b) exported.set(a, b);
        }
    }
    walk(program, (n) => {
      if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
        const root = chain(n.left ?? n.argument)[0];
        if (root && scope.has(root)) scope.set(root, undefined);
      }
    });
    this.modules.set(file, scope);
    this.exports.set(file, exported);
    this.namespaces.set(file, namespaces);
  }
  addFunction(
    declaration: AstNode,
    body: AstNode | null,
    from: string,
    source: string,
    line: (at: number) => number,
    file = from.split('::')[1]!,
  ): void {
    if (!body) return;
    const fn =
      declaration.type === 'MethodDefinition'
        ? bare(declaration.value)
        : declaration.type === 'VariableDeclarator'
          ? bare(declaration.init)
          : declaration;
    const params = ((fn?.params as AstNode[]) ?? []).map((p) => names(p)[0] ?? '');
    // A record's internal role is not evidence about the caller's access. Keep
    // direct checks to caller-shaped inputs (including the request/session owner).
    const callers = new Set(
      params.filter(
        (name, i) =>
          /^(principal|user|caller|actor|identity|session|auth|roles?|req|request|ctx|context)$/i.test(name) ||
          /\b(Principal|User|Caller|Actor|Identity|Session|AuthContext)\b/.test(
            source.slice(
              ((fn?.params as AstNode[]) ?? [])[i]?.start ?? 0,
              ((fn?.params as AstNode[]) ?? [])[i]?.end ?? 0,
            ),
          ),
      ),
    );
    const scope: Scope = new Map(params.filter(Boolean).map((p) => [p, undefined]));
    walk(body, (n, parents) => {
      if (n.type === 'FunctionDeclaration') return false;
      if (n.type === 'VariableDeclarator')
        for (const name of names(n.id))
          scope.set(
            name,
            parents.at(-1)?.kind === 'const' && parents.at(-2) === body && isNode(n.id) && n.id.type === 'Identifier'
              ? bare(n.init)
              : undefined,
          );
      if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
        const root = chain(n.left ?? n.argument)[0];
        if (root) scope.set(root, undefined);
      }
      if (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression')
        for (const p of (n.params as AstNode[]) ?? []) for (const name of names(p)) scope.set(name, undefined);
    });
    const ctx = { file, scope, source, line };
    const indices = new Set<number>();
    let roleBody = false;
    walk(body, (n) => {
      if (n.type === 'FunctionDeclaration') return false;
      if (n.type === 'CallExpression') {
        const callee = chain(n.callee),
          args = (n.arguments as AstNode[]) ?? [];
        if (callee.length) this.calls.push({ from, at: n.start ?? 0, end: n.end ?? 0, callee, args, ctx });
        if (callee.at(-1) === 'includes' && isNode(n.callee) && roleValue(args[0])) {
          const receiver = chain(n.callee.object);
          const i = params.indexOf(receiver[0] ?? '');
          if (receiver.length === 1 && i >= 0) indices.add(i);
        }
      }
      if (n.type !== 'IfStatement') return;
      const yes = refusalOf(n.consequent as AstNode),
        no = refusalOf(n.alternate as AstNode);
      if ((yes?.refusal === 'push' || yes?.bare) && (!no || no.refusal === 'push' || no.bare)) return;
      if ((!yes && !no) || !hasRole(n.test, callers)) return;
      roleBody = true;
      const ref =
        yes && !yes.bare && yes.refusal !== 'push'
          ? allowRef(n.test)
          : no && !no.bare && no.refusal !== 'push'
            ? allowRef(n.test, false)
            : undefined;
      this.checks.push({ from, at: n.start ?? 0, end: n.end ?? 0, test: n.test as AstNode, ref, ctx });
    });
    params.forEach((p, i) => {
      if (/^(allowed|required|accepted)?roles$/i.test(p)) indices.add(i);
    });
    this.definitions.set(from, { roleIndices: [...indices], roleBody });
  }
  private lookup(
    file: string,
    name: string,
    exported = false,
    seen = new Set<string>(),
  ): { file: string; name: string; node: AstNode } | undefined {
    const id = `${file}|${name}|${exported}`;
    if (seen.has(id)) return undefined;
    seen.add(id);
    const local = exported ? this.exports.get(file)?.get(name) : name;
    if (local && this.modules.get(file)?.has(local)) {
      const node = this.modules.get(file)!.get(local);
      return node ? { file, name: local, node } : undefined;
    }
    if (!exported) {
      const imp = this.imports.get(file)?.get(name);
      if (imp && imp.name !== '*') return this.lookup(imp.file, imp.name, true, seen);
    }
    const re = this.reexports.get(file),
      named = re?.named.get(name);
    if (named) return this.lookup(named.file, named.name, true, seen);
    const hits = (re?.stars ?? []).flatMap((star) => {
      const hit = this.lookup(star, name, true, seen);
      return hit ? [hit] : [];
    });
    const unique = [...new Map(hits.map((hit) => [`${hit.file}|${hit.name}`, hit])).values()];
    return unique.length === 1 ? unique[0] : undefined;
  }
  private read(expr: AstNode, ctx: Context): { values: string[]; from: string; via?: string } | undefined {
    const trace: string[] = [];
    const visit = (
      input: AstNode | undefined,
      file: string,
      scope: Scope,
      path: string[] = [],
      hops = 0,
      seen = new Set<string>(),
    ): string[] | undefined => {
      const n = bare(input);
      if (!n) return undefined;
      if (n.type === 'ObjectExpression' && path.length)
        return visit(prop(n, path[0]!), file, scope, path.slice(1), hops, seen);
      if (path.length === 0 && (n.type === 'Literal' || n.type === 'StringLiteral') && typeof n.value === 'string')
        return [n.value];
      if (n.type === 'ArrayExpression' && !path.length) {
        const parts = ((n.elements as AstNode[]) ?? []).map((e) => visit(e, file, scope, [], hops, new Set(seen)));
        return parts.length && parts.every((x): x is string[] => !!x) ? [...new Set(parts.flat())] : undefined;
      }
      const c = chain(n);
      if (!c.length || hops > 2) return undefined;
      let name = c[0]!,
        rest = [...c.slice(1), ...path];
      let hit: { file: string; name: string; node: AstNode } | undefined;
      if (scope.has(name)) {
        const node = scope.get(name);
        if (!node) return undefined;
        hit = { file, name, node };
      } else {
        const imp = this.imports.get(file)?.get(name);
        if (imp && this.namespaces.get(file)?.has(name)) {
          if (!rest.length) return undefined;
          name = rest[0]!;
          rest = rest.slice(1);
          hit = this.lookup(imp.file, name, true);
        } else hit = this.lookup(file, name);
      }
      if (!hit) return undefined;
      const id = `${hit.file}|${hit.name}|${rest.join('.')}`;
      if (seen.has(id)) return undefined;
      seen.add(id);
      const label = [...c, ...path].join('.');
      if (trace.at(-1) !== label) trace.push(label);
      if (hit.file !== file && (rest.length || hit.name !== name))
        trace.push(`${hit.file}:${[hit.name, ...rest].join('.')}`);
      return visit(hit.node, hit.file, hit.file === ctx.file ? ctx.scope : new Map(), rest, hops + 1, seen);
    };
    const values = visit(expr, ctx.file, ctx.scope);
    return values
      ? {
          values,
          from: trace[0] || `${ctx.file}:${ctx.line(expr.start ?? 0)}`,
          ...(trace.length > 1 ? { via: trace.join(' → ') } : {}),
        }
      : undefined;
  }
  link(repo: string, nodes: Map<string, GraphNode>, edges: GraphEdge[]): number {
    let count = 0;
    const targets = (call: Call) => this.targets.get(`${call.from}|${call.at}|${call.end}`);
    const helpers = new Set<string>();
    for (const [id, definition] of this.definitions) {
      const n = nodes.get(id);
      if (!n) continue;
      if (
        (n.kind === 'guard' && (/role/i.test(n.name.split(': ')[0]!) || definition.roleBody)) ||
        (/^(require|assert|ensure|guard).*role/i.test(n.name.split(': ')[0]!) && definition.roleBody)
      )
        helpers.add(id);
    }
    const add = (guard: GraphNode, action: string, meta: NonNullable<GraphEdge['meta']>) => {
      const have = edges.find((e) => e.kind === 'guards' && e.from === guard.id && e.to === action);
      if (have) have.meta = { ...have.meta, ...meta };
      else edges.push({ id: `role:${guard.id}:${action}`, kind: 'guards', from: guard.id, to: action, meta });
      for (const route of [...edges].filter(
        (e) => e.kind === 'calls' && e.to === action && nodes.get(e.from)?.kind === 'route',
      )) {
        const inherited = edges.find((e) => e.kind === 'guards' && e.from === guard.id && e.to === route.from);
        if (inherited) inherited.meta = { ...inherited.meta, ...meta, handler: action };
        else
          edges.push({
            id: `role:${guard.id}:${route.from}`,
            kind: 'guards',
            from: guard.id,
            to: route.from,
            meta: { ...meta, handler: action },
          });
      }
      count++;
    };
    for (const id of helpers) {
      const g = nodes.get(id)!,
        definition = this.definitions.get(id)!;
      g.kind = 'guard';
      for (const call of this.calls) {
        const linked = targets(call);
        if (linked ? !linked.has(id) : call.callee.at(-1) !== g.name.split(': ')[0]!.split('.').at(-1)) continue;
        const indices = definition.roleIndices.length ? definition.roleIndices : [call.args.length - 1];
        const read = indices.map((i) => (call.args[i] ? this.read(call.args[i]!, call.ctx) : undefined));
        const known = read.length > 0 && read.every(Boolean);
        const values = known ? [...new Set(read.flatMap((x) => x!.values))] : [];
        add(g, call.from, {
          requires: values.join(', '),
          ...(known
            ? {
                requiresFrom: read.map((x) => x!.from).join(' + '),
                ...(read.some((x) => x?.via) ? { requiresVia: read.map((x) => x!.via ?? x!.from).join(' + ') } : {}),
              }
            : {}),
        });
      }
    }
    for (const check of this.checks) {
      if (helpers.has(check.from)) continue;
      const read = check.ref ? this.read(check.ref, check.ctx) : undefined;
      const id = `${repo}::guard::${check.ctx.file}::role-check:${check.at}`;
      const g: GraphNode = {
        id,
        kind: 'guard',
        name: check.ctx.source.slice(check.test.start ?? check.at, check.test.end ?? check.end),
        tags: ['auth', 'role-check'],
        loc: { repo, path: check.ctx.file, line: check.ctx.line(check.at), endLine: check.ctx.line(check.end) },
        snippet: check.ctx.source.slice(check.at, check.end),
      };
      nodes.set(id, g);
      add(g, check.from, {
        requires: read?.values.join(', ') ?? '',
        ...(read ? { requiresFrom: read.from, ...(read.via ? { requiresVia: read.via } : {}) } : {}),
      });
    }
    return count;
  }
}
