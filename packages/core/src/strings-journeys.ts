// The journey organisation's words (docs/proposals/journey-organisation-and-config-files.md §4, §7):
// journeys shown by persona, then by group, in the order the manifests and the config declare.
// Spread into STRINGS in strings.ts like strings-deps.ts. Same rules as the rest of the catalog:
// both registers, a define on every word a reader may not know, defines in plain words (no
// backticks, no markdown, no dotted identifiers, no placeholders). The viewer lane adds its
// own words below this block.
import type { StringEntry } from './strings.js';

function same(word: string, define?: string): StringEntry {
  return define ? { hud: word, professional: word, define } : { hud: word, professional: word };
}
function one(word: string, pluralKey: string): StringEntry {
  return { hud: word, professional: word, singularOf: pluralKey };
}

export const JOURNEYS_STRINGS: Record<string, StringEntry> = {
  'journeys.noGroup': {
    hud: 'Other quests',
    professional: 'Other journeys',
    define: 'Journeys whose design names no group for this person, listed after the groups the design declares.',
  },
  'count.scope.persona': same('for this persona',
    'What the number beside it counts over: the journeys one kind of person lives in, as the design declares it. A journey made for two kinds of person is counted under each.'),
  'count.scope.group': same('in this group',
    'What the number beside it counts over: one group of journeys under one kind of person, such as the ways in or the things a person can do.'),
  'count.unit.journeys': same('{n} journeys',
    'Named journeys the design declares: features a person moves through screen by screen. Across every source each journey is counted once, however many kinds of person it is shown under.'),
  'count.unit.journeysOne': one('1 journey', 'count.unit.journeys'),
  'count.unit.journeysBuilt': same('{n} of {m} journeys built',
    'Journeys whose every screen exists in code, out of the journeys counted beside it. A journey with some screens built and some not is not counted as built.'),
  'count.unit.personas': same('{n} personas',
    'The kinds of person the journeys are for, as the design names them, with a heading of their own. Journeys that name nobody sit under one more heading at the end, which is counted too.'),
  'count.unit.personasOne': one('1 persona', 'count.unit.personas'),
  'count.unit.groups': same('{n} groups',
    'Groups of journeys shown under the kinds of person, such as the ways in and the things a person can do. A group shown under two kinds of person is counted under each.'),
  'count.unit.groupsOne': one('1 group', 'count.unit.groups'),
  // the viewer's words (lane C): the organised front door, its filter and the journey header
  'journeys.persona.title': {
    hud: 'Quest lines', professional: 'Journeys by who uses them',
    define: 'Every journey the design manifests in scope declare, organised by the person it is for and then by its group, in the order the manifests and the configuration declare them.',
  },
  'journeys.persona.sub': same('Who each journey is for, then its group, in the order the manifests declare.'),
  'journeys.persona.undeclared': same('named only by its journeys',
    'A journey names this person, and no manifest or configuration declares it, so it has no description and follows the declared people in alphabetical order.'),
  'journeys.persona.filtered': same('Showing {what} only'),
  'journeys.persona.showAll': same('show everyone'),
  'journeys.persona.toggle': same('Show or hide this group of journeys'),
  'journeys.persona.empty': same('No journey matches this filter.'),
  'journeys.persona.for': same('For',
    'Who this journey is for and the group it sits in, as the design manifest or the configuration declares them.'),
  'journeys.storyline.prev': same('Open the journey before this one in the storyline'),
  'journeys.storyline.next': same('Open the journey after this one in the storyline'),
  // a persona per screen (lane persona, 2026-10-13): who uses each screen, and what said so
  'journeys.persona.with': same('with {names}',
    'Some screens of this journey are used by another kind of person: the screen row in the design, the routes a persona declares, or the sign-in check the screen\'s code meets places them with that person.'),
  'journeys.personaFrom.screen': same('the design names who uses this screen',
    'The screen\'s own row in the design manifest names the person who uses it, which wins over everything else.'),
  'journeys.personaFrom.routes': same('its address is one this person\'s screens live under',
    'A person in the design declares the addresses their screens live under, and this screen\'s address is one of them.'),
  'journeys.personaFrom.guard': same('its code signs this person in',
    'The code this screen runs meets a sign-in check that lets in only this kind of person, so the screen is theirs.'),
  'journeys.personaFrom.journey': same('the journey is for this person',
    'Nothing names who uses this screen on its own, so it takes the first person its journey is for.'),
  'count.unit.personaScreens': same('{n} screens',
    'Screens of the declared journeys, each counted once and placed with the person who uses it: by its own row in the design, by the addresses a person declares, by the sign-in check its code meets, or else by its journey.'),
  'count.unit.personaScreensOne': one('1 screen', 'count.unit.personaScreens'),
  'count.part.personaFromScreen': same('{n} named by their screen row', 'Screens whose own row in the design manifest names who uses them.'),
  'count.part.personaFromScreenOne': one('1 named by its screen row', 'count.part.personaFromScreen'),
  'count.part.personaFromRoutes': same('{n} by their address', 'Screens whose address is one a person in the design declares their screens live under.'),
  'count.part.personaFromRoutesOne': one('1 by its address', 'count.part.personaFromRoutes'),
  'count.part.personaFromGuard': same('{n} by the sign-in check their code meets', 'Screens whose code meets a sign-in check that lets in only one kind of person.'),
  'count.part.personaFromGuardOne': one('1 by the sign-in check its code meets', 'count.part.personaFromGuard'),
  'count.part.personaFromJourney': same('{n} by their journey', 'Screens nothing else places, so they take the first person their journey is for.'),
  'count.part.personaFromJourneyOne': one('1 by its journey', 'count.part.personaFromJourney'),
  'journeys.persona.alsoUnder': same('also for {names}',
    'This journey is for more than one person, so it is listed under each of them and counted once in the total.'),
  // storylines (round-2026-10-05 §2): a named chain of journeys across features and personas — questline in
  // the game register, beside quest log and fast travel; storyline in the professional one
  'count.scope.storyline': {
    hud: 'in this questline', professional: 'in this storyline',
    define: 'What the number beside it counts over: the journeys one storyline chains together, in its order. A journey is counted once however often a storyline names it.',
  },
  'count.unit.storylines': {
    hud: '{n} questlines', professional: '{n} storylines',
    define: 'Named chains of journeys the design declares: the whole life of one business thing, such as an invoice from upload to payment, across features and kinds of person.',
  },
  'count.unit.storylinesOne': { hud: '1 questline', professional: '1 storyline', singularOf: 'count.unit.storylines' },
  'journeys.storyline.title': {
    hud: 'Questlines', professional: 'Storylines',
    define: 'The whole life of one business thing across many journeys and both kinds of person, such as an invoice from upload to payment, as the design manifest or the configuration declares it, journey by journey in order.',
  },
  'journeys.storyline.sub': same('Each one follows one thing from start to end, journey by journey, whoever does the work.'),
  'journeys.storyline.stepOf': same('step {n} of {m}',
    'Where this journey stands in the storyline: its place in the order the design declares, out of the journeys the storyline chains.'),
  'journeys.storyline.bizStepOf': same('journey {n} of {m}',
    'Where this journey stands in the storyline: its place in the order the design declares, out of the journeys the storyline chains.'),
  'journeys.storyline.in': {
    hud: 'in questline: {name}', professional: 'in storyline: {name}',
    define: 'This journey is part of a storyline the design declares; the number after it says where it stands in that chain.',
  },
  'journeys.storyline.openMap': same('open on the Map'),
  'journeys.storyline.openFirst': same('open the first journey'),
  'journeys.storyline.empty': same('No journey of this storyline is in scope.'),
  'map.storyline.pick': {
    hud: 'Questline', professional: 'Storyline',
    define: 'Draw only the journeys of one storyline, in its order, as one band with a line from each journey to the next. All draws every journey again.',
  },
  'map.storyline.all': same('All journeys',
    'Every journey in scope, in the bands chosen beside it: no storyline picked.'),
  'map.storyline.step': same('step {n} of {m}',
    'Where this journey stands in the storyline on the board: its place in the order the design declares, out of the journeys the storyline chains.'),
  'map.storyline.bizStep': same('journey {n} of {m}',
    'Where this journey stands in the storyline on the board: its place in the order the design declares, out of the journeys the storyline chains.'),
  'map.link.then': same('then',
    'The next journey in the storyline on the board: the line runs from each journey to the one the design declares after it.'),
  'map.band.group': same('group',
    'A group of journeys under this kind of person, as the design declares it: its journeys start on a row of their own.'),
  // storylines, second pass (swarm-fixes 2026-10-05 §6): a branch the design declares, an unknown storyline said
  // so, fast travel to a storyline, and the test evidence of its journeys
  'journeys.storyline.branch': same('branch',
    'A journey that leaves the storyline at one of its journeys only when a condition holds, such as a correction or a rejection, and may come back into the chain later. The design declares it with the journey it leaves from and the condition; it is never guessed from the code.'),
  'journeys.storyline.branchOf': same('branch of {name}',
    'Not every case goes through this journey: it leaves the storyline at the journey named here, only when the condition beside it holds.'),
  'journeys.storyline.when': same('when {when}',
    'The condition that takes a case down this branch, in the words the design wrote.'),
  'journeys.storyline.rejoins': same('back to {name}',
    'The journey of the storyline this branch comes back to, as the design declares it.'),
  'journeys.storyline.noReturn': same('does not come back',
    'The design names no journey this branch returns to: a case that takes it leaves the storyline here.'),
  'count.part.storylineSteps': same('{n} on the main path', 'The journeys the storyline chains in order, the ones every case goes through.'),
  'count.part.storylineStepsOne': one('1 on the main path', 'count.part.storylineSteps'),
  'count.part.storylineBranches': same('{n} branches', 'The journeys a case takes only when a condition holds, each leaving the storyline at one of its journeys.'),
  'count.part.storylineBranchesOne': one('1 branch', 'count.part.storylineBranches'),
  'journeys.storyline.unknown': {
    hud: 'No questline called “{id}” is declared here.', professional: 'No storyline called “{id}” is declared here.',
    define: 'The link names a storyline that no design manifest or config file in scope declares, so the board draws nothing for it rather than every journey. Pick one that is declared, or draw every journey.',
  },
  'journeys.storyline.known': {
    hud: 'Questlines declared here:', professional: 'Storylines declared here:',
    define: 'The storylines the design manifests and config files in scope declare, each one a link that draws it.',
  },
  'journeys.storyline.noneKnown': {
    hud: 'No questline is declared in scope.', professional: 'No storyline is declared in scope.',
    define: 'Nothing in scope declares a storyline: a design manifest or a config file lists them in its storylines block.',
  },
  'search.kind.storyline': {
    hud: 'questline', professional: 'storyline',
    define: 'A named chain of journeys the design declares. Picking one draws it on the Map, or shows it on the Journeys page when the Map is off.',
  },
  'count.unit.storylineObserved': same('{n} of {m} journeys with a run’s evidence',
    'Of the journeys of this storyline whose tests have been read, how many a test run observed without the code having changed since: a results report or a coverage report placed a run on their code. The breakdown splits them by the evidence word each journey shows.'),
  'count.part.evRun': same('{n} with a run’s evidence', 'Journeys whose evidence word says a run observed their code, with no code change indexed since the run.'),
  'count.part.evPast': same('{n} with earlier evidence', 'Journeys whose evidence is from before the code changed. Their cell labels carry the two-sided freshness comparison.'),
  'count.part.evRunOne': one('1 with a run’s evidence', 'count.part.evRun'),
  'count.part.evPartly': same('{n} declared or reached only', 'Journeys whose tests only declare that they cover them, or reach their code by import, with no run seen over it.'),
  'count.part.evPartlyOne': one('1 declared or reached only', 'count.part.evPartly'),
  'count.part.evNone': same('{n} with no test', 'Journeys no test reaches at all.'),
  'count.part.evNoneOne': one('1 with no test', 'count.part.evNone'),
  'count.part.evUnread': same('{n} not read yet', 'Journeys the board has not read yet, so their evidence is not known here.'),
  'count.part.evUnreadOne': one('1 not read yet', 'count.part.evUnread'),
  'map.link.branch': same('when',
    'A line from a journey of the storyline down to a branch: a case takes the branch only when the condition written on the line holds.'),
  'map.link.rejoin': same('back to',
    'A dashed line from a branch back to the journey of the storyline it comes back to.'),
};
