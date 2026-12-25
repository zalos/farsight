import { isNode, type AstNode } from './walk.js';

export type ValueTarget = { target: string } | { file: string; name: string };
export interface FunctionValueUse {
  from: string;
  ref: ValueTarget;
  kind: 'calls' | 'references';
  method?: string;
  direct?: true;
}
interface Binding {
  declaration: AstNode;
  reassigned?: true;
  imported?: { file: string; name: string; namespace: boolean };
}
interface Scope {
  parent?: Scope;
  function: boolean;
  bindings: Map<string, Binding>;
}
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSInstantiationExpression',
  'ParenthesizedExpression',
  'ChainExpression',
]);
const IMMEDIATE = new Set([
  'map',
  'filter',
  'forEach',
  'some',
  'every',
  'find',
  'reduce',
  'sort',
  'then',
  'catch',
  'finally',
  'flatMap',
]);
const name = (n: unknown): string | undefined =>
  isNode(n) ? (typeof n.name === 'string' ? n.name : typeof n.value === 'string' ? n.value : undefined) : undefined;
const unwrap = (n: unknown): AstNode | undefined => {
  let node = isNode(n) ? n : undefined;
  while (node && WRAPPERS.has(node.type)) node = isNode(node.expression) ? node.expression : undefined;
  return node;
};
function pattern(n: unknown): AstNode[] {
  if (!isNode(n)) return [];
  if (n.type === 'Identifier') return [n];
  if (n.type === 'AssignmentPattern') return pattern(n.left);
  if (n.type === 'RestElement') return pattern(n.argument);
  if (n.type === 'TSParameterProperty') return pattern(n.parameter);
  if (n.type === 'ObjectPattern')
    return ((n.properties as AstNode[]) ?? []).flatMap((p) => pattern(p.type === 'Property' ? p.value : p));
  if (n.type === 'ArrayPattern') return ((n.elements as AstNode[]) ?? []).flatMap(pattern);
  return [];
}
const children = (n: AstNode) =>
  Object.entries(n)
    .filter(
      ([key]) =>
        ![
          'typeAnnotation',
          'typeParameters',
          'typeArguments',
          'returnType',
          'superTypeArguments',
          'implements',
        ].includes(key),
    )
    .flatMap(([, value]) => (Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : []));

