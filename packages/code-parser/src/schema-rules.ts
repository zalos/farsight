import { isNode, memberChain, walk, type AstNode } from './walk.js';

export const SCHEMA_PARSERS = new Set(['parse', 'safeParse', 'parseAsync', 'safeParseAsync']);
const CONSUMERS = new Set([...SCHEMA_PARSERS, 'encode', 'decode', 'toJSONSchema', 'isOptional', 'isNullable']);
const VALUE_READS = new Set(['options', 'enum']);
const WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression']);
function unwrap(value: unknown): AstNode | undefined {
  while (isNode(value) && (WRAPPERS.has(value.type) || value.type === 'AwaitExpression'))
    value = value.expression ?? value.argument;
  return isNode(value) ? value : undefined;
}

/** Follow the receiver spine only; a consumer or value read anywhere on it ends the schema. */
export function schemaRoot(value: unknown): string | undefined {
  let n = unwrap(value);
  if (n?.type !== 'CallExpression') return;
  while (n) {
    if (n.type === 'CallExpression') {
      const callee = unwrap(n.callee);
      if (!callee || !['MemberExpression', 'StaticMemberExpression'].includes(callee.type) || callee.computed) return;
      const property = callee.property as AstNode | undefined;
      if (CONSUMERS.has(String(property?.name))) return;
      n = unwrap(callee.object);
    } else if (['MemberExpression', 'StaticMemberExpression'].includes(n.type) && !n.computed) {
      if (VALUE_READS.has(String((n.property as AstNode | undefined)?.name))) return;
      n = unwrap(n.object);
    } else return n.type === 'Identifier' ? String(n.name) : undefined;
  }
}

const REQUEST = 1,
  RESPONSE = 2,
  UNKNOWN = 4;
const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);
const HTTP_CLIENTS = new Set(['axios', 'got', 'ky', 'undici', 'node-fetch', 'cross-fetch']);
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'request', 'head', 'options']);
function patternHas(value: unknown, name: string): boolean {
  if (!isNode(value)) return false;
  if (value.type === 'Identifier') return value.name === name;
  if (value.type === 'AssignmentPattern') return patternHas(value.left, name);
  if (value.type === 'RestElement') return patternHas(value.argument, name);
  if (value.type === 'TSParameterProperty') return patternHas(value.parameter, name);
  if (value.type === 'ObjectPattern')
    return ((value.properties as AstNode[]) ?? []).some((p) =>
      patternHas(p.type === 'RestElement' ? p.argument : p.value, name),
    );
  if (value.type === 'ArrayPattern') return ((value.elements as AstNode[]) ?? []).some((p) => patternHas(p, name));
  return false;
}
function responseType(value: unknown): boolean {
  if (!isNode(value)) return false;
  if (value.type === 'TSTypeAnnotation' || value.type === 'TSParenthesizedType')
    return responseType(value.typeAnnotation);
  if (value.type === 'TSUnionType' || value.type === 'TSIntersectionType')
    return ((value.types as AstNode[]) ?? []).some(responseType);
  return value.type === 'TSTypeReference' && (value.typeName as AstNode | undefined)?.name === 'Response';
}
function declarationIn(block: AstNode, name: string): AstNode | undefined {
  for (const statement of (block.body as AstNode[]) ?? [])
    if (statement.type === 'VariableDeclaration')
      for (const declaration of (statement.declarations as AstNode[]) ?? [])
        if (patternHas(declaration.id, name)) return declaration;
  return undefined;
}

/**
 * A Response parameter was main's conservative exclusion. Relax it only for an argument that
 * traces to another caller parameter. No Response parameter keeps main's behaviour verbatim.
 */
