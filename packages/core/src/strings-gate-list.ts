import type { StringEntry } from './strings.js';

export const GATE_LIST_STRINGS: Record<string, StringEntry> = {
  'gate.list.places': {
    hud: '{n} places', professional: '{n} places',
    define: 'Distinct indexed gate and protected-part pairs sharing these requirement words. A repeat visit to the same pair adds no place; every source remains available.',
  },
  'gate.list.placeOne': { hud: '1 place', professional: '1 place', singularOf: 'gate.list.places' },
  'gate.list.inPlaces': {
    hud: '{words} ({places})', professional: '{words} ({places})',
    define: 'One requirement printed once with the number of indexed places that apply it. The places retain their own source, role list and evidence.',
  },
};
