import type { StringEntry } from './strings.js';

const same = (word: string, define: string): StringEntry => ({ hud: word, professional: word, define });
export const VIEWER_CUT_STRINGS: Record<string, StringEntry> = {
  'viewer.cut.short': same('walk cut', 'The walk stopped following some work on this screen. The detail names the limit and the declared actions not reached; a re-visit does not count as a cut.'),
  'viewer.cut.declaredActions': same('{n} declared actions not reached', 'Resolved actions the design declares for this screen that this journey’s limited walk did not reach. These are separate from the reached-action count. The drill names them; this does not say the code cannot call them.'),
  'viewer.cut.declaredActionsOne': { hud: '1 declared action not reached', professional: '1 declared action not reached', singularOf: 'viewer.cut.declaredActions' },
  'viewer.cut.part.declaredActions': same('declared actions', 'Operations the design declares for this screen that the limited walk did not reach, each operation counted once on the screen.'),
  'viewer.cut.declaredNotReached': same('declared, not reached', 'The design declares this resolved action. This limited walk did not reach it; that is not a claim that the code cannot call it.'),
};
