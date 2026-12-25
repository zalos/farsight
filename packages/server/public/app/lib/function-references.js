// Function-value evidence is named separately from execution-shaped viewer relationships.
export const isReferenceEdge = (edge) => edge && edge.kind === 'references';
export const relationEdges = (edges) => (edges || []).filter((edge) => !isReferenceEdge(edge));

export function impactReportState(report) {
  return report?.hops?.length ? 'ok' : report?.references?.length ? 'references' : 'none';
}

export function focusNeighbourhood(edges, id, depth) {
  const adjacent = new Map();
  for (const edge of edges || []) {
    if (isReferenceEdge(edge)) continue;
    for (const [a, b] of [
      [edge.from, edge.to],
      [edge.to, edge.from],
    ]) {
      if (!adjacent.has(a)) adjacent.set(a, []);
      adjacent.get(a).push(b);
    }
  }
  const seen = new Set([id]);
  let frontier = [id];
  for (let d = 0; d < depth && frontier.length; d++) {
    const next = [];
    for (const from of frontier)
      for (const to of adjacent.get(from) || [])
        if (!seen.has(to)) {
          seen.add(to);
          next.push(to);
        }
    frontier = next;
  }
  return seen;
}

// Adapters provide catalog words, tips and escaped display names; this renderer has no global state.
export function referenceSectionHtml(
  report,
  { escape, word, tip = () => '', name = (row) => row.name, professional = true },
) {
  if (!report?.references?.length) return '';
  const heading = report.direction === 'downstream' ? 'impact.references.out' : 'impact.references.by';
  const only = impactReportState(report) === 'references';
  const summary = report.direction === 'downstream' ? 'impact.references.onlyOut' : 'impact.references.only';
  return (
    '<section class="imp-hop reference-section">' +
    (only ? '<p' + tip(summary) + '>' + escape(word(summary)) + '</p>' : '') +
    '<h3 class="hud-label"' +
    tip(heading) +
    '>' +
    escape(word(heading)) +
    '</h3><ul class="imp-list">' +
    report.references
      .map((row) => {
        const loc = row.via?.loc || row.loc;
        return (
          '<li><a href="#/codemap?node=' +
          encodeURIComponent(row.nodeId) +
          '">' +
          escape(name(row)) +
          '</a>' +
          (professional && loc ? ' <span class="loc">' + escape(loc.path) + ':' + Number(loc.line) + '</span>' : '') +
          '</li>'
        );
      })
      .join('') +
    '</ul></section>'
  );
}
