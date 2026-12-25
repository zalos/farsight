import type { StringEntry } from './strings.js';
const same = (text: string, define: string): StringEntry => ({ hud: text, professional: text, define });
export const FUNCTION_USE_STRINGS: Record<string, StringEntry> = {
  'functionUse.called': same('has a direct caller', 'A calls relationship reaches this item. This names a static call, not a recorded execution.'),
  'functionUse.entered': same('has an execution entry', 'Code reaches this function through a render, HTTP entry or message-consumer relationship. It is not an unused function even when no calls edge points at it.'),
  'functionUse.referenced': same('referenced, no direct caller', 'Other code uses this function as a value, but the graph has no calls relationship to it. Naming a function does not prove it runs.'),
  'functionUse.none': same('no caller', 'The graph has no calls relationship or function-value reference to this item. Dynamic uses may not have been read.'),
  'impact.references.only': same('referenced by code', 'Code names this item as a value. These references do not establish a call or an execution on this walk.'),
  'impact.references.by': same('referenced by', 'Code that names this function as a value. These references are listed apart and never added to call reach or followed as execution.'),
  'impact.references.onlyOut': same('references, no direct calls', 'This item names functions as values but has no outgoing execution relationship in this impact result. The named functions are listed separately.'),
  'impact.references.out': same('references', 'Functions this item names as values. A reference does not prove the function runs.'),
};
