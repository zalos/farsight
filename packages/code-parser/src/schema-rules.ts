import { isNode, memberChain, type AstNode } from './walk.js';

const CONSUMERS = new Set(['parse', 'safeParse', 'parseAsync', 'safeParseAsync', 'encode', 'decode', 'toJSONSchema']);
/** Follow the receiver spine only: nested schemas in arguments never establish the initializer's root. */
export function schemaRoot(value: unknown): string | undefined {
  let n = value;
  if (!isNode(n) || n.type !== 'CallExpression') return;
  const tail = memberChain(n.callee).at(-1);
  if (tail && CONSUMERS.has(tail)) return;
  while (isNode(n)) {
    if (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression'].includes(n.type))
      n = n.expression;
    else if (n.type === 'CallExpression') {
      const callee = n.callee;
      if (!isNode(callee) || !['MemberExpression', 'StaticMemberExpression'].includes(callee.type) || callee.computed)
        return;
      n = callee.object;
    } else if (['MemberExpression', 'StaticMemberExpression'].includes(n.type) && !n.computed) n = n.object;
    else return n.type === 'Identifier' ? String(n.name) : undefined;
  }
}

/** Suppress a validation only when its actual argument reads a typed fetch Response, not its request sibling. */
export function readsResponsePayload(value: unknown, params: AstNode[], parents: AstNode[]): boolean {
  const responseNames = new Set<string>();
  const bind = (p: AstNode) => {
    if (p.type !== 'Identifier') return;
    const ann = p.typeAnnotation as AstNode | undefined;
    const type = ann?.typeAnnotation as AstNode | undefined;
    const name = (type?.typeName as AstNode | undefined)?.name;
    if (type?.type === 'TSTypeReference' && name === 'Response') responseNames.add(String(p.name));
    else responseNames.delete(String(p.name));
  };
  params.forEach(bind);
  for (const p of parents)
    if (['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(p.type))
      for (const param of (p.params as AstNode[]) ?? []) if (isNode(param)) bind(param);
  const binding = (name: string, before: number): AstNode | null | undefined => {
    for (let i = parents.length - 1; i >= 0; i--) {
      const scope = parents[i]!;
      if (scope.type !== 'BlockStatement') continue;
      for (const statement of (scope.body as AstNode[]) ?? []) {
        if ((statement.start ?? Infinity) >= before || statement.type !== 'VariableDeclaration') continue;
        for (const decl of (statement.declarations as AstNode[]) ?? [])
          if (isNode(decl.id) && decl.id.type === 'Identifier' && decl.id.name === name)
            return statement.kind === 'const' && isNode(decl.init) ? decl.init : null;
      }
    }
    return undefined;
  };
  const receiver = (name: string, before: number, seen = new Set<string>()): boolean => {
    if (seen.has(name)) return false;
    seen.add(name);
    const local = binding(name, before);
    if (local === undefined) return responseNames.has(name);
    return local?.type === 'Identifier' && receiver(String(local.name), local.start ?? before, seen);
  };
  const payload = (value: unknown, seen = new Set<string>()): boolean => {
    let n = value;
    while (
      isNode(n) &&
      ['AwaitExpression', 'TSAsExpression', 'TSNonNullExpression', 'ParenthesizedExpression'].includes(n.type)
    )
      n = n.argument ?? n.expression;
    if (!isNode(n)) return false;
    if (n.type === 'Identifier') {
      if (seen.has(String(n.name))) return false;
      seen.add(String(n.name));
      return payload(binding(String(n.name), n.start ?? Infinity), seen);
    }
    if (n.type !== 'CallExpression' || ((n.arguments as unknown[]) ?? []).length) return false;
    const chain = memberChain(n.callee);
    return (
      chain.length === 2 &&
      receiver(chain[0]!, n.start ?? Infinity) &&
      ['json', 'text', 'arrayBuffer', 'blob', 'formData'].includes(chain[1]!)
    );
  };
  return payload(value);
}
