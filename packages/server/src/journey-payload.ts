import { counted, journeyCutWarning, type GraphIndex, type Journey, type JourneySummary } from '@farsight/core';

const PREVIEW = 32;
/** The core retains every frontier. Wire readers get exact scoped counts and a bounded preview. */
export function journeyCutPayload(j: Journey, sum: JourneySummary, details: boolean, index?: GraphIndex) {
  const groups = new Map<string, { screenId?: string; actionId?: string; reason: string; n: number }>();
  const byReason: Record<string, number> = {};
  for (const cut of j.cutPoints) {
    if (cut.reason === 'repeat') continue;
    const segment = cut.screenId
      ? undefined
      : sum.segments.find((s) => cut.parentStep >= s.from && cut.parentStep <= s.to);
    const screenId = cut.screenId ?? segment?.screen?.id;
    const key = JSON.stringify([screenId, cut.actionId, cut.reason]);
    const group = groups.get(key) ?? { screenId, actionId: cut.actionId, reason: cut.reason, n: 0 };
    group.n++;
    groups.set(key, group);
    byReason[cut.reason] = (byReason[cut.reason] ?? 0) + 1;
  }
  const walkCuts = index
    ? [...new Set(sum.user.map((screen) => screen.id))].flatMap((screenId) => {
        const warning = journeyCutWarning(index, j, screenId);
        if (!warning) return [];
        const operations = new Set(
          (j.declaredNotReached ?? []).filter((action) => action.screenId === screenId).map((action) => action.op),
        );
        return [
          {
            screenId,
            warning,
            declared: counted(
              operations.size,
              'viewer.cut.declaredActions',
              'journey.scopeHere',
              'journeyCutPayload → distinct journey.declaredNotReached operations on this screen',
              {
                bizUnit: 'map.biz.walkCut.declaredActions',
                breakdown: [{ key: 'viewer.cut.part.declaredActions', n: operations.size }],
              },
            ),
          },
        ];
      })
    : [];
  let left = PREVIEW;
  const summary = {
    ...sum,
    ...(walkCuts.length ? { walkCuts } : {}),
    segments: sum.segments.map((segment) => {
      const { cutPoints, ...rest } = segment;
      const preview = details ? cutPoints.slice(0, left) : [];
      left -= preview.length;
      return { ...rest, ...(details ? { cutPoints: preview } : {}) };
    }),
  };
  return {
    ...(details ? { cutPoints: j.cutPoints.filter((c) => c.reason !== 'repeat').slice(0, PREVIEW) } : {}),
    cutSummary: {
      total:
        sum.counted?.cutPoints ??
        counted(sum.counts.cutPoints, 'journey.cutPoints', 'journey.scopeAll', 'journeySummary.counts.cutPoints'),
      shown: counted(
        details ? Math.min(PREVIEW, sum.counts.cutPoints) : 0,
        'journey.cutPoints',
        'journey.scopeAll',
        'journeyCutPayload → previewed omitted frontiers',
      ),
      byReason,
      groups: [...groups.values()].map(({ n, ...scope }) => ({
        ...scope,
        counted: counted(
          n,
          'journey.cutPoints',
          'journey.scopeHere',
          'journeyCutPayload → omitted frontiers in this screen/action/reason',
        ),
      })),
    },
    summary,
  };
}
