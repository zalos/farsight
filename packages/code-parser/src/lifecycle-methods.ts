/** Parameter-to-column summaries. Kept only during extraction; the graph retains ordinary lifecycle moves. */
import type { GraphEdge, GraphNode } from '@farsight/graph';
import { STATUS_KEY, STATUS_SETTER, literalArms, type StatusWrite } from './lifecycle.js';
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
  assigned?: Parameter;
  assignedObject?: string[];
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
  private negative = new Set<string>();
  private unread = new Set<string>();
  private targets = new Map<string, Map<string, { to: string; meta: { deferred: boolean } }>>();

  constructor(
    private imports: Imports,
    private reexports: Reexports,
  ) {}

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
    const references = new Map<string, Parameter>();
    const bind = (n: AstNode, ref: Parameter): void => {
      if (n.type === 'AssignmentPattern' && isNode(n.left)) return bind(n.left, ref);
      if (n.type === 'Identifier') references.set(String(n.name), ref);
      if (n.type === 'ObjectPattern')
        for (const p of (n.properties as AstNode[]) ?? []) {
          const name = key(p.key);
          if (p.type === 'Property' && !p.computed && name && isNode(p.value))
            bind(p.value, { index: ref.index, path: [...ref.path, name] });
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
          scope.set(name, direct && !scope.has(name) ? bare(n.init) : undefined);
        }
      }
      if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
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
        ? { index: ref.index, path: [...ref.path, ...c.slice(1)] }
        : undefined;
    };
    const file = fromId.split('::')[1]!;
    const found: Sink[] = [];
    let closedWrite = false;
    let unread = false;
    walk(body, (n, parents) => {
      if (isFunction(n)) {
        const parent = parents.at(-1);
        if (parent?.type !== 'CallExpression' || !((parent.arguments as AstNode[]) ?? []).includes(n)) return false;
      }
      if (n.type === 'AssignmentExpression' && n.operator === '=') {
        const c = chain(n.left);
        const field = c.at(-1);
        const value = param(n.right);
        const assigned = isNode(n.left) ? param(n.left.object, true) : undefined;
        if (c.length > 1 && field && STATUS_KEY.test(field) && value && assigned)
          found.push({
            write: { fromId, field, value: '', line: line(n.start ?? 0), via: 'assignment' },
            value,
            assigned,
            assignedObject: chain((n.left as AstNode).object),
          });
      }
      if (n.type === 'CallExpression') {
        const callee = chain(n.callee, true);
        const args = (n.arguments as AstNode[]) ?? [];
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
          });
        const builder =
          isNode(n.callee) &&
          isNode(n.callee.object) &&
          n.callee.object.type === 'CallExpression' &&
          chain(n.callee.object.callee).at(-1) === 'update' &&
          callee.at(-1) === 'set';
        if (/^(update|patch|upsert|insert|create)$/.test(callee.at(-1) ?? '') || builder) {
          const direct = (callee[0] === 'db' && callee.length === 3) || builder;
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
                ...(!builder ? { callee } : {}),
              },
              value,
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
      const text =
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
      if (!/\b(update|insert)\b/i.test(text)) return;
      const args = parent?.type === 'CallExpression' ? ((parent.arguments as AstNode[]) ?? []) : [];
      const array = args.find((a) => a.type === 'ArrayExpression');
      const values = tagged ? expressions : ((array?.elements as AstNode[]) ?? []);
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
        const assignments = [...set!.matchAll(/(?:^|,)\s*(?:(\w+)\.)?["`]?(\w+)["`]?\s*=/g)];
        if (assignments.length) closedWrite = true;
        const table = m[1]!.replace(/["`]/g, '').split('.').pop()!.toLowerCase();
        const alias = /^\s*update\s+(?:only\s+)?[\w."`]+\s+(?:as\s+)?(?!set\b)(\w+)/i.exec(m[0])?.[1];
        const slots = (s: string, sets: boolean) => {
          const re = sets
            ? /(?:^|,)\s*(?:(\w+)\.)?["`]?(\w+)["`]?\s*=\s*\$(\d+)\b(?!\s*[+|])/g
            : /\b(?:(\w+)\.)?["`]?(\w+)["`]?\s*=\s*\$(\d+)\b/g;
          return [...s.matchAll(re)]
            .filter((x) => STATUS_KEY.test(x[2]!) && (!x[1] || x[1] === table || x[1] === alias))
            .map((x) => ({ field: x[2]!, ref: param(values[Number(x[3]) - 1]) }));
        };
        const sets = slots(set!, true);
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
          const priors = /\bor\b/i.test(where) ? [] : slots(where, false).filter((p) => p.field === s.field && p.ref);
          found.push({
            write: {
              fromId,
              field: s.field,
              value: '',
              line: line(n.start ?? 0),
              via: 'sql',
              table,
            },
            value: s.ref,
            ...(priors.length === 1 ? { prior: priors[0]!.ref } : {}),
          });
        }
      }
    });
    this.sinks.set(fromId, found);
    if (unread) this.unread.add(fromId);
    if (closedWrite && !unread && !found.length) this.negative.add(fromId);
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
  ): StatusWrite[] {
    const out = new Map<string, GraphEdge[]>();
    for (const e of edges) if (e.kind === 'calls') out.set(e.from, [...(out.get(e.from) ?? []), e]);
    const callsByFunction = new Map<string, Call[]>();
    for (const call of this.calls)
      callsByFunction.set(call.fromId, [...(callsByFunction.get(call.fromId) ?? []), call]);
    const site = (from: string, start: number | undefined, end: number | undefined) => `${from}|${start}|${end}`;
    const replaced = new Set<string>();
    const writes: StatusWrite[] = [];
    const oldSites = new Set(
      old.filter((w) => w.callAt !== undefined && tablesOf(w).size > 0).map((w) => site(w.fromId, w.callAt, w.callEnd)),
    );
    const recordTargets = new Map<string, boolean>();
    const reachesRecord = (id: string) => {
      if (!recordTargets.has(id))
        recordTargets.set(
          id,
          tablesOf({ fromId: id, field: 'status', value: '', line: 0, via: 'assignment' }).size > 0,
        );
      return recordTargets.get(id)!;
    };
    const report = (call: Call, reason: string) => {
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
        message: `Status write through ${call.callee.join('.')} was not read: ${reason}.`,
      });
    };
    const argument = (call: Call, ref: Parameter) => {
      let n = call.args[ref.index];
      for (const p of ref.path) n = property(n, p);
      return n;
    };
    const savedTables = (from: string, object: string[]): Set<string> => {
      const tables = new Set<string>();
      if (!object.length) return tables;
      for (const saved of callsByFunction.get(from) ?? []) {
        if (
          saved.callee[0] !== 'db' ||
          saved.callee.length !== 3 ||
          !/^(update|insert|upsert|create)$/.test(saved.callee[2]!)
        )
          continue;
        if (chain(saved.args.at(-1)).join('.') !== object.join('.')) continue;
        for (const t of tablesOf({
          fromId: from,
          field: 'status',
          value: '',
          line: saved.line,
          via: 'update-call',
          callee: saved.callee,
        }))
          tables.add(t);
      }
      return tables;
    };
    const rowKey = (w: StatusWrite) => JSON.stringify([w.tableId, w.field, w.value, w.when]);
    const signature = (rows: StatusWrite[]) => [...new Set(rows.map(rowKey))].sort().join('|');
    for (const call of this.calls) {
      const tail = call.callee.at(-1)!;
      const id = site(call.fromId, call.at, call.end);
      const recorded = this.targets.get(id);
      const targets = recorded
        ? [...recorded.values()]
        : (out.get(call.fromId) ?? []).filter((e) => {
            const name = nodes.get(e.to)?.name;
            return (
              (name === tail || name?.endsWith(`.${tail}`)) &&
              (e.occurrences?.length
                ? e.occurrences.some((o) => o.span?.start === call.at && o.span.end === call.end)
                : e.meta?.line === call.line)
            );
          });
      // Direct database syntax remains the legacy reader's own evidence.
      if (call.callee[0] === 'db' && call.callee.length === 3 && /^(update|patch|upsert|insert|create)$/.test(tail))
        continue;
      const potential =
        oldSites.has(id) ||
        (STATUS_SETTER.test(tail) &&
          tablesOf({
            fromId: call.fromId,
            field: 'status',
            value: '',
            line: call.line,
            via: 'update-call',
            callee: call.callee,
          }).size > 0) ||
        targets.some((t) => (this.unread.has(t.to) && reachesRecord(t.to)) || this.sinks.get(t.to)?.length);
      if (!potential) continue;
      if (!targets.length) {
        replaced.add(id);
        report(call, 'the called method could not be resolved');
        continue;
      }
      const outcomes: StatusWrite[][] = [];
      let complete = true;
      let unreadBody = false;
      let unreadArgument = false;
      for (const target of targets) {
        const rows: StatusWrite[] = [];
        outcomes.push(rows);
        const sinks = this.sinks.get(target.to) ?? [];
        if (target.meta?.deferred) {
          complete = false;
          report(call, 'the target is deferred');
          continue;
        }
        if (!sinks.length) {
          if (!this.negative.has(target.to)) {
            complete = false;
            unreadBody = true;
            report(call, 'the method body does not expose a readable parameter-to-column write');
          }
          continue;
        }
        for (const sink of sinks) {
          let tables = tablesOf(sink.write);
          if (sink.assigned) {
            const object = chain(argument(call, sink.assigned));
            // The helper's own save, or this caller's save, must use the assigned object.
            const ownObject = sink.assignedObject ?? [];
            tables = savedTables(target.to, ownObject);
            if (!tables.size) tables = savedTables(call.fromId, object);
          }
          if (tables.size !== 1) {
            if (!tables.size && sink.assigned) continue;
            complete = false;
            report(call, 'the written object does not identify one saved record');
            continue;
          }
          const arms = literalArms(bare(argument(call, sink.value)), call.source, (n) => this.value(n, call));
          if (!arms.length) {
            complete = false;
            unreadArgument = true;
            report(call, 'the status argument is not a resolvable string value');
            continue;
          }
          const prior = sink.prior ? this.value(argument(call, sink.prior), call) : undefined;
          for (const arm of arms)
            rows.push({
              fromId: call.fromId,
              field: sink.write.field,
              value: arm.value,
              line: call.line,
              via: 'update-call',
              tableId: [...tables][0]!,
              ...(prior !== undefined ? { prior } : {}),
              ...(arm.when ? { when: arm.when } : {}),
            });
        }
      }
      // An unread body keeps main's syntax-based candidate alongside its diagnostic. A known
      // parameter with an unreadable value, a proven negative, or conflicting targets replaces it.
      if (!(unreadBody && !unreadArgument && targets.length === 1)) replaced.add(id);
      if (!complete) continue;
      if (outcomes.some((rows) => signature(rows) !== signature(outcomes[0]!))) {
        report(call, 'the production implementations disagree on the record, field or status');
        continue;
      }
      for (const row of outcomes[0]!) {
        const priors = new Set(
          outcomes.flatMap((rows) => rows.filter((w) => rowKey(w) === rowKey(row)).map((w) => w.prior)),
        );
        if (priors.size === 1) writes.push(row);
        else {
          const { prior: _prior, ...shared } = row;
          writes.push(shared);
        }
      }
    }
    return [
      ...old.filter((w) => w.callAt === undefined || !replaced.has(site(w.fromId, w.callAt, w.callEnd))),
      ...writes,
    ];
  }
}
