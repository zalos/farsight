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
  conditional: boolean;
  when?: string;
  ctx: Context;
}
interface Check {
  from: string;
  at: number;
  end: number;
  test: AstNode;
  conditional: boolean;
  refuses: boolean;
  when?: string;
  callers: Set<string>;
  ref?: AstNode;
  ctx: Context;
}
interface Definition {
  params: string[];
  rest: Set<number>;
  returns: AstNode[];
  checks: Check[];
  ctx: Context;
  callers: Set<string>;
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
const roleValue = (n: unknown, callers?: Set<string>) => {
  const c = chain(n),
    root = c[0] ?? '';
  if (!c.length || !/^(role|roles)$/.test(c.at(-1)!)) return false;
  if (callers && !callers.has(root)) return false;
  if (c.length === 1) return root === 'roles' || root === 'role';
  if (/^(req|request|ctx|context)$/i.test(root))
    return (
      c.length === 2 ||
      (c.length > 2 &&
        /^(user|principal|session|auth)$/.test(c[1]!) &&
        !c.some((x) => /^(body|params|query|payload|target)$/.test(x)))
    );
  return !/^(role|roles)$/.test(root);
};
/** Only an allow-list expression; a refusal's denied role is never an allowed role. */
function allowRef(n: unknown, refuses = true, callers?: Set<string>): AstNode | undefined {
  const x = bare(n);
  if (!x) return undefined;
  if (x.type === 'UnaryExpression' && x.operator === '!') return allowRef(x.argument, !refuses, callers);
  if (x.type === 'BinaryExpression' && ['===', '==', '!==', '!='].includes(String(x.operator))) {
    if ((x.operator === '!==' || x.operator === '!=') !== refuses) return undefined;
    if (roleValue(x.left, callers)) return bare(x.right);
    if (roleValue(x.right, callers)) return bare(x.left);
  }
  if (x.type !== 'CallExpression' || refuses || !isNode(x.callee)) return undefined;
  const receiver = bare(x.callee.object),
    arg = ((x.arguments as AstNode[]) ?? [])[0];
  if (chain(x.callee).at(-1) === 'includes') {
    if (roleValue(arg, callers)) return receiver;
    if (roleValue(receiver, callers)) return bare(arg);
  }
  if (chain(x.callee).at(-1) === 'some') {
    const fn = bare(arg),
      p = key(((fn?.params as AstNode[]) ?? [])[0]),
      body = bare(fn?.body);
    if (!p || body?.type !== 'CallExpression' || !isNode(body.callee) || chain(body.callee).at(-1) !== 'includes')
      return undefined;
    const other = bare(body.callee.object),
      v = ((body.arguments as AstNode[]) ?? [])[0];
    if (key(v) !== p) return undefined;
    if (roleValue(receiver, callers)) return other;
    if (roleValue(other, callers)) return receiver;
  }
  return undefined;
}
function hasRole(n: unknown, callers: Set<string>): boolean {
  let found = false;
  walk(n, (x) => {
    if (roleValue(x, callers)) found = true;
  });
  return found;
}
/** A preceding successful exit can bypass the final refusal in this arm. */
function certainRefusal(arm: AstNode | undefined) {
  const refusal = refusalOf(arm);
  if (!refusal) return undefined;
  const statements = arm?.type === 'BlockStatement' ? ((arm.body as AstNode[]) ?? []) : [arm];
  let escapes = false;
  for (const st of statements.slice(0, -1))
    walk(st, (n) => {
      if (/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type)) return false;
      if (n.type === 'ReturnStatement' || n.type === 'BreakStatement' || n.type === 'ContinueStatement') escapes = true;
    });
  return escapes ? undefined : refusal;
}
function conditionOf(parents: AstNode[], source: string): { conditional: boolean; when?: string } {
  const branches = parents.filter((p) =>
    /^(IfStatement|ConditionalExpression|LogicalExpression|For|While|DoWhile|Switch|Catch)/.test(p.type),
  );
  const parts = branches.flatMap((branch) => {
    const test = (branch.test ?? branch.left) as AstNode | undefined;
    if (test?.start === undefined || test.end === undefined) return [];
    const text = source.slice(test.start, test.end);
    return [parents.includes(branch.alternate as AstNode) ? `not (${text})` : text];
  });
  const text = parts.join(' and ');
  return { conditional: branches.length > 0, ...(text && text.length <= 100 ? { when: text } : {}) };
}
/** A sole returned wrapper runs the action body; sibling registered callbacks belong to their own actions. */
function bodyCallbacks(body: AstNode) {
  const callbacks = new Set<AstNode>(),
    bodies = new Set([body]);
  const visit = (body: AstNode) => {
    let expr = body;
    if (body.type === 'BlockStatement') {
      const statements = (body.body as AstNode[]) ?? [];
      if (statements.length !== 1 || statements[0]?.type !== 'ReturnStatement') return;
      expr = statements[0].argument as AstNode;
    }
    const call = bare(expr);
    if (call?.type !== 'CallExpression') return;
    const args = (call.arguments as AstNode[]) ?? [],
      functions: AstNode[] = [];
    walk(args, (n) => {
      if (/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type)) {
        functions.push(n);
        return false;
      }
    });
    const callback = functions[0];
    if (functions.length !== 1 || !callback || !args.some((arg) => bare(arg) === callback)) return;
    const nested = callback.body as AstNode;
    callbacks.add(callback);
    bodies.add(nested);
    visit(nested);
  };
  visit(body);
  return { callbacks, bodies };
}
const mutates = (n: AstNode) =>
  n.type === 'CallExpression' &&
  /^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|set|add|delete|clear)$/.test(
    chain(n.callee).at(-1) ?? '',
  );
