/** Conservative request evidence from the graph's stored snippets; never reads checkout files. */
import type { GraphNode, GraphEdge } from './graph.js';
import type { GraphIndex } from './query.js';
import { switchedOffOf } from './query.js';
import { isConfigCheck } from './config-check.js';

type Input = 'request' | 'body';
interface Body {
  params: string[][];
  tokens: string[];
}

// Strings/comments cannot supply evidence. Templates, unsupported syntax and incomplete snippets stay unread.
function tokensOf(code: string): string[] | undefined {
  const tokens: string[] = [];
  for (let i = 0; i < code.length;) {
    const rest = code.slice(i);
    const space = /^\s+|^\/\/[^\n]*|^\/\*[\s\S]*?\*\//.exec(rest)?.[0];
    if (space) {
      i += space.length;
      continue;
    }
    if (code[i] === '`' || code[i] === '/') return undefined;
    if (code[i] === '"' || code[i] === "'") {
      const quote = code[i++]!;
      while (i < code.length && code[i] !== quote) {
        if (code[i] === '\\') i++;
        i++;
      }
      if (i === code.length) return undefined;
      i++;
      tokens.push('#string');
      continue;
    }
    const token = /^[\w$]+|^(?:===|!==|=>|==|!=|&&|\|\||\+\+|--|\+=|-=)|^[^\s]/.exec(rest)?.[0];
    if (!token) return undefined;
    tokens.push(token);
    i += token.length;
  }
  return tokens;
}
function closeOf(tokens: string[], at: number): number {
  const close = ({ '(': ')', '[': ']', '{': '}' } as Record<string, string>)[tokens[at]!];
  let depth = 0;
  for (let i = at; i < tokens.length; i++) {
    if (tokens[i] === tokens[at]) depth++;
    if (tokens[i] === close && --depth === 0) return i;
  }
  return -1;
}
function splitArgs(tokens: string[]): string[][] {
  const out: string[][] = [[]];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === ',') {
      out.push([]);
      continue;
    }
    if (['(', '[', '{'].includes(tokens[i]!)) {
      const end = closeOf(tokens, i);
      if (end < 0) return [];
      out[out.length - 1]!.push(...tokens.slice(i, end + 1));
      i = end;
    } else out[out.length - 1]!.push(tokens[i]!);
  }
  return out;
}
function bodyOf(node: GraphNode): Body | undefined {
  const tokens = tokensOf(node.snippet ?? '');
  if (!tokens?.length) return undefined;
  const open = tokens.indexOf('(');
  if (open < 0) return undefined;
  const close = closeOf(tokens, open);
  if (close < 0) return undefined;
  const params = splitArgs(tokens.slice(open + 1, close));
  // Binding patterns, defaults and nested type syntax need richer evidence than this narrow reader has.
  if (params.some((p) => p.length && (!/^[\w$]+$/.test(p[0]!) || p.some((t) => ['=', '{', '(', '['].includes(t)))))
    return undefined;
  let at = close + 1;
  if (tokens[at] === '=>') at++;
  else while (at < tokens.length && tokens[at] !== '{') at++;
  let body: string[];
  if (tokens[at] === '{') {
    const end = closeOf(tokens, at);
    if (end < 0) return undefined;
    body = tokens.slice(at + 1, end);
  } else body = tokens.slice(at);
  // No claim across branches, mutation, nested functions or partial bodies. Unknown stays a note.
  if (
    body.some((t) =>
      [
        '{',
        '}',
        'if',
        'for',
        'while',
        'switch',
        'try',
        'catch',
        'function',
        '=>',
        'let',
        'var',
        '++',
        '--',
        '+=',
        '-=',
        '&&',
        '||',
        '?',
      ].includes(t),
    )
  )
    return undefined;
  if (body.some((t, i) => t === '=' && body[i - 2] !== 'const')) return undefined;
  const returned = body.indexOf('return');
  if (returned >= 0) {
    const end = body.indexOf(';', returned);
    if (end >= 0 && end !== body.length - 1) return undefined;
  }
  return { params, tokens: body };
}
function sourceOf(tokens: string[], inputs: Map<string, Input>): Input | undefined {
  const ts = tokens[0] === 'await' ? tokens.slice(1) : tokens;
  const source = inputs.get(ts[0] ?? '');
  if (!source) return undefined;
  if (ts.length === 1) return source;
  if (source === 'request' && ts.join('') === `${ts[0]}.json()`) return 'body';
  if (ts[1] !== '.' || !ts.slice(2).every((t, i) => (i % 2 === 0 ? /^[\w$]+$/.test(t) : t === '.'))) return undefined;
  return source === 'body' || ts[2] === 'body' ? 'body' : undefined;
}
function inputsOf(body: Body, received?: (Input | undefined)[], before = body.tokens.length): Map<string, Input> {
  const inputs = new Map<string, Input>();
  body.params.forEach((p, i) => {
    const kind = received
      ? received[i]
      : (i === 0 && /^(req|request)$/.test(p[0] ?? '')) ||
          p.some((t) => /^(Request|NextRequest|IncomingMessage)$/.test(t))
        ? 'request'
        : undefined;
    if (kind && p[0]) inputs.set(p[0], kind);
  });
  for (let i = 0; i < before; i++) {
    if (body.tokens[i] !== 'const' || body.tokens[i + 2] !== '=') continue;
    const end = body.tokens.indexOf(';', i + 3);
    const kind = sourceOf(body.tokens.slice(i + 3, end < 0 ? body.tokens.length : end), inputs);
    inputs.delete(body.tokens[i + 1]!);
    if (kind) inputs.set(body.tokens[i + 1]!, kind);
  }
  return inputs;
}
function callsIn(body: Body, name: string): { args: string[][]; at: number }[] {
  const calls: { args: string[][]; at: number }[] = [];
  for (let i = 0; i < body.tokens.length - 1; i++)
    if (body.tokens[i] === name && body.tokens[i + 1] === '(') {
      const end = closeOf(body.tokens, i + 1);
      if (end >= 0) calls.push({ args: splitArgs(body.tokens.slice(i + 2, end)), at: i });
    }
  return calls;
}
function readsBody(rule: GraphNode, body: Body, received?: (Input | undefined)[]): boolean {
  const name = rule.name.split('.').pop()!;
  return ['parse', 'safeParse'].some((method) => {
    const tokens = body.tokens;
    for (let i = 0; i < tokens.length - 3; i++)
      if (tokens[i] === name && tokens[i + 1] === '.' && tokens[i + 2] === method && tokens[i + 3] === '(') {
        const end = closeOf(tokens, i + 3);
        if (end >= 0 && sourceOf(tokens.slice(i + 4, end), inputsOf(body, received, i)) === 'body') return true;
      }
    return false;
  });
}
const active = (e: GraphEdge) =>
  e.meta?.inactive !== true && !e.meta?.deferred && e.meta?.origin !== 'setup' && !switchedOffOf(e);
