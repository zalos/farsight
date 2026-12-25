import type { StringEntry } from './strings.js';

const same = (word: string, define: string): StringEntry => ({ hud: word, professional: word, define });
export const VIEWER_CUT_STRINGS: Record<string, StringEntry> = {
  'viewer.cut.declaredActions': same('{n} declared actions not reached', 'Resolved actions the design declares for this screen that this journey’s limited walk did not reach. These are separate from the reached-action count. The drill names them; this does not say the code cannot call them.'),
  'viewer.cut.declaredActionsOne': { hud: '1 declared action not reached', professional: '1 declared action not reached', singularOf: 'viewer.cut.declaredActions' },
  'viewer.cut.part.declaredActions': same('declared actions', 'Operations the design declares for this screen that the limited walk did not reach, each operation counted once on the screen.'),
  'viewer.cut.declaredNotReached': same('declared, not reached', 'The design declares this resolved action. This limited walk did not reach it; that is not a claim that the code cannot call it.'),
  'map.biz.walkCut.declaredActions': same('{n} actions it offers were not read', 'Available actions the design offers on this screen that this journey’s limited reading did not reach. Switched-off and unbuilt actions are counted apart; this does not say these actions cannot run.'),
  'map.biz.walkCut.declaredActionsOne': { hud: '1 action it offers was not read', professional: '1 action it offers was not read', singularOf: 'map.biz.walkCut.declaredActions' },
  'map.biz.walkCut.declaredNotReached': same('offered here, not reached', 'The design offers this available action on this screen. The limited reading did not reach it; this does not say the code cannot call it.'),
};