function invalidate(scope: Scope, roots: Set<string>): void {
  // A mutating alias invalidates both its source and every other alias of it.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, node] of scope) {
      const target = chain(node)[0];
      if ((roots.has(name) && target && !roots.has(target)) || (target && roots.has(target) && !roots.has(name))) {
        roots.add(name);
        roots.add(target!);
        changed = true;
      }
    }
  }
  for (const name of roots) if (scope.has(name)) scope.set(name, undefined);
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
  private mutations = new Map<string, Set<string>>();
  private exports = new Map<string, Map<string, string>>();
  private namespaces = new Map<string, Set<string>>();
  private definitions = new Map<string, Definition>();
  private calls: Call[] = [];
  private checks: Check[] = [];
  private targets = new Map<string, Set<string>>();
  private routeHandlers = new Map<string, Set<string>>();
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
  linkRoute(route: string, handler: string): void {
    const routes = this.routeHandlers.get(handler) ?? new Set<string>();
    routes.add(route);
    this.routeHandlers.set(handler, routes);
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
    const mutated = new Set<string>();
    walk(program, (n) => {
      if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression' || mutates(n)) {
        const root = chain(mutates(n) ? (n.callee as AstNode).object : (n.left ?? n.argument))[0];
        if (root) mutated.add(root);
      }
    });
    invalidate(scope, mutated);
    this.mutations.set(file, mutated);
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
    const rawParams = (fn?.params as AstNode[]) ?? [];
    const params = rawParams.map((p) => names(p)[0] ?? '');
    const fnName = from.split('::').at(-1) ?? '';
    const callers = new Set(
      params.filter((p) =>
        /^(principal|user|caller|actor|identity|session|auth|req|request|ctx|context|roles)$/i.test(p),
      ),
    );
    if (/role/i.test(fnName) && params[0]) {
      callers.add(params[0]);
      for (const p of params.slice(1)) if (/^(role|roles)$/.test(p)) callers.delete(p);
    }
    const scope: Scope = new Map(rawParams.flatMap((p) => names(p)).map((p) => [p, undefined]));
    const { callbacks, bodies } = bodyCallbacks(body);
    for (const callback of callbacks)
      for (const param of (callback.params as AstNode[]) ?? [])
        for (const name of names(param)) {
          scope.set(name, undefined);
          if (/^(principal|user|caller|actor|identity|session|auth|req|request|ctx|context|roles)$/i.test(name))
            callers.add(name);
        }
    const mutated = new Set<string>();
    walk(body, (n, parents) => {
      if (/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type) && !callbacks.has(n))
        return false;
      if (n.type === 'VariableDeclarator')
        for (const name of names(n.id))
          scope.set(
            name,
            parents.at(-1)?.kind === 'const' &&
              bodies.has(parents.at(-2)!) &&
              isNode(n.id) &&
              n.id.type === 'Identifier'
              ? bare(n.init)
              : undefined,
          );
      if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression' || mutates(n)) {
        const root = chain(mutates(n) ? (n.callee as AstNode).object : (n.left ?? n.argument))[0];
        if (root) mutated.add(root);
      }
      if (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression')
        for (const p of (n.params as AstNode[]) ?? []) for (const name of names(p)) scope.set(name, undefined);
    });
    invalidate(scope, mutated);
    // Mutations of an imported/module list inside this function invalidate its use here too.
    for (const name of mutated) if (!scope.has(name)) scope.set(name, undefined);
    const ctx = { file, scope, source, line },
      checks: Check[] = [],
      returns: AstNode[] = [];
    walk(body, (n, parents) => {
      if (/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type) && !callbacks.has(n))
        return false;
      if (n.type === 'ReturnStatement' && isNode(n.argument)) returns.push(n.argument);
      if (n.type === 'CallExpression') {
        const callee = chain(n.callee),
          args = (n.arguments as AstNode[]) ?? [];
        if (callee.length) {
          this.calls.push({
            from,
            at: n.start ?? 0,
            end: n.end ?? 0,
            callee,
            args,
            ctx,
            ...conditionOf(parents, source),
          });
        }
      }
      if (n.type !== 'IfStatement') return;
      const yes = certainRefusal(n.consequent as AstNode),
        no = certainRefusal(n.alternate as AstNode);
      const refuses =
        yes && !yes.bare && yes.refusal !== 'push' ? true : no && !no.bare && no.refusal !== 'push' ? false : undefined;
      if (refuses === undefined) return;
      const path = conditionOf(parents, source);
      const ref = allowRef(n.test, refuses, callers);
      const check = {
        from,
        at: n.start ?? 0,
        end: n.end ?? 0,
        test: n.test as AstNode,
        ...path,
        refuses,
        callers,
        ref,
        ctx,
      };
      checks.push(check);
      this.checks.push(check);
    });
    this.definitions.set(from, {
      params,
      rest: new Set(rawParams.flatMap((p, i) => (p.type === 'RestElement' ? [i] : []))),
      returns,
      checks,
      ctx,
      callers,
    });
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
    if (!exported || local) {
      const imp = this.imports.get(file)?.get(local ?? name);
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
      const local = scope.has(name);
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
      return visit(hit.node, hit.file, local ? scope : new Map(), rest, hops + 1, seen);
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
    // A mutation through an imported alias invalidates its declaring constant too.
    for (const [file, names] of this.mutations)
      for (const name of names) {
        const imp = this.imports.get(file)?.get(name);
        const hit = imp ? this.lookup(imp.file, imp.name, true) : undefined;
        if (hit) this.modules.get(hit.file)?.set(hit.name, undefined);
      }
    type Ref = { expr?: AstNode; ctx: Context; conditional?: boolean; when?: string };
    const targets = (from: string, n: AstNode) =>
      this.targets.get(`${from}|${n.start ?? 0}|${n.end ?? 0}`) ?? new Set<string>();
    const parameter = (ref: Ref, id: string, args: AstNode[]): Ref[] => {
      const d = this.definitions.get(id)!;
      const c = chain(ref.expr),
        i = d.params.indexOf(c[0] ?? '');
      if (i < 0) return [ref];
      const inputs = d.rest.has(i) ? args.slice(i) : [args[i]];
      return inputs.map((input) => {
        let expr = bare(input);
        for (const p of c.slice(1))
          expr =
            expr?.type === 'ObjectExpression'
              ? prop(expr, p)
              : expr
                ? { type: 'MemberExpression', object: expr, property: { type: 'Identifier', name: p }, computed: false }
                : undefined;
        return { ...ref, expr };
      });
    };
    const predicate = (input: AstNode, from: string, refuses: boolean, seen: Set<string>): Ref[] => {
      const d = this.definitions.get(from)!;
      const direct = allowRef(input, refuses, d.callers);
      if (direct) return [{ expr: direct, ctx: d.ctx }];
      const n = bare(input);
      if (!n) return [];
      if (n.type === 'UnaryExpression' && n.operator === '!')
        return predicate(n.argument as AstNode, from, !refuses, seen);
      if (n.type === 'CallExpression') {
        const found: Ref[] = [];
        for (const id of targets(from, n)) {
          const next = this.definitions.get(id);
          if (!next || seen.has(id) || seen.size > 2) continue;
          const nested = new Set([...seen, id]);
          const refs = next.returns.flatMap((expr) => predicate(expr, id, false, nested));
          if (refs.length) {
            if (refuses) found.push({ ctx: d.ctx });
            else
              for (const ref of refs)
                for (const mapped of parameter(ref, id, (n.arguments as AstNode[]) ?? []))
                  found.push({ ...mapped, ctx: mapped === ref ? mapped.ctx : d.ctx });
          }
        }
        return found;
      }
      return hasRole(input, d.callers) ? [{ ctx: d.ctx }] : [];
    };
    const requirements = new Map<string, Ref[]>();
    for (const [id, d] of this.definitions) {
      const refs = d.checks.flatMap((check) => {
        const refuses = check.refuses;
        const refs = predicate(check.test, id, refuses, new Set([id]));
        return check.conditional
          ? refs.map((r) => ({ ...r, conditional: true, ...(check.when ? { when: check.when } : {}) }))
          : refs;
      });
      requirements.set(id, refs);
    }
    const helpers = new Set<string>();
    for (const [id, refs] of requirements) {
      const n = nodes.get(id);
      if (
        n &&
        ((n.kind === 'guard' && (refs.length || /role/i.test(n.name.split(': ')[0]!))) ||
          (/^(require|assert|ensure|guard).*role/i.test(n.name.split(': ')[0]!) && refs.length))
      )
        helpers.add(id);
    }
    type Evidence = {
      values: string[];
      unknown: boolean;
      from: string[];
      via: string[];
      conditional: boolean;
      when?: string;
    };
    const groups = new Map<string, { guard: GraphNode; action: string; checks: Evidence[] }>();
    const merge = (guard: GraphNode, call: Call, refs: Ref[]) => {
      const key = `${guard.id}|${call.from}`,
        group = groups.get(key) ?? { guard, action: call.from, checks: [] };
      const evidence: Evidence = {
        values: [],
        unknown: false,
        from: [],
        via: [],
        conditional: call.conditional || refs.some((r) => r.conditional),
        ...([call.when, ...refs.map((r) => r.when)].filter(Boolean).length
          ? { when: [...new Set([call.when, ...refs.map((r) => r.when)].filter(Boolean))].join(' and ') }
          : {}),
      };
      for (const ref of refs.length ? refs : [{ ctx: this.definitions.get(guard.id)!.ctx }]) {
        const read = ref.expr ? this.read(ref.expr, ref.ctx) : undefined;
        if (!read) evidence.unknown = true;
        else {
          evidence.values.push(...read.values);
          evidence.from.push(read.from);
          if (read.via) evidence.via.push(read.via);
        }
      }
      group.checks.push(evidence);
      groups.set(key, group);
    };
    for (const id of helpers) {
      const g = nodes.get(id)!;
      g.kind = 'guard';
      for (const call of this.calls) {
        if (!this.targets.get(`${call.from}|${call.at}|${call.end}`)?.has(id)) continue;
        const refs = requirements.get(id) ?? [];
        if (!refs.length) merge(g, call, []);
        for (const ref of refs)
          merge(
            g,
            call,
            parameter(ref, id, call.args).map((mapped) => ({ ...mapped, ctx: mapped === ref ? mapped.ctx : call.ctx })),
          );
      }
    }
    const spannedPairs = new Set<string>();
    for (const [site, ids] of this.targets) {
      const from = site.slice(0, site.indexOf('|'));
      for (const id of ids) spannedPairs.add(`${id}|${from}`);
    }
    // Bare route middleware has no call expression, but its declared guard still owns its fixed rule.
    for (const edge of edges)
      if (
        edge.kind === 'calls' &&
        helpers.has(edge.to) &&
        nodes.get(edge.from)?.kind === 'route' &&
        !groups.has(`${edge.to}|${edge.from}`) &&
        !spannedPairs.has(`${edge.to}|${edge.from}`)
      ) {
        const d = this.definitions.get(edge.to)!;
        const call: Call = { from: edge.from, at: 0, end: 0, callee: [], args: [], ctx: d.ctx, conditional: false };
        const refs = requirements.get(edge.to) ?? [];
        if (!refs.length) merge(nodes.get(edge.to)!, call, []);
        for (const ref of refs) merge(nodes.get(edge.to)!, call, parameter(ref, edge.to, []));
      }
    const routes = new Map([...this.routeHandlers].map(([handler, routes]) => [handler, [...routes]]));
    for (const e of edges)
      if (e.kind === 'calls' && nodes.get(e.from)?.kind === 'route' && !routes.get(e.to)?.includes(e.from))
        routes.set(e.to, [...(routes.get(e.to) ?? []), e.from]);
    const owned = new Set(groups.keys());
    for (const group of groups.values())
      for (const route of routes.get(group.action) ?? []) owned.add(`${group.guard.id}|${route}`);
    // The general call pass also saw nested callbacks. Their calls must not turn the enclosing factory into an action.
    for (let i = edges.length - 1; i >= 0; i--) {
      const e = edges[i]!;
      if (e.kind === 'guards' && helpers.has(e.from) && !owned.has(`${e.from}|${e.to}`)) edges.splice(i, 1);
    }
    const edgeIndex = new Map(edges.filter((e) => e.kind === 'guards').map((e) => [`${e.from}|${e.to}`, e]));
    const callIndex = new Map(
      edges.filter((e) => e.kind === 'calls' && e.resolution).map((e) => [`${e.to}|${e.from}`, e.resolution!]),
    );
    const put = (
      guard: GraphNode,
      action: string,
      checks: Evidence[],
      handler?: string,
      resolution = callIndex.get(`${guard.id}|${handler ?? action}`),
    ) => {
      const key = `${guard.id}|${action}`;
      let edge = edgeIndex.get(key);
      if (!edge) {
        edge = { id: `role:${guard.id}:${action}`, kind: 'guards', from: guard.id, to: action };
        edges.push(edge);
        edgeIndex.set(key, edge);
      }
      if (!edge.resolution && resolution) edge.resolution = resolution;
      const meta = { ...edge.meta };
      for (const key of ['requiresFrom', 'requiresVia', 'requiresUnread', 'requiresKnown', 'requiresChecks'])
        delete meta[key];
      const primary = checks.find((c) => !c.conditional),
        extra = checks.filter((c) => c !== primary);
      const values = primary ? [...new Set(primary.values)].join(', ') : '';
      meta.requires = primary && !primary.unknown ? values : '';
      if (!primary || primary.unknown) {
        meta.requiresUnread = true;
        if (values) meta.requiresKnown = values;
      } else {
        if (primary.from.length) meta.requiresFrom = [...new Set(primary.from)].join(' + ');
        if (primary.via.length) meta.requiresVia = [...new Set(primary.via)].join(' + ');
      }
      if (extra.length)
        meta.requiresChecks = JSON.stringify(
          extra.map((c) => ({
            roles: [...new Set(c.values)],
            rolesRead: !c.unknown,
            ...(c.conditional ? { when: c.when ?? '' } : {}),
            ...(c.from.length ? { requiresFrom: [...new Set(c.from)].join(' + ') } : {}),
            ...(c.via.length ? { requiresVia: [...new Set(c.via)].join(' + ') } : {}),
          })),
        );
      if (handler) {
        meta.handler = handler;
        meta.via = 'handler';
      } else delete meta.handler;
      edge.meta = meta;
    };
    for (const group of groups.values()) put(group.guard, group.action, group.checks);
    for (const group of groups.values())
      for (const route of routes.get(group.action) ?? [])
        if (!groups.has(`${group.guard.id}|${route}`)) put(group.guard, route, group.checks, group.action);
    let count = groups.size;
    for (const check of this.checks) {
      if (helpers.has(check.from)) continue;
      const refuses = check.refuses;
      const refs = predicate(check.test, check.from, refuses, new Set([check.from]));
      if (!refs.length) continue;
      const reads = refs.map((ref) => (ref.expr ? this.read(ref.expr, ref.ctx) : undefined));
      const unknown = !reads.length || reads.some((r) => !r),
        known = reads.filter((r): r is NonNullable<typeof r> => !!r);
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
      const evidence = [
        {
          values: known.flatMap((r) => r.values),
          unknown,
          from: known.map((r) => r.from),
          via: known.flatMap((r) => (r.via ? [r.via] : [])),
          conditional: check.conditional,
          ...(check.when ? { when: check.when } : {}),
        },
      ];
      const resolution = {
        status: 'resolved',
        technique: 'precondition',
        confidence: 'HIGH',
        note: 'a refusing comparison on the caller role',
      } as const;
      put(g, check.from, evidence, undefined, resolution);
      for (const route of routes.get(check.from) ?? []) put(g, route, evidence, check.from, resolution);
      count++;
    }
    // Linking is the last reader of these syntax facts; the graph keeps only scalar evidence.
    this.calls.length = 0;
    this.checks.length = 0;
    this.definitions.clear();
    this.modules.clear();
    this.mutations.clear();
    this.exports.clear();
    this.namespaces.clear();
    this.targets.clear();
    this.routeHandlers.clear();
    return count;
  }
}
