import type { StringEntry } from './strings.js';
const same = (word: string, define: string): StringEntry => ({ hud: word, professional: word, define });
export const TOUR_MOVE_STRINGS: Record<string, StringEntry> = {
  'tour.move.priorNotRead': same('The prior-status check for the {record} was not read.', 'The reader could not identify the written record instance or establish its prior-status check. This does not claim the code leaves the move unchecked.'),
  'tour.move.operationNotRead': same('The kind of write for the {record} was not read.', 'The write was found, but whether it inserts a new record or updates an existing one could not be established.'),
  'tour.move.otherWalk': same('{writer}: move to {status} for the {record} reached from {action}, not on this walk.', 'An action reaches this lifecycle writer, using the same action-move or writer-within-action reach as the status answer, but this tour did not show its hand-off.'),
  'tour.move.offWalk': same('{writer}: move to {status} for the {record} is behind {flag} = {value} in {action}, not on this walk.', 'The action reaches the writer through a call a constant switches off. The move is named with its switch, not credited as live work.'),
  'tour.move.checkedCurrent': same('The code checks the {record}’s current status before writing the new one.', 'The write checks the status read from this same record, even when that status is a runtime value rather than one named constant.'),
  'tour.move.outcome': same('{status} when {when}.', 'One possible result of the same conditional write, with the condition that selects it. These results are alternatives, not successive moves.'),
  'tour.move.whoBusiness': same('{persona} moves the {record} to {status} with “{action}” on {screen}; “{writer}” makes the change.', 'Who makes the move, with which action on which screen, and the writing action in its own business words.'),
  'tour.move.unattached': same('{writer}: move to {status} for the {record} found, not attached to an action.', 'The walk reaches this writer and its lifecycle move, but no action stop owns it. The move is reported here so it is not silently omitted.'),
};
