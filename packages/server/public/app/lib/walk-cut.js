// The viewer prints core's screen-cut warning and its declared-not-reached facts; it never classifies a cut.
import { esc, currentLens } from '../store.js';
import { t, plainWords } from '../strings.js';
import { sym } from '../sym.js';
import { countedHtml, countedText, countedTipArgs, defAttrs } from './counted.js';
import { tipAttrs, registerTip, numberTip } from './tooltip.js';
import { clauseHtml } from './ask.js';
import { callEvidenceKey } from './map-model.js';

/** The card's qualifier also travels in its accessible name. */
export function walkCutWords(row) {
  return row && row.declared && row.declared.n > 0 ? countedText(row.declared) : '';
}

export function screenWalkCut(data, screenId) {
  return (((data && data.summary) || {}).walkCuts || []).find((row) => row.screenId === screenId);
}

registerTip('viewerWalkCut', (_el, row) => {
  if (!row || !row.warning) return '';
  return (
    (row.declared && row.declared.n ? numberTip(countedTipArgs(row.declared, '/api/journey')) : '') +
    '<p>' +
    clauseHtml(row.warning, { chips: false, api: '/api/journey' }) +
    '</p>'
  );
});

/** A compact, always-visible qualifier on the screen's existing reached-action count. */
export function walkCutChipHtml(row) {
  const words = walkCutWords(row);
  if (!words) return '';
  return (
    '<span class="map-walk-cut" tabindex="-1"' +
    tipAttrs({ id: 'viewerWalkCut', args: row, noFocus: true }) +
    '>' +
    sym('warning') +
    '<span class="wc-count">' +
    esc(words) +
    '</span>' +
    '</span>'
  );
}

/** A capped screen without a card still has its core warning on the journey. */
export function journeyWalkCutHtml(data, model) {
  const shown = new Set(((model && model.screens) || []).map((screen) => screen.id));
  const omitted = (((data && data.summary) || {}).walkCuts || []).filter(
    (row) => row.declared && row.declared.n > 0 && !shown.has(row.screenId),
  );
  if (!omitted.length) return '';
  return (
    '<div class="map-walk-cut-head">' +
    omitted
      .map((row) => '<p>' + sym('warning') + clauseHtml(row.warning, { chips: false, api: '/api/journey' }) + '</p>')
      .join('') +
    '</div>'
  );
}

/** The active screen's warning beside the action count; all resolved missing actions stay available in its list. */
export function walkCutDetailHtml(data, screenId) {
  const row = screenWalkCut(data, screenId);
  if (!row || !row.declared || !row.declared.n) return '';
  const actions = ((data && data.declaredNotReached) || []).filter((action) => action.screenId === screenId);
  const evidenceKey = callEvidenceKey(
    { evidence: 'declared', notReached: true },
    { business: currentLens() === 'business' },
  );
  return (
    '<div class="jrn-walk-cut">' +
    sym('warning') +
    '<span>' +
    clauseHtml(row.warning, { chips: false, api: '/api/journey' }) +
    '</span>' +
    (actions.length
      ? '<details class="jrn-walk-declared"><summary>' +
        countedHtml(row.declared, '/api/journey') +
        '</summary><ul>' +
        actions
          .map(
            (action) =>
              '<li><span' +
              defAttrs(evidenceKey) +
              '>' +
              esc(currentLens() === 'business' ? plainWords(action.label) : action.label) +
              ' · ' +
              esc(t(evidenceKey)) +
              (action.reason
                ? ' · <span' +
                  defAttrs('tour.walk.actionReason.' + action.reason) +
                  '>' +
                  esc(t('tour.walk.actionReason.' + action.reason)) +
                  '</span>'
                : '') +
              '</span></li>',
          )
          .join('') +
        '</ul></details>'
      : '') +
    '</div>'
  );
}

/** A recorded limit with nothing declared lost is a technical note at the code stop only. */
export function walkCutCodeNoteHtml(data, screenId) {
  if (currentLens() === 'business') return '';
  const row = screenWalkCut(data, screenId);
  if (!row || !row.warning || !row.declared || row.declared.n) return '';
  return '<p class="jrn-walk-note note">' + clauseHtml(row.warning, { chips: false, api: '/api/journey' }) + '</p>';
}
