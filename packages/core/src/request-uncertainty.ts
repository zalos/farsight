import type { SegmentMarker } from './query.js';
import { counted, type Counted, type CountScope } from './counts.js';

type RequestMarker = Pick<SegmentMarker, 'kind' | 'via' | 'name'>;

/** Unknown HTTP destinations stay on the caller's side; neither class names an outside system. */
export function unmatchedRequestKind(marker: RequestMarker): 'path' | 'host' | undefined {
  if (marker.kind !== 'step' || marker.via !== 'http') return undefined;
  const path = marker.name.replace(/^[A-Z]+\s+/, '');
  return /^\/(?!\/)/.test(path) ? 'path' : 'host';
}

/** Distinct target nodes, not invocations: repeated fetches to one normalized pattern count once. */
export function unmatchedRequestCount(
  markers: (RequestMarker & Pick<SegmentMarker, 'nodeId'>)[],
  scope: CountScope,
  source: string,
): Counted {
  const targets = new Map(
    markers.flatMap((m) => {
      const kind = unmatchedRequestKind(m);
      return kind ? [[m.nodeId, kind] as const] : [];
    }),
  );
  const paths = [...targets.values()].filter((k) => k === 'path').length;
  return counted(targets.size, 'tour.count.unmatchedRequests', scope, source, {
    breakdown: [
      { key: 'tour.count.unmatchedPaths', n: paths },
      { key: 'tour.count.unreadHosts', n: targets.size - paths },
    ],
  });
}
