// The viewer prints core's screen-cut warning and its declared-not-reached facts; it never classifies a cut.
import { esc, currentLens } from '../store.js';
import { t, plainWords } from '../strings.js';
import { sym } from '../sym.js';
import { countedHtml, countedText, countedTipArgs, defAttrs } from './counted.js';
import { tipAttrs, registerTip, numberTip } from './tooltip.js';
import { clauseHtml } from './ask.js';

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
  if (!row) return '';
  const words = row.declared && row.declared.n ? countedText(row.declared) : '';
  return (
    '<span class="map-walk-cut"' +
    tipAttrs({ id: 'viewerWalkCut', args: row }) +
    '>' +
    sym('warning') +
    '<span class="wc-title">' +
    esc(t('viewer.cut.short')) +
    '</span>' +
    (words ? '<span class="wc-count">' + esc(words) + '</span>' : '') +
    '</span>'
  );
}

/** The active screen's warning beside the action count; all resolved missing actions stay available in its list. */
export function walkCutDetailHtml(data, screenId) {
  const row = screenWalkCut(data, screenId);
  if (!row) return '';
  const actions = ((data && data.declaredNotReached) || []).filter((action) => action.screenId === screenId);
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
              defAttrs('viewer.cut.declaredNotReached') +
              '>' +
              esc(currentLens() === 'business' ? plainWords(action.label) : action.label) +
              ' · ' +
              esc(t('viewer.cut.declaredNotReached')) +
              '</span></li>',
          )
          .join('') +
        '</ul></details>'
      : '') +
    '</div>'
  );
}
