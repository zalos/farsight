import type { StringEntry } from './strings.js';

export const GATE_LIST_STRINGS: Record<string, StringEntry> = {
  'gate.list.refusedWhen': { hud: 'Refused when: {words}', professional: 'Refused when: {words}', define: 'These words come from the message the code returns when it refuses the action. They describe the rejected case, not something that must hold before the action can proceed.' },
  'gate.list.places': {
    hud: '{n} places', professional: '{n} places',
    define: 'Distinct indexed gate and protected-part pairs sharing these requirement words. A repeat visit to the same pair adds no place; every source remains available.',
  },
  'gate.list.placesOne': { hud: '1 place', professional: '1 place', singularOf: 'gate.list.places' },
  'gate.list.reachedPlaces': { hud: '{n} of {m} places reached', professional: '{n} of {m} places reached', define: 'Indexed gate and protected-part pairs whose gate card has reached or observed test evidence, out of all the pairs in this printed requirement. The shared testVerdict fold supplies the evidence word; this subset does not credit the other places.' },
  'gate.list.reached': { hud: '{n} places reached', professional: '{n} places reached', define: 'The reached subset of this requirement’s indexed places. Its parts sum to the reached subset rather than all places.' },
  'gate.list.withReached': { hud: '{words} · {reached}', professional: '{words} · {reached}', define: 'A requirement with its indexed place count and the subset that has test evidence. Each place retains its own evidence.' },
  'gate.list.writer': { hud: '{action}: {words}', professional: '{action}: {words}', define: 'The checks on one action that writes the record named in the question. Checks are folded only within that action.' },
  'gate.list.placeRef': { hud: '{id} · {at}', professional: '{id} · {at}', define: 'One cited source place of a folded requirement, with its full indexed identity and recorded file and line.' },
  'gate.list.rolesFallback': { hud: 'roles: {roles}', professional: 'roles: {roles}', define: 'The role names indexed on this check, used only when no authored requirement words are available.' },
  'gate.list.declaredNeed': { hud: '{words} — {kind} declared in project settings', professional: '{words} — {kind} declared in farsight.config.json', define: 'The requirement was declared in project configuration. This provenance belongs beside the individual gate rather than inside its requirement words.' },
  'gate.list.bizDeclaredNeed': { hud: '{words} — {kind} declared in project settings', professional: '{words} — {kind} declared in project settings', define: 'Configuration provenance beside the individual gate, in the business register.' },
  'gate.list.declaredNeedAt': { hud: '{words} — {kind} declared in project settings', professional: '{words} — {kind} declared in farsight.config.json at {at}', define: 'A configuration declaration with a recorded source location. The declaration is not proof that an indexed implementation enforces it.' },
  'gate.list.distinct': { hud: '{words} ({detail})', professional: '{words} ({detail})', define: 'Equal requirement words with the known role, record, field, required value or tier that distinguishes this printed entry. The underlying source places keep their own facts.' },
  'gate.list.requiredValues': { hud: 'requires {values}', professional: 'requires {values}', define: 'The values the indexed requirement accepts, printed to distinguish otherwise equal requirement words.' },
  'gate.list.excludedValues': { hud: 'excludes {values}', professional: 'excludes {values}', define: 'The values the indexed requirement refuses, printed to distinguish otherwise equal requirement words.' },
  'gate.list.ownRecord': { hud: 'own record', professional: 'own record', define: 'This check concerns the record the action writes.' },
  'gate.list.relatedRecord': { hud: 'related record', professional: 'related record', define: 'This check concerns a record loaded beside the one the action writes.' },
  'gate.list.planned': { hud: 'planned', professional: 'planned', define: 'A declared requirement on an operation whose implementation is still planned.' },
  'gate.list.invariant': { hud: 'Printed requirement labels must be distinct.', professional: 'Printed requirement labels must be distinct.', define: 'The printed-list invariant: two entries cannot have identical words in either register. Indistinguishable entries retain all their source places in one printed group.' },
  'gate.list.inPlaces': {
    hud: '{words} ({places})', professional: '{words} ({places})',
    define: 'One requirement printed once with the number of indexed places that apply it. The places retain their own source, role list and evidence.',
  },
};
