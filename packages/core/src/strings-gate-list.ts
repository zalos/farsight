import type { StringEntry } from './strings.js';

export const GATE_LIST_STRINGS: Record<string, StringEntry> = {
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
  'gate.list.inPlaces': {
    hud: '{words} ({places})', professional: '{words} ({places})',
    define: 'One requirement printed once with the number of indexed places that apply it. The places retain their own source, role list and evidence.',
  },
};
