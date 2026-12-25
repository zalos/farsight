import { journey, journeySummary, type GraphIndex, type Journey, type JourneySummary } from './query.js';
import { screensFor } from './design.js';

const WALKS = new WeakMap<GraphIndex, Map<string, { j: Journey; sum?: JourneySummary } | null>>();
/** The default walk once per immutable graph index. Custom limits deliberately bypass this cache. */
export function flowJourney(index: GraphIndex, id: string): Journey | null {
  let walks = WALKS.get(index);
  if (!walks) {
    walks = new Map();
    WALKS.set(index, walks);
  }
  if (!walks.has(id)) {
    try {
      walks.set(id, { j: journey(index, id) });
    } catch {
      walks.set(id, null);
    }
  }
  return walks.get(id)?.j ?? null;
}
/** The same walk and its summary, folded at most once. Hop-only readers do not pay for a summary. */
export function flowSummary(index: GraphIndex, id: string): { j: Journey; sum: JourneySummary } | null {
  const j = flowJourney(index, id);
  if (!j) return null;
  const hit = WALKS.get(index)!.get(id)!;
  try {
    hit.sum ??= journeySummary(index, j, screensFor(index, id));
  } catch {
    return null;
  }
  return { j, sum: hit.sum };
}