/** Per-file lexical facts. Only ids, spans and resolved import names leave this reader. */
export class FunctionValues {
  private scopes = new WeakMap<AstNode, Scope>();
  private bindings = new WeakSet<AstNode>();
  private owners = new WeakMap<AstNode, string>();
  private functions = new WeakMap<AstNode, string>();
  private root: Scope = { function: true, bindings: new Map() };
  private exports = new Map<string, ValueTarget>();
  readonly stars: string[] = [];
  constructor(
    private program: AstNode,
    private resolveImport: (source: string) => string | null,
  ) {
    const bind = (p: unknown, scope: Scope, declaration: AstNode, imported?: Binding['imported']) => {
      for (const id of pattern(p)) {
        this.bindings.add(id);
        scope.bindings.set(String(id.name), { declaration, ...(imported ? { imported } : {}) });
      }
    };
    const visit = (n: AstNode, current: Scope, parent?: AstNode) => {
      if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') bind(n.id, current, n);
      let scope = current;
      if (
        FUNCTIONS.has(n.type) ||
        [
          'BlockStatement',
          'CatchClause',
          'ForStatement',
          'ForOfStatement',
          'ForInStatement',
          'SwitchStatement',
        ].includes(n.type)
      ) {
        scope = { parent: current, function: FUNCTIONS.has(n.type), bindings: new Map() };
      }
      this.scopes.set(n, scope);
      if (FUNCTIONS.has(n.type)) {
        if (n.type !== 'ArrowFunctionExpression') bind(n.id, scope, n);
        for (const p of (n.params as AstNode[]) ?? []) bind(p, scope, p);
      }
      if (n.type === 'CatchClause') bind(n.param, scope, n);
      if (n.type === 'VariableDeclarator') {
        let target = scope;
        if (parent?.kind === 'var') while (!target.function && target.parent) target = target.parent;
        bind(n.id, target, n);
      }
      if (n.type === 'ImportDeclaration') {
        const file = name(n.source),
          resolved = file ? this.resolveImport(file) : null;
        for (const spec of (n.specifiers as AstNode[]) ?? []) {
          const typeOnly = n.importKind === 'type' || spec.importKind === 'type';
          bind(
            spec.local,
            scope,
            spec,
            !typeOnly && resolved
              ? {
                  file: resolved,
                  name: spec.type === 'ImportDefaultSpecifier' ? 'default' : (name(spec.imported) ?? ''),
                  namespace: spec.type === 'ImportNamespaceSpecifier',
                }
              : undefined,
          );
        }
      }
      for (const child of children(n)) visit(child, scope, n);
    };
    visit(program, this.root);
    const mutations = (n: AstNode) => {
      if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
        for (const id of pattern(n.type === 'AssignmentExpression' ? n.left : n.argument)) {
          const binding = this.binding(id, String(id.name));
          if (binding) binding.reassigned = true;
        }
      }
      for (const child of children(n)) mutations(child);
    };
    mutations(program);
  }
  register(declaration: AstNode, body: AstNode | null, id: string): void {
    this.functions.set(declaration, id);
    this.owners.set(declaration, id);
    if (declaration.type === 'VariableDeclarator' && isNode(declaration.init)) {
      this.functions.set(declaration.init, id);
      this.owners.set(declaration.init, id);
    }
    if (body) this.owners.set(body, id);
  }
  private binding(node: AstNode, key: string): Binding | undefined {
    let scope = this.scopes.get(node);
    while (scope) {
      const hit = scope.bindings.get(key);
      if (hit) return hit;
      scope = scope.parent;
    }
    return undefined;
  }
  reference(node: AstNode): ValueTarget | undefined {
    return this.target(node);
  }
  private target(node: AstNode): ValueTarget | undefined {
    const n = unwrap(node);
    if (!n) return undefined;
    if (n.type === 'Identifier') {
      const binding = this.binding(n, String(n.name));
      if (!binding || binding.reassigned) return undefined;
      const target = this.functions.get(binding.declaration);
      if (target) return { target };
      return binding.imported && !binding.imported.namespace
        ? { file: binding.imported.file, name: binding.imported.name }
        : undefined;
    }
    if (
      (n.type === 'MemberExpression' || n.type === 'StaticMemberExpression') &&
      isNode(n.object) &&
      n.object.type === 'Identifier'
    ) {
      const binding = this.binding(n.object, String(n.object.name)),
        imported = binding?.imported;
      const key =
        !n.computed || (isNode(n.property) && typeof n.property.value === 'string') ? name(n.property) : undefined;
      if (imported?.namespace && key) return { file: imported.file, name: key };
    }
    return undefined;
  }
  collect(
    moduleId: string,
    emit: (use: FunctionValueUse, node: AstNode, parents: AstNode[]) => void,
  ): Map<string, ValueTarget> {
    const visit = (n: AstNode, owner: string, parents: AstNode[]) => {
      owner = this.owners.get(n) ?? owner;
      if ((n.type.startsWith('TS') && !WRAPPERS.has(n.type)) || n.type === 'ImportDeclaration') return;
      if (n.type === 'ExportAllDeclaration' && n.exportKind !== 'type') {
        const source = name(n.source),
          file = source ? this.resolveImport(source) : null;
        if (file) this.stars.push(file);
      }
      if (n.type === 'ExportNamedDeclaration') {
        if (n.exportKind === 'type') return;
        if (isNode(n.declaration)) {
          const declaration = n.declaration;
          for (const id of declaration.type === 'VariableDeclaration'
            ? ((declaration.declarations as AstNode[]) ?? []).flatMap((d) => pattern(d.id))
            : pattern(declaration.id)) {
            const ref = this.target(id);
            if (ref) this.exports.set(String(id.name), ref);
          }
        }
        const source = name(n.source),
          file = source ? this.resolveImport(source) : null;
        for (const spec of (n.specifiers as AstNode[]) ?? []) {
          if (spec.exportKind === 'type') continue;
          const local = isNode(spec.local) ? spec.local : undefined;
          const ref = file && local ? { file, name: name(local)! } : local ? this.target(local) : undefined;
          const exported = name(spec.exported);
          if (ref && exported) {
            this.exports.set(exported, ref);
            emit({ from: moduleId, ref, kind: 'references' }, spec, [...parents, n]);
          }
        }
      }
      if (n.type === 'ExportDefaultDeclaration' && isNode(n.declaration)) {
        const target = this.functions.get(n.declaration),
          ref = target ? { target } : this.target(n.declaration);
        if (ref) this.exports.set('default', ref);
      }
      if (n.type === 'Identifier' || n.type === 'MemberExpression' || n.type === 'StaticMemberExpression') {
        let expression = n,
          i = parents.length - 1;
        while (i >= 0 && WRAPPERS.has(parents[i]!.type)) expression = parents[i--]!;
        const parent = parents[i];
        const propertyName =
          parent &&
          !parent.computed &&
          ((['MemberExpression', 'StaticMemberExpression'].includes(parent.type) && parent.property === n) ||
            (parent.type === 'Property' && parent.key === n && parent.value !== n));
        const declarationName =
          parent &&
          [
            'ExportSpecifier',
            'LabeledStatement',
            'BreakStatement',
            'ContinueStatement',
            'MethodDefinition',
            'PropertyDefinition',
          ].includes(parent.type);
        const called = parent?.type === 'CallExpression' && parent.callee === expression;
        const tag = parent?.type === 'TaggedTemplateExpression' && parent.tag === expression;
        const constructed = parent?.type === 'NewExpression' && parent.callee === expression;
        if (
          !this.bindings.has(n) &&
          !propertyName &&
          !declarationName &&
          !tag &&
          !constructed &&
          (!called || parents.some((p) => p.type === 'TemplateLiteral'))
        ) {
          const ref = this.target(n);
          if (ref) {
            const args = parent?.type === 'CallExpression' ? ((parent.arguments as AstNode[]) ?? []) : [];
            const position = args.indexOf(expression),
              callee = unwrap(parent?.callee);
            const method =
              callee &&
              ['MemberExpression', 'StaticMemberExpression'].includes(callee.type) &&
              (!callee.computed || (isNode(callee.property) && typeof callee.property.value === 'string'))
                ? name(callee.property)
                : undefined;
            const immediate =
              method && IMMEDIATE.has(method) && (position === 0 || (method === 'then' && position === 1));
            emit(
              {
                from: owner,
                ref,
                kind: called || immediate ? 'calls' : 'references',
                ...(called ? { direct: true as const } : {}),
                ...(immediate ? { method } : {}),
              },
              called ? parent! : n,
              called ? parents.slice(0, i) : parents,
            );
          }
        }
      }
      for (const child of children(n)) visit(child, owner, [...parents, n]);
    };
    visit(this.program, moduleId, []);
    return this.exports;
  }
}