function callsOf(index: GraphIndex, node: GraphNode): GraphNode[] {
  const repo = node.loc?.repo ?? node.id.split('::')[0];
  return (index.out.get(node.id) ?? [])
    .filter((e) => e.kind === 'calls' && active(e))
    .map((e) => index.byId.get(e.to))
    .filter(
      (n): n is GraphNode =>
        !!n && n.kind === 'function' && !n.tags.includes('setup') && (n.loc?.repo ?? n.id.split('::')[0]) === repo,
    );
}
/** Recorded handler identity; a route's arbitrary first callee is never promoted to its body. */
export function apiHandlers(index: GraphIndex, route: GraphNode): GraphNode[] {
  const mirrored = new Set(
    (index.in.get(route.id) ?? [])
      .filter((e) => e.meta?.via === 'handler' && typeof e.meta.handler === 'string')
      .map((e) => e.meta!.handler),
  );
  const direct = callsOf(index, route);
  const verb = route.name.split(' ')[0];
  const coLocated = direct.filter(
    (n) =>
      n.loc &&
      route.loc &&
      n.loc.path === route.loc.path &&
      n.loc.line === route.loc.line &&
      ((/(^|\/)route\.[jt]s$/.test(route.loc.path) && n.name === verb) ||
        (index.out.get(route.id) ?? []).some((e) => e.to === n.id && e.resolution?.technique === 'annotation-scan')),
  );
  return coLocated.length
    ? coLocated
    : direct.filter(
        (n) =>
          mirrored.has(n.id) || (index.out.get(route.id) ?? []).some((e) => e.to === n.id && e.meta?.via === 'handler'),
      );
}
function rulesAt(index: GraphIndex, id: string): GraphNode[] {
  return (index.in.get(id) ?? [])
    .filter((e) => e.kind === 'validates' && active(e))
    .map((e) => index.byId.get(e.from))
    .filter((n): n is GraphNode => !!n && !n.tags.includes('env-schema') && !isConfigCheck(n));
}
export function directApiValidators(index: GraphIndex, routeId: string): GraphNode[] {
  return (index.in.get(routeId) ?? [])
    .filter((e) => e.kind === 'validates')
    .map((e) => index.byId.get(e.from))
    .filter((n): n is GraphNode => !!n);
}
export function apiValidation(
  index: GraphIndex,
  route: GraphNode,
): { direct: GraphNode[]; read: GraphNode[]; unbound: GraphNode[] } {
  // Preserve the established direct-route reading. Only the new wider reading needs additional proof.
  const direct = directApiValidators(index, route.id);
  const read = new Map(direct.map((n) => [n.id, n]));
  const seen = new Map<string, GraphNode>();
  const handlers = apiHandlers(index, route);
  const roots = handlers.length ? handlers : [route];
  for (const root of roots) {
    const body = bodyOf(root);
    for (const rule of rulesAt(index, root.id)) {
      seen.set(rule.id, rule);
      if (body && readsBody(rule, body)) read.set(rule.id, rule);
    }
    const provenTargets = new Set(
      (index.out.get(root.id) ?? [])
        .filter(
          (edge) =>
            edge.kind === 'calls' &&
            active(edge) &&
            (!edge.resolution || (edge.resolution.status === 'resolved' && edge.resolution.confidence === 'HIGH')),
        )
        .map((edge) => edge.to),
    );
    for (const helper of callsOf(index, root)) {
      const own = bodyOf(helper);
      const calls = body ? callsIn(body, helper.name.split('.').pop()!) : [];
      const received =
        calls.length === 1 ? calls[0]!.args.map((arg) => sourceOf(arg, inputsOf(body!, undefined, calls[0]!.at))) : [];
      for (const rule of rulesAt(index, helper.id)) {
        seen.set(rule.id, rule);
        if (provenTargets.has(helper.id) && own && readsBody(rule, own, received)) read.set(rule.id, rule);
      }
    }
  }
  return { direct, read: [...read.values()], unbound: [...seen.values()].filter((n) => !read.has(n.id)) };
}