export function skipInputValidation(
  value: unknown,
  params: AstNode[],
  parents: AstNode[],
  packages?: ReadonlyMap<string, string>,
): boolean {
  if (!params.some((p) => responseType(p.typeAnnotation))) return false;
  const seen = new Set<AstNode>();
  const origin = (value: unknown, context: AstNode[]): number => {
    const n = unwrap(value);
    if (!n) return UNKNOWN;
    if (seen.has(n)) return UNKNOWN;
    seen.add(n);
    try {
      if (n.type === 'Identifier') return binding(String(n.name), n.start ?? Infinity, context);
      if (n.type === 'Literal' || (n.type.endsWith('Literal') && n.type !== 'TemplateLiteral')) return 0;
      if (n.type === 'MemberExpression' || n.type === 'StaticMemberExpression') return origin(n.object, context);
      if (n.type === 'CallExpression') {
        const callee = unwrap(n.callee);
        const chain = memberChain(callee);
        const member = callee && ['MemberExpression', 'StaticMemberExpression'].includes(callee.type);
        const receiver = member ? origin(callee.object, context) : 0;
        // A fetched value is an upstream answer, even if the URL came from the request.
        if (
          chain[0] === 'fetch' ||
          chain[0] === 'axios' ||
          HTTP_CLIENTS.has(packages?.get(chain[0] ?? '') ?? '') ||
          (member && HTTP_METHODS.has(chain.at(-1) ?? '') && receiver !== REQUEST)
        )
          return RESPONSE;
        const args = ((n.arguments as AstNode[]) ?? []).filter((a) => !FUNCTIONS.has(a.type));
        const input = args.reduce((bits, arg) => bits | origin(arg, context), 0);
        const knownReceiver = receiver & (REQUEST | RESPONSE);
        return knownReceiver | input || UNKNOWN;
      }
      if (n.type === 'ObjectExpression')
        return ((n.properties as AstNode[]) ?? []).reduce(
          (bits, p) => bits | origin(p.type === 'SpreadElement' ? p.argument : p.value, context),
          0,
        );
      if (n.type === 'ArrayExpression')
        return ((n.elements as AstNode[]) ?? []).reduce((bits, p) => bits | origin(p, context), 0);
      if (n.type === 'ConditionalExpression') return origin(n.consequent, context) | origin(n.alternate, context);
      if (n.type === 'LogicalExpression') return origin(n.left, context) | origin(n.right, context);
      return UNKNOWN;
    } finally {
      seen.delete(n);
    }
  };
  const assignments = (block: AstNode, name: string, before: number, outer: AstNode[]): number => {
    let bits = 0;
    walk(block, (n, ps) => {
      if ((n.start ?? 0) >= before || FUNCTIONS.has(n.type)) return false;
      if (n !== block && n.type === 'BlockStatement' && declarationIn(n, name)) return false;
      if (n.type === 'AssignmentExpression' && patternHas(n.left, name))
        bits |= n.operator === '=' ? origin(n.right, [...outer, ...ps]) : UNKNOWN;
      if (n.type === 'UpdateExpression' && patternHas(n.argument, name)) bits |= UNKNOWN;
    });
    return bits;
  };
  const binding = (name: string, before: number, context: AstNode[]): number => {
    for (let i = context.length - 1; i >= 0; i--) {
      const scope = context[i]!;
      if (scope.type === 'BlockStatement') {
        const declaration = declarationIn(scope, name);
        if (declaration) {
          if ((declaration.start ?? Infinity) >= before) return UNKNOWN;
          const initial = isNode(declaration.init) ? origin(declaration.init, context.slice(0, i + 1)) : 0;
          return initial | assignments(scope, name, before, context.slice(0, i)) || UNKNOWN;
        }
      }
      if (FUNCTIONS.has(scope.type)) {
        const parameters = (scope.params as AstNode[]) ?? [];
        const parameter = parameters.find((p) => patternHas(p, name));
        if (!parameter) continue;
        if (responseType(parameter.typeAnnotation)) return RESPONSE;
        const call = context[i - 1];
        const callee = call?.type === 'CallExpression' ? unwrap(call.callee) : undefined;
        // A then callback receives the value its receiver resolves to, not a new caller input.
        if (parameters[0] === parameter && callee && memberChain(callee).at(-1) === 'then')
          return origin(callee.object, context.slice(0, i - 1));
        return UNKNOWN;
      }
    }
    const parameter = params.find((p) => patternHas(p, name));
    if (!parameter) return UNKNOWN;
    const initial = responseType(parameter.typeAnnotation) ? RESPONSE : REQUEST;
    const body = parents.find((p) => p.type === 'BlockStatement');
    return initial | (body ? assignments(body, name, before, []) : 0);
  };
  return origin(value, parents) !== REQUEST;
}
