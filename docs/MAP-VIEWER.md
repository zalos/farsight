# Viewer map — modules, the journey's views, and the band mechanics

> Moved out of `AGENTS.md` so it is not read at the start of every session. Open it before editing
> `packages/server/public/`. The invariants that always apply — every string through the two-register catalog,
> every glyph through `sym()`, `pnpm lint:strings` gating both — stay in `AGENTS.md`.

Deliberately vanilla JS, no framework, no build step (Phase 1; replaced by the canvas `packages/app` in Phase 2) — don't over-invest, but keep it working. Since V3 P2 the old single `viewer.js` is split into ES modules under `public/app/`: `shell.js` (hash router — `#/portfolio · #/journeys · #/map[/<flow>] · #/codemap[?node=id] · #/apis[/<apiId>][?op=<routeId>|view=spec&line=N|view=compare] · #/changes/N...M · #/grammar`, all accept `@sync:N` + `?scope=` + `?lens=` + `?band=`; nav, chrome, role-based landing via `defaultSurface`, deep link wins), `store.js` (shared mutable state `S.*` + fetch layer + `expose()` for inline-onclick globals), `strings.js`/`sym.js` (two-register catalog client + SVG sprite accessors — every user-facing string goes through `t()`, every symbol through `sym()`; `pnpm lint:strings` enforces this and the `#/grammar` page renders the whole book), `keymap.js` (ALL key bindings central, one keymap — `⌘K · + − 0 (a stop) · v (the layout at the stop) · d (the dock) · j/k (the parts at the stop) · [ ] · ← → (beats) · h/l · p · w · g s (Settings) · g (the Map legend after the chord window) · a (walk me through it) · t · b · f · y · ? (the keymap, its only job) · esc (up one stop)`), ⌘K fast travel (`shell.js` `pick` → `travelTarget(n)`, 2026-09-25) arrives on the surface where the node can be seen — a flow as its journey on the Map (`#/map/<flow>`, the register's own view), an API on APIs, a test on its Tests detail, a route/page as its journey on the Map in the business register (the screen that shows it, else the walk from it), a gate as what it guards, anything else on the code map selected with no focus filter (`S.pendingFocus`, spent by `mountCodemap` → `arriveAt`); on the Map (the surface on screen) `mapTravel(n)` keeps the arrival on the Map — a flow its street, a page its journey's street with the screen open, a route a journey calls that street with the call's card open — and the palette row says *Map*; the palette row names the destination, and in the business register shows only the business name, `stories.js` (`@group Stories`, ADR 9 — the one place a story is drawn: `storiesSecHtml(n)` the inspector's Stories section for a component/page — story tabs by name, the picked story framed live (300 px, a click opens it large), *What it shows* from the story's JSDoc, the file line outside the business register, the Docs page when the running Storybook lists one, `not reached` + the start command + *Check again* when the Storybook does not answer, `none indexed` plus chips for the parts it renders that have stories; `openStoryLightbox` the large view, every story down the side, the frame at ~92vw × 88vh; `storyChipsHtml(screenStoryIds(n, components))` the chips on a journey screen card and storyboard scene — the screen, its components and what it renders within two hops, never a `plumbing` part; `storiesCatalogueHtml()` the *Components on show* catalogue under the Portfolio table, one row per Storybook then components grouped by title; one cached `/api/stories` answer per 15 s, *Check again* re-reads with `?refresh=1`; the journey's component span gains a story glyph), `share.js` (the live and the pinned, dated link, and the pin note — see *Export* below)/`impact.js`/`provenance.js` (stubs growing in P6/P3), `surfaces/*.js` (journeys is the front door — the journey's drawing the Map's stops reuse is `lib/journey-draw.js`, its pure folds `lib/journey-model.js`; codemap hosts today's graph; `apis.js` is the APIs tab — cards with defined counts, operations by tag, contract panel with consumers + call sites, line-anchored spec view, READ-ONLY compare drawer, all facts from `/api/apis*`; portfolio/changes/stewardship are honest placeholders), `lib/graph-render.js` (node-card/lane/edge renderer). Key mechanics: `displayNodes()` builds the display list (guards→badges; grouping via `effectiveGroup()` — parser `group` field OR embedded-component detection `embeddedRootOf()`); groups render collapsed as nodes or expanded as in-place `.groupbox` containers with mini-card members; flowing variable-height column layout in `render()`; `positions{}` drives SVG edge routing; lens = body class + CSS; theme = `data-theme`. Scope = multi-select: `scope` is `'all'` or an array of source names (persisted `fs-scope-v2`), picked in a grouped dropdown where collections are checkable groups (`buildScope`/`toggleScopeSrc`/`toggleScopeColl`); filtering is by repo name. `vsl(repo,path,line)` appends a ⧉ `vscode://file` deep link wherever a file:line is shown (fail-soft off `GRAPH.roots`). A journey is read on the Map — see *The five stops* below (the `#journey` overlay and its storyboard · timeline · sheet · drill views retired into the Map's stops and layouts, lanes round 2026-10-10). The Journeys picker mounts the **organised journeys** (persona → group → journeys, below) above a **Designs** section (`jrnMountDesigns` from `/api/design`: one card per manifest with its counts and its designed-not-built / built screens; the flows moved up into the organised section).

## The five stops — one journey, read on the Map (lanes round 2026-10-10, proposal 1)

The Map is the one place a journey is read. One zoom runs **ALL JOURNEYS → ONE JOURNEY → ONE SCREEN → ONE ACTION →
LINES** (the code behind a beat; the stop is *Lines* so only the register says CODE — round-3 swarm, 2026-10-11); one **LAYOUT** control changes meaning per stop; the lens, the calls and data (`p`) and the dock hold at every
stop. The front door (`#/journeys`: state of play, storylines, the journeys organised, designs, entry points) stays a
surface of its own; every door on it opens the Map.

| stop | draws | layouts (`v` cycles, the first is the default) | drawn by |
|---|---|---|---|
| all journeys | every journey as a card, banded; a storyline as its chain | `chain` · `lanes` (offered whenever the tree declares a storyline: one storyline's lanes, or with *All journeys* every storyline as its own band of lanes, stacked, each with its header) | `surfaces/map.js`, `surfaces/map-lanes.js` |
| one journey | its screens under the journey head (below) | `screens` (the street; the business register adds each screen's own sentence — the storyboard's look) · `lanes` (the one journey as swimlanes: `laneLayout` over a storyline of one journey — its persona's lane, a lane per store it writes, record pills — on `.map-jlanes-host`, fitted; a stage card opens its screen) · `table` (the Sheet: every stop across, every layer down) · `drill` (opens the action stop with the rail — below) | `surfaces/map.js`, `surfaces/map-stops.js` + `lib/journey-draw.js` |
| one screen | the property: the picture, the rail of eight tabs, the step bar | — (the slot says *one view*) | `surfaces/map-property.js` |
| one action | the action's beats across the layers of the system, the journey's screens as a strip | `beats` · `ladder` (time running down, one line per thing it did) · `drill` (the journey's **action rail** — every action of every screen as a numbered stop, the screens spanning them, `jrnDrillRailHtml` — over the beats in place of the strip; `[` `]` and a click move along it; the address is the action's, `?screen=&action=&layout=drill`) | `surfaces/map-stops.js` + `surfaces/journey-drill.js` |
| lines (the code) | the drill's inspector on the beat — DOCS · REQUEST / RESPONSE · CODE · FORKS · TESTS · CHANGE IMPACT — in the dock (right · bottom), or in place under the beats | — | `surfaces/journey-drill.js` inspector, `lib/map-dock.js` |

**The chrome holds still** (cleanup pass 2026-10-11, lane P1 — the owner's *"too difficult to know where the buttons are
as they keep changing"*). `chromeHtml` draws two rows that keep their places at every stop and width: **row 1** — the
level control in its short words (ALL · JOURNEY · SCREEN · ACTION · LINES; ACTION and LINES work from the journey stop:
its first action, the code in the dock), the LAYOUT control in one slot (`.map-layout-slot`; its choices change, the
slot does not), and the tools right-aligned (CALLS AND DATA · + − FIT · FULL SCREEN · COPY LINK · SAVE · the legend
glyph — Save saves the board at ALL and the stop on screen below it, `street` → `stopPicture`); the Affected bar, when
on, is a **third row under the crumb** (round-3 swarm: between rows 1 and 2 it moved WALK down a row and, wrapping,
widened the chrome past the window), so rows 1 and 2 never move; its LIST THESE opens the answer in the dock — the
tests to run first (spec file and line, each case's own last run), then journeys, screens and owners by distance, with
copy as CSV or JSON; **row 2** — the crumb on the left (clamped, whole in its tip) and on the right the as-of
stamp, the board's pickers (at ALL: storyline and *band by* inline, the comparison inline only while it is on;
otherwise — and below the board, all three — one **VIEW** menu, `pickersHtml` / `viewMenuHtml`), then **WALK at the
row's right end**, the same pixel column at every stop. `fitChrome` folds by measurement, row 2 first (`f-story` ·
`f-band` · `f-asof`); row 1 wraps (`f-wrap`) only on a window narrower than the product is read on.

**The journey head** (`drawHead` / `headBarHtml` in `map.js`) is a bar of the chrome under the toolbar at the JOURNEY ·
SCREEN · ACTION · CODE stops, never in the zoomable world (it rode over the first screen card at every zoom). It takes
**two lines and the description** (cleanup pass 2026-10-11, lane S — the owner's *"the header is now taking up 1/3 of the
screen height"*; with the chrome it stays within 170 px at 1920, 1440 and 1280 in every register, ~153 px on the
reference app, was ~188): **line 1** the name (one line, whole in its tip), *For <persona> · <group>* (`forLineHtml`;
*· with <B>* instead of *also for* when some of its screens are another persona's — `screenPersonaOthers()` in
`lib/journeys-model.js` over the row's `screenPersonas`, each person's screens and what placed them in the tip), the
storyline position with ‹ › (`storyNavLineHtml`), then the numbers on what the line has left — the street's chips
(`aggHtml`), or at the table layout the table's own count line (`tableCountHtml` ← `jrnHeaderHtml`) — folded to one `+n`
by measurement (`foldHead`): the status (`.k-built`, *n of m screens built*) and the test chip (the one verdict with its
scope and skips) never fold; the rest fold from the end, the `+n`'s tip lists them and its click opens the whole row in
the dock's *about* tab (`openAbout`, `.md-about-chips`). With no room even for the kept chips the storyline's words and
*For …* give way first (`.tight`), then the test chip at its tail (`.tight2`); the head never scrolls sideways. **Line 2**
the main record's lifecycle on one line (`headLifecycleHtml`: the record established by declared write actions (GET/HEAD excluded), on shared or own screens; the journey’s name selects among proven records, then operation-name agreement, fewer journeys’ write actions and declaration order rank the remaining ties; its *what each
one means* is a glyph, `lifecycleStripHtml(…, { compact: true })`, opening the table in the dock; a second record is one
`+n record ▸` that opens the others' strips and tables in the dock). Then the description's first sentence, one clamped
line, with *more ›* (the rest in the dock). Every host of the stage starts under the chrome and the head (`--map-top` =
`--map-chrome-h` + `--map-head-h`, both measured); a move to a journey draws the head first (`drawHead(id)`,
`MAP.headHold`), so the frame is measured under it. In the world a street keeps one line: its name.

**The lanes at the street's density** (lane S — the owner's *"the steps text is too large and the keys are using
vertical space"*). `LANE_K` is 1 (a board px is a world unit, so ×1.0 reads at the stylesheet's sizes) and one journey's
lanes (`drawJourneyLanes`) are never drawn past ×1.0. `LANE_GEOM`: a stage card is 236 × 96 in a 248 column (four to six
across a 1440 window): its step badge (one journey's lanes print the screen's place, not *step 1 of 1*), its name on one
line at the street card's size with the status chip beside it, its sub-line, the test chip's count and scope on one row
and the verdict (with what did not pass) on the next — the verdict never folds and gives way at its tail. A lane's head
is the persona's name at the HUD label size with its count beside it and its description on one line. A pill is the
record · its move on one line, the code that moves it small beneath with *needs n* as a chip. Under the lanes: the
record's lifecycle as the same one-line strip (only at ALL — one journey's lanes sit under its head, which prints it),
then the footer's counts and **the legend lying flat on one row** (`.ln-footrow`; on a narrow board the legend wraps
under the counts), never a stacked box. The invoice storyline fits 1440×900 at ×1.0; one four-screen journey's lanes take
~370 px under the head at 1440, room beneath.

**The street under its reading floor** (×0.6, `.st-floor`): a card keeps its picture (the room the name and the verdict
leave, ~95 px on the screen at ×0.5), its name on one line and the verdict as one chip at the chip size that ends in an
ellipsis (its tip whole) — never three lines of a word broken in the middle. The pathway cards are unchanged. At the
action stop the journey's screens are one line of numbered names (`stripHtml` in `map-stops.js`), the current one lit
with *action n of m*, each picture in its tip (`mapActScreen`).

**One dock** (`lib/map-dock.js`): the walk, the code at an action (`#jrn-insp`), a table part's pane (`#jrn-dock`), the
lifecycle table, the comparison of two syncs and a journey's description are its panels — one tab each in a pinned
header with the place switch (IN PLACE · BOTTOM · RIGHT, the journey's one setting `fs-jrn-dock`, right by default) and
✕. It takes its own column (`--map-dock-w`: 360 px, 320 under 1400) or row: the stage shrinks (`.map-stage.dock-r` /
`.dock-b`), nothing is drawn over it, and the board refits at ALL. *In place* puts the code back under the beats and a
part's pane under its row (the switch then rides at the action's top); the other panels stay on the right. Each panel
lays out its own body: the walk keeps *stop n of m* · ‹ PREV · NEXT › · ✕ pinned on top and ASK pinned at its foot,
its sentences scroll between, and a screen's description is clamped to two sentences with *more ›*. Opened at a
table, an action or a screen, the walk starts at that screen's stop and keeps the reader at their stop (the table
brings the screen's columns to its edge, the action stop opens the screen's first action).
Arrow navigation and native button activation keep the keyboard in WALK across a stop's redraw and the Map's
framing. A disabled or hidden control yields focus to the labelled panel body; More/Less transfers focus to its
visible counterpart, and the focused dot follows the current stop. A refresh preserves the Ask draft even when
the field has lost focus, and its caret while editing. Vertical arrows scroll the panel; a persistent polite
status announces the stop's number and title. A delayed frame leaves new focus elsewhere alone, while a screen
citation hands the keyboard to its destination.

**The table** (`syncTable` / `drawTableNow`) is the journey page's Sheet and its header in one: `j` / `k` walk its parts
(`tableKey` → `jrnNav`), each opening its expansion — the seam splice for a call, the spliced code otherwise — in the
table's own dock (`#jrn-dock` in the table's `#jrn-body`, `d` moves it, `jrnSetDock`); the forks the walk met
(`jrnForksBtnHtml`, code register) and the places it stopped short (`jrnCutChip`) open their drawers from its head; a
click on a column opens that action's beats. Esc closes the cut list, then the forks, then the part's code
(`tableEscape`), then goes up a stop. `t` and `b` answer for the open part (its tests, what uses it).

**The register's own view** (`registerView`, `fs-map-view.<lens>`, which replaces the journey page's
`fs-jrn-layout.<lens>`): an address that names a journey and nothing else (`#/map/<flow>`, with at most `lens` and
`scope`) opens at the business register's `screens`, the hybrid register's `table`, or the code register's first
action with the code open. A layout the reader picks with the control or `v` is remembered for their register; a link
that names a layout wins for the visit it opened. An entry no journey on the board holds (a route, a function, a page
no journey shows — *Run journey*, the front door's entry points, an operation's *journey* on APIs) is drawn as a
journey of its own, walked from that entry (`entryTarget` / `entryDistrict` in `map.js`); a walk with no screen opens
on its table, or its first action in the code register.

**The address** (`lib/route-url.js`, pure and tested): `#/map/<flow>?screen=<n>&action=<k>[&beat=<b>][&layout=<l>][&dock=<d>]`
— `screen` the 1-based segment, `action` the 1-based place among that segment's actions (the Tests page's `seg` +
`action`, 0-based, plus one — `journey-model.js actionAtSegment` / `segmentActionOf`), `beat`, the layout at the stop,
`dock` at the code stop; `part=<nodeId>` names one part of the walk — the table with it selected (its code in the dock,
`dock` beside it), else the action that holds it (`partOrder`), and the address is rewritten to `action` and `beat`.
`step=` is the storyline position only: an old `step=` reads as `screen=` and is rewritten. An old journey link
`#/journeys/<entry>?view=&step=&node=&band=&dock=` is converted by `overlayToMap` (storyboard → `screens`, timeline and
sheet → `table`, drill → `drill`, `band=ladder` on the drill → `ladder`, `node` → `part`, `dock` beside a part, `biz`
dropped, the rest kept) and the shell replaces it with one `history.replaceState` before it routes — no history entry.

**Keys** (`keymap.js`, one table, each key once): `+` / `−` a stop, `0` fit, `v` the layout at the stop, `d` the dock's place, `a` the walk,
`j` / `k` the parts at the stop (screens on the street, parts on the table), `[` `]` the screens of an open screen's
journey or the actions at an action, `←` `→` the beats, `Esc` up one stop.

**What retired, and where it went.** The overlay (`openJourney`/`renderJourney`/`closeJourney`, the skip link, the
header's fill) → the Map's stops; the storyboard → the business street (`screens`) and the screen stop (its ledger was
the property); the blueprint timeline's grid → the table (its seam splice and spliced code → a part's pane in the dock and the
CODE tab; its forks drawer → the table's head and the FORKS tab; its ladder band → the action's `ladder`); the Sheet →
the table; the drill → the action stop, its rail → the `drill` layout (asked back by the owner, 2026-10-11); the header's *see it on the Map*, the
Map's *open the journey here* → gone (the same place); the storyboard export → the street export; the `journeyDrill`
and `map` workspace flags → gone (the Map has its tab and the Portfolio's Board door always). Dropped on purpose: the
timeline's *business lane* (its tabs live on in the table's checks lane), the storyline ‹ › in a header (now on the
street head), and the overlay's *Esc twice to close* (Esc goes up one stop). e2e: `journey.pw.spec.ts` (one test per
retired view), `journey-ladder`, `journey-numbers` (the identifier walk over the business street, every screen, the
table and every action), `map-journey-links` (the redirect), `escape-focus`.

#### Nothing on the Map overflows — `lib/fold-row.js`, `lib/fold-model.js` (cleanup pass 2026-10-11)

The rule: text wraps or folds to `+n` with a tip, never clips, and nothing scrolls the page sideways. `foldRow(row, opts)`
folds a wrapping chip row's last items into one `+n` (`fold.more`, its tip lists them) by measurement, never an item
matching `opts.keep`, then checks the page (`opts.fits`) and folds one more or gives one back; `foldPlan()` is its pure,
tested half. `foldMapChips(scope)` (`lib/map-chips.js`) runs it over covers (two rows), street screen cards and lane
stage cards (what the card has left) with the **test verdict always whole** (`.tchip`, `.k-ev`); a stage card hides its
sub-line before the verdict loses room. `pathHtml(path)` keeps a path's first and last two segments (`apps/…/api/x.ts:18`),
breaks at `/`, its tip the whole path — used by the seam card, the beats' boxes, the ladder and the explore card. The
beats' legend folds to one line and refolds when the dock opens (the drill's ResizeObserver). The **lanes overview**
keeps every column within the frame and each persona’s first screen above the fixed hint, then chooses the wrap
with the largest scale. It preserves the existing readable wrap on ties. The ordinary reading floor stays when
those bounds fit; otherwise the camera zooms out just enough to include them. Empty persona rows within a
wrapped segment use at most 80 world units for their heading and
note, rather than inheriting screen rows from another segment. Compaction preserves the selected wrap and shared
column positions; stage and write positions use the compacted row grid. Later rows stay a pan away. Below the reading threshold the fixed hint says to zoom in to read the screens; entering
a stage still zooms
to its journey. The street under ×0.6 (`.st-floor`) keeps a card's name and verdict counter-scaled and drops the rest.
With all storylines open, the initial frame belongs to the first band; later storylines remain a pan away. Each
band chooses its wrap in local coordinates. The frame bounds, candidate wraps and scales are pure folds in
`lib/map-lanes-model.js`, with the fixed hint's measured height passed by the surface. Resizing chooses the wrap
again; a data or register redraw preserves a panned camera, while a lens or storyline switch refits. A zero-sized
board keeps its previous camera, and the saved fitted position is the canvas's actual, clamped state.
The code stop's class `code` also matched the stylesheet's code-block rule (`.code` — preformatted, a scroller): undone
on `.map-act.code`. e2e: `map-overflow.pw.spec.ts` at 1440 and 1280.

## Projects and packages — `surfaces/codemap-projects.js`, `lib/codemap-model.js` (2026-10-04)

The code map reads the projects and packages lanes X and D put in the graph (docs/proposals/dependencies-and-nx.md
§2.3). **State** is one bag, `S.cmap` (made by `cmap()`): `group` (`none · project · <dimension key>`, `?group=`,
`fs-cmap-group`), the filters (`projects` — `repo::name` keys, `values` — dimension → set of tag values, `dep` — a
package id), `hidePackages`, `showModules`, and the open `view`. `lib/codemap-model.js` is pure and unit-tested
(`packages/server/test/codemap-model.test.ts`): `projectOfItem` (the node's `project`; a workspace package's
`package.project`; a file group's first member's), `projectFacets` (tags split by the source's `tagDimensions`, words from
`tagValues`), `groupChoices` (offers a dimension only when some project in scope has a value in it — an untagged source
gets *none · project*), `groupOf` / `foldGroups` (project · tag value · *no tag* · *no project* · *third-party
packages*, the catch-alls last; parts by kind sum to the box's count), `dependsOnIds`, `closureColumns`, `versionFor`,
`journeyDomain` / `canBandByDomain`.

**The index** (2026-10-04, after the code map grouped by project hung a 21k-node graph for minutes: `cmapHide` folded
every node per node). `buildCodemapIndex(nodes, edges, metas)` makes one pass over the nodes and one over the edges:
`projectKeyOf` (node id → `repo::name`, through `projectOfItem`, so a workspace package stands in its project),
`projects` (`repo::name` → `{ repo, name, type, tags, facets, parts }`, the facets computed once per project),
`partOrder`, `nodesByProject`, `projectsByValue` (dimension → value → project keys), `packageIds`, `importersOf`
(package → its `imports` sources), `validatesTo`, `testFiles` (the `TEST_FILE` pattern, by path) and `byRepo`.
`codemap-projects.js` holds one (`CMAP_INDEX`), rebuilt only when `S.GRAPH` is a different object (a sync reload);
the GROUP choices (`groupChoicesFor(index, repos)`, O(projects), the same list as `groupChoices`) are cached per graph
and scope. **Filters are set algebra** (`passFor(index, { projects, values, closure, dep, nodeIds })`): the projects
that pass are the picked keys ∩, per tag dimension, the union of the projects carrying a picked value ∩ the app
view's closure; the kept nodes are the union of their `nodesByProject`, plus each package a kept node imports
(packages × their importers); `dep` intersects with `importersOf[dep] ∪ {dep}`. The app view narrows by its closure
alone — the filter chips are not shown in a view, so a kept filter does not empty it. `groupKeyOf(item, by, index)`
answers a card's group in O(1), and `foldGroups(items, by, index)` uses it. `codemap-perf.test.ts` holds the set
algebra to the old per-node predicate on the NX example + invoice app, and a ≈20k-node synthetic graph to under two
seconds (it takes ~0.1 s). `store.js indexGuards()` also builds `S.validatesByTarget` (rule badges, card heights) and
`S.EDGES_OF` (node → its edges in graph order, the inspector's relations), and `render()` keeps `S.displayById`, so no
card and no `select()` scans every edge. `displayNodes()` and `statsBreakdown()` are each one pass with O(1) per node.

**The windowed stage and the folds kept once** (2026-10-05, the thousand-project perf round, `e2e/perf/`). Both
layouts (lanes in `render()`, boxes in `renderGrouped()`) compute every card's place, then hand the stage a list of
drawables (`stageItems(items, memberToGroup, display, onPaint)`, boxes before their cards); at 1,500 drawables or more
the stage is cut into 1,024 px cells and `paintStage()` makes only the cards and boxes within one viewport of the
view, on scroll (one rAF), letting go of the rest. `drawEdges()` then draws the arrows of the cards on the stage (a
card's `S.EDGES_OF`, a folded group's members'), every height read before the one `innerHTML` write into
`g.edge-layer`. `revealCard(id)` / `revealOnStage(key, domId)` scroll to and paint a card or box that is not drawn
(fast travel, `?node=`, `?box=`). The grouped layout measures painted cards and relays out once if one is taller. Below
the threshold everything is drawn as before. Kept once per graph: `effectiveGroup` (a WeakMap per node), the status
bar's fold (`refreshStats`, keyed by scope, focus and the code map's filters), the tag chips' counts (`buildChips`),
and fast travel's index (`lib/search-model.js`: strings folded once, in idle time after boot by `warmSearch()`, a
query that only grew its last word re-ranks the last matches, the best twelve kept as it scans). The Tests page asks
`/api/tests?lean=1` (counts instead of per-node lists), the Portfolio `?flow=…&lean=1` and `/api/journey?…&steps=0`,
the Map `steps=0`; the Map's `routeLinks` closes lane crossings per district.

graph-render.js asks two questions. `cmapHide(n)` returns `files` (a `module` card, drawn only with *show files* — or in
the package view), `packages` (*hide packages*) or `filtered` (outside the cached `passSet()` of the filters / view), and
`statsBreakdown` counts each as its own reason, so the status bar's tip still adds up. `cmapGrouping()` is `project` in a
view, else the reader's choice when the graph offers it; anything but `none` hands the drawing to `renderGrouped()`:
one `.groupbox.cm-box` per group (title in words, a sub line with type and tag words, `codemap.group.parts` with a
kind breakdown), members as `.node.mini.cm-m` cards (a left stripe in the kind colour) in columns of ten, boxes packed
into the stage's columns where they end highest. The lanes gained *Files* (`module`) and *Dependencies* (`package`);
package cards are `.nk-package.pkg-ws|pkg-tp` (copper `--pkg`, solid or hatched stripe, `sym('package')`, the scope word
on the kind line, the range as the sub line outside business).

**Views.** *App and its related* (`?view=app&project=<name>[&repo=]`) draws at once from the graph the page holds —
`projectClosure(metas, repo, name)` reads `meta.projects` imports, `implicitDependencies` and NX graph `dependencies` the way core
`appClosure` does — then fetches `/api/projects/<name>` (the closure) and `/api/projects?repo=` (the dependencies
between its projects, with their `Counted`s, which label the arrows when they arrive); the boxes stand in `closureColumns` columns with
`.cm-pedge` arrows labelled `.cm-elabel` by `ProjectDependency.count` (*declared only* when 0), third-party packages a
column of their own; the inspector is the application's project. *Where is <package> included*
(`?view=package&package=<id|name>`) keeps `dependsOnIds` (files shown), the package card on the left, importers'
projects as boxes on the right with the version each declares; the inspector lists `/api/deps/where` groups, each
importer and the code in it that uses the package a button to its card. Both open from the toolbar's **Views** menu (two
clicks), from a project's inspector (*Show app and its related*) and a package's (*Where is it included*); the
`#cmapctl` chip names the view and closes it.

**Controls and inspector.** `#cmapctl` in the toolbar (hidden off the code map): GROUP `<select>`, *hide packages*,
*show files*, **Projects** (`#cm-projbtn`, `Projects · n` when n projects are picked; shown when the sources in scope
have two projects or more), Views, a *filtered ✕* chip. The Projects menu (`#cm-projmenu`, `S.cmap.projMenu`) holds
kind chips (`.cm-type`: Applications · Libraries · End-to-end tests · Other projects, `S.cmap.barTypes`, none on = every
kind) that narrow the options of the multi-select `cm-pick-proj-bar` — the same `cmap().projects` filter as the scope
menu's `cm-pick-proj`, through the same `filtered()` path (chips, `?project=`, localStorage) — and *Focus on an
application* (`cm-pick-app-bar`, single, applications first), which opens *App and its related*. A pick redraws the
toolbar and the menu stays open with its pickers' words; a click outside or Esc (window, capture phase, after a
picker's own Esc clears its words) closes it; opening the Views menu closes it and the reverse. e2e:
`e2e/tests/codemap-toolbar.pw.spec.ts`. `cmapScopeHtml()` adds *On the code map* to the scope menu — projects, one list
per dimension, *Depends on* — acting on the code map only. Inspector: `projectSecHtml(n)` (project button, type, tag
words; raw tags outside business), `packageActionsHtml` + `packageSecHtml(n)` (kind, `DepsRow.importers` /
`journeys` Counteds, versions by project, the library it resolves to, the external it also is, journeys reached),
`inspectProject(repo,name)` (box title / project button: tags, *Show app and its related*, parts by kind, depends on /
used by with import-statement Counteds), `inspectValue(g)` (a tag box: its projects). The Map's *Band by: source ·
domain* (`map.js` `bandToolHtml`, `fs-map-band`) passes `journeyDomain` to `layoutDistricts({ bandKey })`; shown only
when `canBandByDomain`. e2e: `e2e/tests/codemap-projects.pw.spec.ts` (its second half serves invoice-app + the NX
example itself, `fixture/workspace.mjs` `makeProjectsWorkspace`).

#### The project picker — `lib/multi-pick.js`, `lib/multi-pick-model.js` (2026-10-04)

One picker wherever a project, a tag value or a package is picked. A host writes `pickerHtml(id, spec)` into whatever
it draws (`spec`: `options` `[{ id, word, group, sub?, countHtml?, match? }]`, `groups` `[{ key, word }]` in their
fixed order, `selected`, `multi`, `chips` for a single pick shown as a droppable chip, `label`, `placeholder`,
`countKey` — a catalog key with `{n} of {m}` — `onChange(ids, id, on)`, `onClose()`); every event is handled by
delegation on the document in the capture phase (the menus stop clicks bubbling; the keymap listens on the document),
so a host that rebuilds itself with innerHTML keeps the picker's query, active option and chip fold (kept by id), and
the field gets its focus back. `multi-pick-model.js` is pure and unit-tested: `fold` (lower case, accents dropped),
`matchScore` (every term inside a word the option lists — its name, its words, its tags; a prefix of the whole query
outranks a word start outranks a substring), `shownOptions` (groups in order, better matches first inside each).
The list is a listbox (`aria-multiselectable` in multi mode) driven from the field with `aria-activedescendant`: ↑/↓
move (the first lands on the first match), Enter toggles or picks, Space toggles once the arrows moved (before that it
types a space), ⌘A selects every option shown, Esc clears the words, then closes (the scope menu's capture-phase Esc
handler yields while a picker has words — `pickerHasQuery`). Chips fold into `+n` past six (`FOLD_AT`). The match
count is plain words (`codemap.pick.count*`) with its define as the tip; an option's number carries a number tip
but no tab stop of its own (the field holds the keyboard). Classes are `mpk-*` — `mp-*` is the Map's property.

Uses: the scope menu's **Projects** (`cm-pick-proj`, multi; Applications → Libraries → End-to-end tests → Other
projects; the type and tag words as the sub line, the project's parts of the code — `ProjectRow.nodes` folded on the
page — as the number), **Tags** (`cm-pick-tags`, multi, grouped by dimension, ids `dim=value`) and **Depends on**
(`cm-pick-dep`, single with a chip); the Views menu's *App and its related* (`cm-pick-app`, single, its field focused
when the menu opens) and *Where is a package included* (`cm-pick-pkg`, single; From this workspace → Third-party).
The project and tag filters are kept in `fs-cmap-filters` beside `fs-cmap-group` and written to the link outside a
view — `project=a,b` (a name, or `repo::name` when two sources have a project of that name) and
`tag=domain:billing,type:ui`; a link that names them wins, one that does not keeps the kept ones and is rewritten with
them, a kept key the graph no longer has is dropped, and a link to a card (`node=`) or a box (`box=`) that the kept
filters hide drops them. Selected projects and tag values are also chips in `#cmapctl` beside *filtered* (three,
then `+n filters`, which opens the scope menu). **Fast travel** lists projects (`projectTravelItems()`, kind word
*project*, an application above a library above a test project at equal score) and lands on
`#/codemap?group=project&box=<name>`: the map grouped by project, the box marked `.cm-arrived` and scrolled into view,
its inspector open. e2e: `e2e/tests/codemap-picker.pw.spec.ts`.

## Tooltips — `lib/tooltip.js` (2026-09-25)

**The rule** (AGENTS.md invariants): every number and every detail carries a tip built from the catalog's
`define` and its scope. A number's tip says three things before anything else — *what it counts* (the define of
the catalog key that prints it), *the scope it counts over*, and *where it came from* (`/api/journey · sync 64`;
the business lens reads `sync 64` and never the endpoint) — then, optionally, a breakdown that adds up to it and
a link to the Grammar Book entry (`#/grammar?key=<key>` scrolls to and marks the row).

**Triggers.** Hover opens after `TIP_HOVER_MS` (one exported constant, default 2000 — the e2e spec reads it from
the module); once a hover tip is open the next trigger opens after `TIP_WARM_MS`. A click opens at once and pins
(Esc, the ✕, or an outside click closes it). Keyboard: every trigger is a tab stop (`tipAttrs` writes
`tabindex="0"`; a MutationObserver adds it to any trigger missing one); `?` opens the focused trigger's tip, and
Enter / Space do too where the trigger is not itself a button or link. `keymap.js` asks `tipKeydown(e)` **first**,
so Esc closes a tip before the palette, a menu or the journey. Tab from a trigger walks into its rich tip's links;
Tab off the last stop leaves through the trigger. One tip at a time; it closes on a scroll of what holds its
trigger, a resize, or its trigger leaving the page — unless a redraw put an equivalent trigger back (same `id`,
same `data-tip-key`, or the same tip attributes), in which case it moves onto it and rebuilds in the current
register. A button whose own menu is open (`aria-expanded="true"`) does not open a hover tip.

**Layer.** One `#fs-tip` element portalled to `<body>` (`position: fixed`, z-index 1000): never clipped by an
`overflow:hidden` panel, never inside a `focus-trap.js` BEHIND layer, above the ⌘K palette, the journey overlay,
the inspector and the lightboxes. Simple tips are `role="tooltip"` and set `aria-describedby` on the trigger;
rich tips are `role="dialog"`, named by their first heading, with a ✕. Placement (`placeTip`, pure) prefers
below, flips above, clamps to the viewport, points its arrow at the trigger's centre, and gives a tall tip a
scrolling body. Fade-in is off under `prefers-reduced-motion`. Tokens only, so both themes hold.

**The marker.** A dotted underline in `--dim` and a help cursor; it warms to the lens accent while the pointer
rests (`.tip-pending`) and while the tip is open (`.tip-on`). A button keeps its own cursor and puts the marker
on its number only (`.morebtn .cnt`, the sync chip's `.ct`).

**Defines are plain text — no markdown, no subset** (2026-09-27). Every tip escapes the catalog's words and
its `define` (`esc()`); nothing renders `*emphasis*`, backticks or links out of a define, so any of them would
reach the reader literally (the story swarm read `journey.untranslated` and `*actions*` in business popovers).
`defineProblems()` in `packages/core/test/counts.test.ts` fails the build on a backticked span, `*…*` / `**…**`,
an unfilled `{placeholder}`, or any dotted identifier — a catalog key, a file name, `it.each` — in a define.
Name another number by its words (*the checks*), never by its key. A singular entry (`journey.countScreensOne`) is
built with `one(word, pluralKey)` and carries its plural's define word for word, copied in at construction.

**The not-in-plain-language list** (2026-09-27). The number of conditions nobody put in plain language — the
header's `g-words` count, a screen's sentence, an action's cell and the drill's rail — passes `list: { t, g }` to
the `jrnCounted` tip: the step ranges its technical conditions (`summary.business.untranslated.items`) and its
unlabelled gate conditions (the guard-class `business.decisions`) cover (`true` = the whole journey;
`jrnActionUntrList(sg, mo)` for an action). `jrnUntrListTip` draws them under *The conditions, and where each one
sits*: one row each in hybrid and code (where · kind · the condition), and in business folded by place and kind
with a count, the condition left out and the place said in words somebody wrote or *nobody wrote words for this*.
It is drawn only when its rows add up to the number.

### Numbers and words on the surfaces — `lib/counted.js`, `bizName()`, `unCode()` (2026-09-25)

The Portfolio, APIs, Tests, Changes, the code map and its inspector, the stories, the impact drawer and the chrome
print their numbers through `lib/counted.js`: `countedHtml(c, api)` prints a core `Counted` (docs/COUNTS.md §1) in
the lens's words — `bizUnit` in the business lens, and nothing where it has none — with its tip (what it counts ·
the scope · the endpoint and sync, plus the field in the code lens · the breakdown as `[words, n]` rows that add up
to it). `plainTip(n, of, scope, api, rows, grammarKey, vars)` does the same for a number that is not typed yet;
`defAttrs(key)` is the rich tip for a detail (evidence chips, absence words, kind badges, freshness), and replaces
every `title` those surfaces had. Their scopes and units are the catalog's `surf.*` block.

The business lens names things with `bizName(n)` (store.js): the words a person wrote, or `humanize()` — a route
reads its spec's summary (`plainClause`), a gate the label after its identifier, and never the identifier.
`unCode(text)` says a fold's sentence with its code in words (files, paths, `camelCase`, `SNAKE_CASE`, methods and
paths, hashes, bracketed document ids). `e2e/tests/surfaces.pw.spec.ts` counts identifier-shaped tokens on every
business surface and expects none.

⌘K matches identifiers (gates included) in every register and shows `bizName` in the business one. Each row carries
its node's full id (`data-id`; a click and Enter take the row on screen, `S.palResults`, never a second lookup by
name), and results that share a name get a second line (`ownerLines`: the owning class, else the shortest end of the
path no other same-named result shares — `auth/session/route.ts`). A gate travels as itself (2026-09-27): the URL
names the gate, `cardOf(id)` (`lib/graph-render.js`) is the card it sits on — opened, scrolled to and marked `.sel` —
and the inspector and `b` answer for the gate, whose inspector lists what it *protects*; it used to arrive on the
guarded card and answer for that. The code map is arrived at with `arriveAt(id)` — selected, group opened, in view, **no focus
filter** — and a focus left behind is dropped by `applyRoute` on any other surface. The nav keeps one order in
every register. The scope menu's Esc is caught on the window in the capture phase (`scopeMenuKey`), ahead of the
keymap. The theme previews on choose (`previewTheme`) and is written only by *Save settings*; `system` (and a
settings file with no theme) follows `prefers-color-scheme`.

### Freshness — `lib/freshness.js` (2026-10-05)

*Stale* is a comparison, printed only with its sentence. The core decides the fact (`freshness.ts`
`freshnessFact()`: current · stale · no source digest · none, the run's commit and date, the code's commit and sync,
the catalog keys); this module only prints it. `freshSentence(fact)` fills the sentence in the lens's register (the
business lens prints `fact.biz`), `freshLineHtml(fact, cls)` is the inline line (`.fresh .fresh-<state>`, '' for
*none*), `freshAttrs(fact)` makes any element a trigger for the registered `fresh` tip — the word, the sentence, a
*against what* table (the run · the code · read by sync, code lenses only), *what changes it* (the stamp recipe is
dropped in business) and the runs read split by state. Printers: the journey's count line on the Map's table head (`.jrn-fresh` after the evidence
chip; skipped where the evidence is shared), `jrnEvidenceTip` (the chip tip on the journey, Map, Portfolio row and
the Tests matrix all pass `fresh: facts.freshness`), the Tests source cards (`freshDgHtml` + the sentence + the
recipe; `cardGaps()` keeps a results report's freshness finding on the card its runs belong to) and the *Last runs*
KPI, the Map cover's *stale* mark (its tip is the journey's fact) and the *at risk* bar (`fresh.risk.against`, once,
when every stale journey compares with one commit). No surface derives a freshness word itself.

### Change impact — `impact.js` (distance control, tests per distance, 2026-09-27)

The drawer (`openImpact`, `b`) and the journey's IMPACT tab draw one body, `impactBodyHtml(entry, redraw)`. In the
hybrid and code registers it carries a **HOW FAR** control (`impHopCtlHtml`: buttons 1–5, the current one
`aria-pressed`) that sets `S.impactHops`, writes `?impact=<id>&hops=N` into the hash (`impactHash`, so `y` and
Share copy a link that opens on the same distance) and redraws whichever surface drew the body last, once the new
answer lands (`impactSetHops`; the redraw is remembered from the last `impactBodyHtml` call). The business register
has no control: it counts no distances. Under each hop the line *tests reaching hops 1–N, each test once* is
`impTestsReaching(report, N)` — the union of the covering tests from hop 1 to N, the browser's copy of core
`impactTestsReaching`, held to it by `packages/server/test/impact-view.test.ts`; it can stay level or grow and never
goes down (it used to print only the tests new at each distance). The CLI and the MCP print the same union from core.
The body opens with its scope label, *on what uses this part* (`impScopeHtml`, `impact.scope`, every register) — the
same manner as a tests foot's *in this action* / *for this part alone*, so the three test numbers one step can show
(verified-by, the foot, impact) each name what they count over. `e2e/tests/impact.pw.spec.ts` drives the control,
the link and the label.

### API

| export | what |
|---|---|
| `tipAttrs({ key \| text \| number \| id, args?, tipKey?, noFocus? })` | attribute string for HTML-string surfaces |
| `setTip(el, sameOptions)` | the same onto an existing element (chrome drawn by hand) |
| `registerTip(name, (el, args) => html \| Node)` | a rich tip resolved when it opens — reads live state |
| `showTip(el, content, { rich, pinned, label })` / `hideTip()` / `tipOpen()` | imperative, for dynamic cases (also on `window`) |
| `numberTip({ count, of, vars?, scope, source, breakdown?, grammarKey? })` | the standard number tip |
| `tableTip({ columns?, rows, caption? })` | columns `'key'` or `{ label, code, num }`; rows arrays or `{ cells, code }`; no columns → first cell is the row heading |
| `defTip(key)` · `linksTip([{ label, href, code?, note? }])` | a catalog word; links (`#/…`, `vscode://`, http(s) only) |
| `tipSource(api)` | `{ api, sync }` for `source` |
| `placeTip(rect, size, viewport)` · `TIP_HOVER_MS` · `tipKeydown(e)` · `initTips()` | internals the shell, keymap and tests use |

Any label, heading or cell that is a catalog key is translated **when the tip opens**, so a tip built before a
register flip speaks the register on screen. Anything marked `code` (a column, a row, a link) is dropped in the
business lens, and `body.lens-business .fs-tip .tip-code{display:none}` backs that up.

### Adoption recipe — to give a number a tip

1. Find the catalog key that prints the number (`journey.countGates`). If it has no `define`, write one — it is
   the tip's *what it counts*. If there is no scope word for what it counts over, add one (`tip.*` or the
   surface's own namespace), both registers.
2. Wrap the number: `'<span' + tipAttrs({ number: { count: n, of: 'journey.countGates', scope: 'journey.scopeAll',
   source: tipSource('/api/journey') } }) + '>' + esc(text) + '</span>'`. Args are JSON in the attribute, so pass
   keys and numbers, not HTML.
3. If the tip needs live state (a list of the things counted), register a builder in the surface module and use
   `tipAttrs({ id: 'myTip' })` — `jrnScreensTip` in `surfaces/journeys.js` is the exemplar.
4. Remove the element's `title` — a native tooltip opens over the tip.
5. `pnpm lint:strings`, and open it once in each lens.

**The chrome after the 2026-10-05 swarm (lane H).**
- **Settings** is a cog *and the word* in the top bar (`renderChrome`); the cog drops its word before it folds
  (`fitTopbar`'s `compact` rung), and whenever the ⋯ menu is shown it lists Settings — the folded gear itself, or a
  `.more-settings` row of its own (not counted in `⋯ N`). The old rayed `sym-gear` read as a theme toggle.
- **READ-ONLY is a server fact.** `farsight serve --read-only` (and every `--as-of` serve) refuses the write routes
  (`guard.ts` `isWriteRoute` / `refuseWrite`: `PUT /api/settings`, `POST /api/sync`, `POST /api/work/*`; the two diff
  routes persist nothing and stay open) and says so on `/api/version` as `session: { readOnly, why: 'flag' | 'as-of' }`.
  The viewer reads it (`readOnlyWhy`): the READ-ONLY chip is drawn only then, and `applyReadOnly` greys every
  `[data-write]` control on Settings (buttons `aria-disabled` with the `sys.readonly.control` tip, their handlers
  returning early; fields `disabled`) plus the scope menu's *save group*, under a `#set-ro` banner. Disabled, never
  hidden. A writable server draws no chip.
- **`?` has one job: the keymap.** A focused tip trigger opens on Enter / Space (or click, or hover); the Map's
  legend is `g`.
- **Esc** goes up one stop on the Map (cuts, forks and an open part's code close first); the journey page's *Esc
  again closes this journey* retired with the page.
- **The landing view is the register's** — `registerView` and `fs-map-view.<lens>` (*The five stops*): business on
  the street, hybrid on the table, code on the first action's beats with the code open; a link that names a layout
  wins for the register it opened in.
- **The Map toolbar folds by measurement** (`fitChrome` in `surfaces/map.js`, classes on `.map-chrome`): `f-story`
  → `f-band` (the two pickers to their current value and a menu) → `f-asof` → `f-lvl` (short level names) → `f-wrap`,
  measured as one row with the crumb at its own width, rerun on resize, a chrome redraw, a crumb or as-of change. The
  breakpoints it replaced let the toolbar run off the right edge at 1440 while 1280 fitted.
- **The table** (the Sheet) keeps its Verified-by foot inside the column (the evidence chip wraps) and draws a gate's name over
  the column's whole width with its count and doors under it, so identifiers break only between words.
- **Settings → Experiments**: one flag per line, its sentence under it (`.settings-field`) — one flag left, design shots.

**The sync chip's RESTART (2026-09-27)** comes from `/api/version`'s `install` (`restartNeeded` in `shell.js`): the
server decides it build to build — core `installState()` reads the identity of the build on disk (the workspace
dist's mtime + `build-stamp.json`, or the `build-stamp.json` pack.mjs writes beside the bundle) and compares it with
the running build by `sameBuild()` (`install.basis: 'build'`), the rule `farsight status` uses. A rebuild of the same
clean commit is not a restart; only an install with no stamp falls back to the old file-date rule
(`basis: 'mtime'`). The chip's tip names both: *running build* and *installed build*.

**Exemplars:** the sync chip (`syncChipTip` in `shell.js` — a table with code rows), the status bar's
`N shown of M · K hidden` (`updateStats` + `statsBreakdown` in `lib/graph-render.js` — a breakdown whose parts add
up to the total), the top bar's `⋯ N` (`fitTopbar` — the folded controls by name), and the journey header's
`N screens` (`jrnScreensTip` — the screens in order, built or not). Tests: `packages/server/test/tooltip.test.ts`
(placement, builders in both lenses and registers), `e2e/tests/tooltips.pw.spec.ts`.

### One test verdict per cell — core `testVerdict()` (2026-10-05)

The word a test cell prints, the status of the run behind it and its cases by their own runs are computed once in
core (`coverage.ts` `testVerdict()`, carried as `verdict` on every coverage fold — journey, screen, action, step) and
printed, never derived, by: `jrnEvChipHtml` and the `jrnEvidence` tip (the *verdict* row is `verdict.status`),
`jrnRunLineHtml(facts)` (*their own last runs* `N test cases`, the run split in the number's tip — no status chip), the
journey header, `lib/map-chips.js` `mapEvidenceChip`, the Map property's Tests tab, and the Tests page
(`evidenceCellHtml` + `runsLineHtml`; the weakest-run chip is gone). The viewer's own weakest-run fold
(`JRN_RUN_WEAK`) is gone; a table's foot reads `coverageViaRuns`.

Every tests foot with a scope carries *open the list* (`jrnCasesDoorHtml`, `jrnCasesHref`): a screen opens
`#/tests?flow=<id>&seg=n`, a Sheet cell `…&seg=n&action=k`, a step `#/tests?node=<id>`. `surfaces/tests.js` reads that
query itself (`scopedFromHash`), draws the cell first (`scopedHtml`: the cell's word, its runs, every case with its own
`word` and run, links back to the journey and to every journey) and narrows the matrix to the journey's row.

## Journey numbers and business words (2026-09-25)

**Numbers.** A journey prints a number one of two ways, both in `surfaces/journeys.js`: `jrnCountedHtml(c, { rel,
unit, num })` for a typed count from the core (`summary.counted`, `segments[i].counted`, `coverage.*.counted` —
docs/COUNTS.md), whose tip (`jrnCountedTip`) gives what it counts, the scope, the source (the core function in the
code lens), the breakdown as a table whose `td.n` add up to it, and — under *Beside it* — the related counts named in
`rel`; and `jrnNumHtml(n, key, scope)` for a number only the viewer counts (the markers in one cell, a fold's size).
The header (`jrnHeaderHtml`) is five groups — screens, actions, gates & rules, conditions not in plain language,
tests with the evidence chip and the run behind it (`jrnObsText`) — and the walk in the code lens. The tests foot
reads the core's fold (`jrnFoldFacts`: `evidenceWord`, `counted`, `observation`), never a viewer rule.

**Business words.** `plainWords(text)` (`strings.js`) is the business lens's reading of any sentence somebody
wrote: document ids and references out, a trailing clause or a sentence carrying a path or backticked code out,
identifiers left in prose humanized; `''` when nothing is left, so the caller prints an absence word or the name.
The journey reaches it through `jrnWords`, `jrnMoLabel`, `jrnDeclLabel`, `jrnCallWords`, `jrnGateLabel`. The
business lens also drops design ids (`jrnDesignIdHtml`), routes, HTTP verbs, contract chips and code links, folds
parts the code tags `plumbing` (`jrnHelperTest`), and names the drill's places as *the request* / *the service*.
`e2e/tests/journey-numbers.pw.spec.ts` holds the business views to zero identifier-shaped tokens.
**What the app wrote, never a hole** (outsider round 2026-10-13, F6): `plainWords()` first puts a screen's name where its
design id is used as a place (`screenIdsAsNames()`: *on CON-03 with business info* → *on Create your vendor account with
…*; an id the graph does not hold → *a page*; an id in brackets or a range of ids is a cross-reference and goes), and
reads a refusal message's hole (`filledMessage()`: *Vendor account is …, not ACTIVE* → *is (a value), not active*). The
gate card says an HTTP refusal in words (`refusalWords()`: *Otherwise: the request is refused*, the code only in hybrid
and code), and the readiness register names a rule nobody wrote words for by its form (`schemaWords()`:
`invoiceStatusSchema` → *the invoice status form's rules*, `fn: invoices.status = APPROVED` → *invoices status must be
approved*) — its steps' unreached gates read the register's own words. Words in `strings-plain.ts`; held by
`server/test/business-words.test.ts`.

**One word per position (2026-10-05).** *Step* is a journey's place in a storyline and nothing else (business:
*journey n of m*); a **stop** is one time the journey does something — a Sheet column, the drill's rail (which walks the
Sheet's order, `jrnDrillActions` = `jrnSheetModel(sum).cols`), the storyboard's *stops 1–n*, the drawer's
*stop n of t* (`jrnStopOf` / `jrnStopText`); a **beat** is one hop inside a stop (drill); a **visit** is the walk's
count (`983 visits`), never a position. `core/test/position-words.test.ts` holds the catalog to it. Prose somebody
wrote goes through `proseHtml()` (business: `plainWords()`; hybrid/code: a backticked span drawn as `<code class="tick">`)
or `unTick()` for a chip; `plainWords()` keeps ADR numbers (a citation key, every register) and drops one-letter plan
ids (*decision D6*). Business also strips a commit's conventional type (`commitWords()`), says four common gate
labels in words (`jrnGateInWords` → `journey.biz.gateShape.*`: same-origin, rate limit, id shape, return path), and
leaves out a driver-derived database engine name (`storeShownName()` in `lib/map-model.js`).

**Absence words — one per fact (2026-09-27).** An empty (action, layer) cell's word is decided once, in core
`journeyAbsence()` (`core/journey-counted.ts`), and shipped on the summary: `segments[i].absent.moments[mo.index][key]`
(key = a `summary.systems` row key, or `user` for *what the user sees*), `.kinds[mo.index][records|messages|external|afterwards]`
(the storyboard's ledger rows), `.screen[key]` (a system the whole screen leaves empty — the ladder's skipped and
folded columns), and `summary.absentKinds` (a kind the journey has none of — the drill's always-present rows). The rule
(`absenceWord`): *none indexed* only when the journey has no system of that kind; *not reached* when a cut inside the
action sits on a system earlier in request order; otherwise *not involved*. A planned row is not a reason — its
planned calls are drawn as planned where they are. Every view asks `jrnAbsentWord(sg, mo, key)` /
`jrnAbsentKindWord(sg, mo, kind)` (fallback for an older server: the rows view's old cut rule) and draws it with
`jrnAbsentHtml(word)`, which prints the business sibling (`journey.biz.absent.*`) in the business register exactly as
the ladder does; never a word of a view's own. Absent cells carry `data-absent`/`data-sys`/`data-mo` so
`e2e/tests/journey-numbers.pw.spec.ts` can hold the Timeline and the Sheet to the same word per cell. The tests foot
names its scope the same way: `jrnFootScopeHtml` prints the `Counted`'s scope above the counts (*in this action*,
*for this part alone*, *on this screen*), and a step no test reaches inside an action tests do reach prints the
action's number beside its absence (`jrnStepActionFacts` → `journey.tests.widerScope`).

**Keyboard.** The journey's first stop is `#jrn-skip` (*Skip to the top bar*); the forks drawer and the cut list are
`inert` and hidden while parked off the edge (`jrnDrawerInert`); Esc closes the toolbar's scope menu before the
journey (`keymap.js`); closing a journey sets the walk as the code map's focus only when it lands on the code map.

Journey cut details keep full ownership in core. The summary response omits raw cut arrays; the cut chip carries
complete scoped counts, and opening its drawer fetches a bounded preview (at most 32 frontiers) with the complete
screen/action/reason totals beside it. The drawer is built on open, using indexed marker and moment lookups.

## WORK — `surfaces/work.js`, `work-chips.js` (2026-09-30)

The trackers this workspace reads (Jira, Azure DevOps, the recorded fixture) and their items, over `/api/work*`
(contract: `docs/proposals/work-items-sync.md` §2, §7, §9, §10; the route shapes the server lane serves). NAV tab
`nav.work` (*Bounty Board* / *Work*), glyph `sym('work')`, strings `work.hud.*` in `core/src/strings-work-hud.ts`
(spread into the catalog) beside Lane A's `work.*` state, freshness, mode and label words, which it reuses.

**Routes.** `#/work[?source=&state=&assignee=&q=&flow=&view=list|board|sources]` and `#/work/<itemId>`
(`work::<source>::<key>`, encoded). `parseRoute` carries `source · state · assignee · q · flow`. Each filter writes
the link and the list asks `/api/work` again with the same query, so every count follows the filter; the search box
rewrites the link in place (`history.replaceState`, no remount, focus kept) and asks after 220 ms. `refresh('sync')`
asks again; lens and register redraw from the answer in hand; the source scope (code repositories) moves nothing.

**The list page.** A strip (title, standfirst, the items and trackers `Counted`s, LIST · BOARD · SOURCES, *sync
now* → `POST /api/work/sync`), one card per source (`cardTitle`: the tracker named once — the provider word, then the workspace's name for
it unless that name already starts with the word — the mode chip, then host · source id (not in business), *as
<user>*, the freshness sentence — `synced 3 minutes ago` · `source unreachable since 09:14 — showing the cache` ·
`credential expired — showing the cache` · `never synced` — with the tracker's error outside the business lens, the
items count with its by-state breakdown, what the tracker lets Farsight do in words from its declared
`capabilities`, and its own *sync now*), the filters, then the table (item · state · assignee · type · labels ·
linked · commits · updated) or the board (four columns by state category). **State** is always a dot in the
category's colour, the category word (tip) and the tracker's own state name beside it (`stateHtml`); a state the
type does not define (`fields.stateUndefinedByType`, Azure DevOps) adds *not a state of its type* with a tip. The
SOURCES view lists the outbox's waiting writes (queued → *waiting for your confirmation*, conflict) with their
controls. A failed load prints `sys.workFailed`, the status and the server's words, and *ask again*.

**The item pane.** Left: the head (key outside business, title, *edit title*; state + *move to*; assignee +
*assign*; type, labels, iteration, part of, area, reported by; freshness, mode, *open in <tracker>*, the id in the
code lens), the answers to writes, description (a small safe markdown, `mdLite`: escaped first, then paragraphs,
lists, fenced code, `code`, bold, http(s) links — no library; the business lens reads `plainWords(body.text)`),
comments (an agent's comment carries *written by an agent through Farsight*, the MCP tool outside business), the
comment box, history, and the raw record in the code lens. Right: **What this work changed** — the touched count,
the touched parts as chips that fast-travel (`workTravel` → `pick()`), *see what uses these* (the impact panel takes
one seed, so it opens on the part picked), each commit with author, when, how it names the item (*named in the
subject · on its branch · in a merge · by its link*), sha and branch outside business, its files and, on
*show the change*, `GET /api/work/item/<id>/diff?sha=` as a unified patch (added/removed/hunk lines in the HUD
palette, SF Mono) with each file's touched parts as chips; the business lens draws no patch. Then **findings**
(both provenances, *the tracker says · the code says*) and **linked parts** (how found, *certain · detected · a
name match*, the provenance outside business).

**Edits.** Drawn only in edit mode and only for actions whose `allowed[action].policy` is true; a read-only source
says *read-only* once and draws no control; actions the policy does not grant are named in one line. Each posts one
intent to `POST /api/work/intent` (`{item, action, payload, requestedBy: {kind:'human', id}, baseRevision}`;
comment `{body}` · assign `{assignee}` · transition `{to: <state name>}` · edit `{title}` / `{description}`) and
draws the answer: **applied** (the item replaced by the tracker's copy), **pending** (*waiting for your
confirmation*, confirm / drop → `/intent/<id>/confirm|drop`), **conflict** (the tracker's version beside what you
asked; re-base / drop), **denied** (three lines: *your policy says … · Jira says … · the credential can …*),
**failed**. *Preview* (a dry run, `dryRun: true`) is drawn only where the source declares `capabilities.dryRun`
**and** the item answer says `previewable: true` — never a button that would write for real. Any answer that
carries the gate's own dry run (`preview: {ok, reason}`) prints it beside the verdicts (`work.preview.ok` ·
`work.preview.refused`); a state its type does not define reads `work.state.undefinedByType`.

**Chips elsewhere** (`work-chips.js`). Only when the settings name an enabled `type: 'work'` source — otherwise no
request is made. Portfolio rows and the journey's head on the Map (`.map-work`, the street and the table) read `/api/work/flow/<id>` (cached per sync):
*3 work items · 1 in progress · 2 done*, the total a `Counted` whose breakdown is the parts, the parts a link to
`#/work?flow=`; nothing at zero. The inspector's *Tracked work* section (`nodeWorkSecHtml`, filled after
`/api/work/links?node=` answers) reads *tracked by INV-6 Tax rounds … (done, Invoice tracker)* — the title alone in
business. ⌘K: `travelTarget` sends a `work` node (or a `work::` id) to its pane.

**e2e.** `e2e/tests/work-surface|work-item|work-chips.pw.spec.ts` over `e2e/tests/work-stub.ts`, a stand-in for
the routes built from `e2e/fixture/work/*.json` (regenerate with `node e2e/fixture/work/make.mjs` from the recorded
invoice-app tracker); `routeWorkSettings()` adds the two work sources to `/api/settings`.

## Journeys organised — `lib/journeys-model.js`, `lib/journeys-tree.js` (2026-10-04)

The journeys a design manifest declares, organised **persona → group → journeys** in the order the manifests and
the config declare (proposal `docs/proposals/journey-organisation-and-config-files.md` §4). One shape, the
`JourneyTree` — `personas[] { id, name, description?, declared, groups[] { id, name, description?, declared,
journeys: JourneyRow[], counts { journeys, built } }, counts }`, tree `counts { journeys, personas, groups }`,
`derived`, `notes[]`; every count a `Counted` — and every surface reads it through **`loadJourneyTree(designs?)`**
(`lib/journeys-tree.js`): `GET /api/journeys?scope=` first; when that answers anything but a tree (404 — no route; 400
— an older server reads the path as `/api/journey` and asks for an entry) the same tree is folded on the page by
**`treeFrom(designs, metas, { nodeOf, ordinal })`** (`lib/journeys-model.js`, pure, `packages/server/test/
journeys-model.test.ts`) from `/api/design`, the graph's `meta.journeys` when present, each flow's node (`requires`,
`leadsTo`, `group`, `order`, a persona list the older row leaves out) and its position in the graph (the manifest's
order — an older `/api/design` sorts flows by name). The fold is core `journeyTree()` (`packages/core/src/journeys.ts`)
rule for rule — same ids (`_none` / `_other` for the trailing persona and group, carrying `key` — the catalog key the
surface prints the bucket's words from), same row fields (`personaIds`, `personaNames`, `groupId`, `designId`,
`statusKey`, `placedBy`, `pinned`), same `Counted`s (with `bizUnit`) — and `journeys-model.test.ts` holds it to
`journeyTree()` on the ingested invoice-app fixture, with today's `/api/design` rows and with an older server's. One
promise per scope and sync, shared by the front door, the Portfolio and the Map, so the three
cannot disagree; the graph is folded once per graph object (flow ordinals), never per node. `filterTree(tree,
persona, group)` (keeps the tree's counts), `placesOf(tree, nodeId)`, `journeysInOrder(tree)` are its views.
Words: `jrnPersonaName` / `jrnGroupName` print a bucket from its `key` in the register on screen, else the declared
name; `jrnOrgCountsHtml` prints `n journeys · n of m journeys built` with tips.

- **Front door** (`surfaces/journeys.js` `jrnOrganisedHtml`): *Journeys by who uses them* (`journeys.persona.title`)
  with the tree's three counts, then per persona a `hud-label` heading (a link to `#/journeys?persona=<id>`, an
  *named only by its journeys* chip when undeclared, its description and counts), its groups in order — each a
  collapsible `.jrn-group` with a CSS chevron (`jrnToggleGroup`, folds remembered in `fs-jrn-groups` by
  `persona/group` id); a persona with one group draws no group heading — then the journey cards (`jrnFlowCardHtml`,
  plus *also for …* on a journey for several people). `?persona=` and `?group=` filter (`parseRoute` `persona`; the
  `group` key is shared with the code map's grouping), with *show everyone*. The design answer and the tree are read
  before either is painted (`jrnFrontDoorData`, one promise per scope and sync), so nothing moves under the pointer.
- **Journey header**: `#jrn-orgline` beside the title — `For <persona> · <group>` and *also for …* (`jrnFillOrg`),
  for a flow only.
- **Portfolio** (`surfaces/portfolio.js`): one `.pf-persona` section per persona with its counts, an `h3.pf-group`
  per group when there are several, one table per group in tree order with the tree's pin; the per-flow facts fill
  in tree order (each journey once).
- **Map**: *Band by: persona* and the *Storyline* picker — below.

**Storylines** (round 2026-10-05 §2): `JourneyTree.storylines[] { id, name, description?, repo, from, journeys:
StorylineStep[] (a JourneyRow + stepIndex, 0-based, in order), counts { journeys, built } (scope
count.scope.storyline), notes }`, tree `counts.storylines`, and every `JourneyRow.storylines: string[]` (the ids it
is a step of). `treeFrom()` folds the same from `meta.journeys[repo].storylines` (`storylinesFold`, O(journeys +
steps)); `storylineOf(tree, flowId) → [{ storyline, step, of, prev, next }]` (1-based, `prev` / `next` the neighbouring
rows or null) is what the explore card, the property head and the street head print *in storyline: <name> · step
n of m* from; `findStoryline(tree, id)` matches by id, then by id or name case-insensitively.
- **Front door** (`jrnStorylinesHtml`, `#jrn-storylines` above `#jrn-organised`): *Storylines* (hud *Questlines*)
  with the tree's count, one `.jrn-story` card per storyline — name, its two counts, description, the steps as
  numbered `.jrn-story-step` chips (`ok` built · `warn` partly · `stub` not built; each a link to the journey, its tip
  *step n of m · name · status*), *open on the Map* (`#/map?storyline=<id>`) and *open the
  first journey*.
- **Journey header** (`jrnFillStoryline`, `#jrn-storyline` after `#jrn-orgline`): ‹ *Storyline* · name · *step n of
  m* (business: *journey n of m*) › — the arrows open the journey before / after it in its first storyline (the
  others are in the name's tip).

**Storylines, second pass** (swarm-fixes 2026-10-05 §6). A **branch** is a declared fact, never guessed: a
storyline's `journeys[]` entry may be `{ id, branchOf, when, rejoins? }` (manifest or config block; core
`storylineEntry()` reads both). `JourneysMeta.storylines[].journeys` stays the steps (ids) and `.branches[]` sits
beside them; `JourneyTree.storylines[].branches: StorylineBranch[]` (a JourneyRow + `branchOf`, `branchOfName`,
`when`, `rejoins?`, `rejoinsName?`); `storylineOf()` / core `storylinePlacements()` answer a branch with `branch` set
(`step` = its parent's number, `prev` = the parent, `next` = the step it rejoins). A branch whose parent is not a
step, with no `when`, or naming a step is a note and is not drawn. The front door lists each branch indented under
the chain (`.jrn-story-branches > .jrn-story-branch`: the parent's number, *branch of …*, *when …*, the journey's
chip, *back to …* or *does not come back*); the header reads *branch of <journey> · when …* (clamped, the whole
sentence in its tip) with ‹ to the parent and › to the step it rejoins. **Thumbnails**: every storyline card (front
door `.jrn-story-thumb`, Map `.map-thumb`) shows its first journey's first screen (`firstScreenOf(designs, flowId)`
in `lib/journeys-model.js`, `screenThumbHtml()` in `lib/journeys-tree.js` over `/api/design/image`) or the
placeholder (design glyph, screen name, absence word) — never an empty box. **Unknown ids**: `?storyline=<id>` that
nothing declares draws an empty board with *No storyline called “id” is declared here* and a door per storyline plus
*All journeys* (`unknownStorylineHtml`); `#/journeys?storyline=` marks and scrolls to the card, or says the same
above the cards; MCP `journeys` and `farsight journeys --storyline` answer with core `unknownStorylineText()`.
**Fast travel**: `lib/search-model.js storylineTravelItems(meta.journeys, repos, mapOn)` + `scoreStoryline()` fold the
declared storylines once per graph · scope · Map flag; a hit is a `presult-story` row (kind *storyline*) that lands on
`#/map?storyline=<id>` (`#/journeys?storyline=<id>` with the Map off); `KIND_BONUS.storyline` (4) leads a tie.

e2e: `e2e/tests/journeys-organised.pw.spec.ts` (structure and the order rule against the manifest on disk; the
fixture's personas *Billing* and *Operations*, its two groups and the shared, config-placed *Draft and send* on the
front door, the header, the Portfolio and the Map; and the front door drawn identically with `/api/journeys` answering 404).

## The front door's state of play, read-only, addresses — `lib/state-of-play.js`, `lib/read-only.js` (2026-10-10)

- **State of play** (`lib/state-of-play.js`, over `GET /api/state` → core `stateOfPlay()`): the front door opens with two
  cards in `.sop-row` — *Read this if* (the three steps and their doors; it replaced *New here?*) and *State of play*
  (`#sop-card`: provenance — sources · as of sync · when · code at commit · drawn by — then three `.sop-col`s, *built and
  walkable* · *validated by a run* · *still open*). Every number is `countedHtml()` with its tip; every line ends with a
  `.sop-re` *re-check ›* door (the command in its tip, copied on press — `sopCopy`), and a column's first line prints
  its command under it; the business register keeps the numbers and drops the commands. The history line is the one
  history sentence. Under the cards `#sop-gloss`, *Words this app leans on*: four chips from the config glossary
  (`meta.config[repo].glossary`) and *the glossary ›* (all of them in a pinned tip), or the absence word *none indexed*
  when no config gives one. `renderPicker()` starts both reads and paints the card first, then the journeys
  (`jrnMountDesigns`), so nothing under the pointer moves when the card fills. `farsight state` and MCP
  `graph_overview` print the same object as text (`stateOfPlayLines`); docs/COUNTS.md § State of play lists each count.
- **Read-only means every write** (`lib/read-only.js`): `readOnlyWhy()` reads `/api/version` `session`; every control
  that writes carries `data-write` (Settings, the scope menu's save, Work's *Sync now* and per-source sync, the item
  pane's edit · move · assign · description · comment · preview · re-base/drop/confirm and their pickers and fields).
  `applyReadOnly(root)` greys them (`ro-off` + `aria-disabled` on buttons, `disabled` on fields, the
  `sys.readonly.control` tip that says why and who to ask); once the session is read-only, `installReadOnly()` greys every
  `[data-write]` drawn later (a MutationObserver) and spends a press on one before its handler runs, pinning its tip
  instead. Handlers (`workSync`, `workEdit`, `postIntent`, `workSettle`, `saveSettings`…) also return early. Work prints
  `sys.readonly.page` under its strip and `sys.readonly.workPane` in the item pane; Settings keeps its
  theme selector available as a browser-local preview, labelled with `sys.readonly.themeHint`, without writing settings.
  Boot waits up to 1.5 s for `/api/version` before the first surface mounts, so a surface
  draws its write controls knowing the session. An export (Save) is not a write. The READ-ONLY chip folds last before
  the tabs.
- **Addresses** (`shell.js`): Settings is `#/settings` — a surface that mounts the `#settings` node into the surface
  frame under the top bar (`mountSettings` / `unmountSettings`; `openSettings()` remembers where it came from and
  `closeSettings()`, *Back* and Esc go there); the gear reads `.on` while it is open. An address no surface owns mounts
  `nowhere`: one line, *There is nothing at this address* `#/x` · *go to the front door ›*, and the address stays.

## Settings — `surfaces/settings.js`

Settings keeps the top bar and mounts into the surface frame. Its rail remembers the last section in this browser:
`#/settings/workspace`, `#/settings/sources`, `#/settings/collections`, `#/settings/configuration`, and
`#/settings/agents`. Bare `#/settings` rewrites to the remembered section address, or Workspace. Business words are Workspace,
Systems, Collections, What the code means, and Agents. `g s` opens Settings; Back and Escape return to the previous
surface. The content column is at most 880 px; the rail and cards use the shared theme variables.

- `settings.js` owns the draft, routing inside Settings, debounced `POST /api/settings/check`, server sentences
  beside their fields, the sticky Save/Discard bar, and the saved outcome with its Sync to apply door in the same sticky place. `S.SETTINGS` is the loaded
  settings; every section edits the one separate draft in place. Before PUT, a fresh GET is merged with the draft:
  untouched fields take the server value, edited fields win, and sources are matched by id. Concurrent OpenAPI
  registration, ignore lists, overlays and lessons survive unrelated saves. The config report's optional saved
  callback reconciles its immediate Register/Dismiss writes into the same draft.
- `settings-workspace.js`: theme preview, default register, landing surface and experiments.
- `settings-sources.js`: typed source cards, Storybook settings, work credentials as references only and permission
  grants. A prefix-only transport guard discards literal secrets before any request; the server remains the settings
  validator. Sync now refreshes every enabled source, as its tip says. The server has no per-code-source sync route.
- `settings-collections.js`: ordered collections with searchable member pickers from `lib/multi-pick.js`.
- `settings-config.js`: one pair of repository/workspace tabs per local or git source. The repository tab retains
  the config report, pattern report and OpenAPI Register/Dismiss doors and their element ids. The workspace tab
  edits the shared draft through `settings-forms.js`: Gates, Endpoints, Patterns, Declared nodes, OpenAPI, Words,
  and Externals and stores. Each JSON toggle shows only its form's slice. Export uses the dry-read
  `POST /api/config/export` to show the repository root merged with the current draft and registered documents;
  the server and CLI share the parser's merge helper. JSON and Export are hidden in the business lens. The browser
  never writes a source file. The CLI `config export <source>` prints the root merged with workspace declarations,
  preserving repository entries on collisions; only `--into-source` writes the local repository's root file.
- `settings-forms.js`: every form uses `rowEditor`; a row is one JSON map entry or array item. The DOM-free
  `rowsOf`/`blockOf` folds preserve optional fields and unrelated blocks. Endpoints shares route declarations with
  Declared nodes without dropping non-route siblings. The label preview fills a sample action/resource pair.
  Fields absent from the server's `configFields`/`overlayFields` are disabled; missing capability lists are unknown.
  Pattern Test posts the exact draft rule to `POST /api/patterns/test`, which shares the saved-rule GET's admission
  and parser bounds and returns the same shape, unresolved matches first. The disposable pattern inventory contains
  only that draft rule, even when a repository rule has the same id. Tests and explicit Save untested choices are
  attached to a canonical rule/source fingerprint in browser memory, never persisted in settings. Only rules changed
  from the loaded version require acknowledgement; changing source connection fields does not untest saved rules. The shell checks
  that gate on every Save, including after changing sections. Server validation sentences still come only from
  `POST /api/settings/check` and are displayed beside the named field. Declared rows show the last sync's audit.
  The OpenAPI form reuses the existing candidate doors and edits registered document names/phases in the draft.
- `settings-agents.js`: tool tier, answer budget, lessons and a summary of agent grants from the source permissions.
- `lib/settings-model.js`: DOM-free section/type definitions, equality, merge, sync-impact and row operations;
  tests import the shipped module. It owns form row/value folds, pattern acknowledgements and registration merging.
- `lib/row-editor.js`: the single table/grid primitive for collections, grants and lessons. Add, edit, remove and
  move edit the same rows; labelled multiline fields and a returned redraw handle support the overlay forms. Arrow keys move among grid cells, Enter/F2 enters a cell and Escape returns to it.
  `strings-settings.ts` supplies both registers and definitions; write controls carry `data-write`, and every draw
  applies the shared read-only guard. Read-only keeps theme as a per-window preview, labelled with the read-only hint; every server write remains disabled.

## MAP — `surfaces/map.js`, `lib/map-canvas.js`, `lib/map-model.js` (2026-10-03)

Every journey on one zoomable board, the way Miro or Figma draw one (brief: `docs/proposals/map-view.md`; the agreed
look: `prototypes/map-view/property-street-neighbourhood.html`; ADR 10). Since the journey page retired into it
(lanes round 2026-10-10) the Map is no experiment: its tab and the Portfolio's Board door are always drawn (a
`flags.map` setting is read as before and changes nothing). Strings `nav.map`, `map.*`, `key.map*` in
`core/src/strings-map.ts` (lane A's block, then lane B's), spread into the catalog.

**Routes.** `#/map` (neighbourhood) · `#/map/<flowNodeId>` (street) · `#/map/<flowNodeId>?node=<pageNodeId>`
(property) · `?plumb=1` (the street with its calls and data). The flow id is encoded in the path. The board writes
where it is into the link with `history.replaceState` (no navigation, no history entries): after a gesture the
journey the street is on, nothing at the neighbourhood, `?node=` while a screen is open.

**The link is the picture** (§K, 2026-10-03). Outside a property the link also carries `z=<scale>` (4 decimals),
`x=<wx>&y=<wy>` — the world point at the middle of the stage, rounded; on a street measured from the journey's own
district corner, so the link survives the board re-laying for another window's shape — and `card=<kind>:<nodeId>`
(`call:` · `record:` · `message:` · `external:`) while an explore card is open. Written by `writeHash` at gesture
end (the canvas's `onGestureEnd`, 160 ms after the last wheel event), 250 ms after the last arrow key, and when a
card opens or closes; never a history entry. `parseRoute` reads `z x y card`; `applyRouteTarget` puts the board there
(`applyView`, no refit when the walk lands) and reopens the card on the first node of that street that is that node
(`restoreCard`: plumbing on, the folds that hold it opened). `?node=` drops the view (the property is the picture).
The **Copy link** tool and `y` (`mapCopyLink`) bring the address up to date, add `lens=`, and copy it
(clipboard, then `execCommand('copy')`, then a selected field beside the tools). An **as-of stamp** beside the crumb
(`drawAsOf`, `map.asOf`): `as of sync N · <source commit> · <day>` — the commit is `.map-code`, so not in business —
from `/api/version`'s graph sync (else the graph meta) and the graph's `generatedAt`. A hash change from outside
(a link, the back button, the nav tab) goes through the surface's `update(route)` — `applyRoute` calls it instead of
re-mounting when the surface on screen is the one routed to — so the board keeps its place.

**Levels and stops** (map pass 2, lane Z). One continuous scale; below **0.5** (`LEVEL_NB`) the board draws
covers (the neighbourhood), from 0.5 the street. Along it the board has four **stops** (`mapStops(anchor)` in
`surfaces/map.js`, computed every time they are asked, never hardcoded):

| stop | scale | frame when reached |
|---|---|---|
| `board` | every journey fitted, never above 0.45 (`boardScale`) | `fitAll` |
| `journey` | the journey under the zoom (or the one the street is on) fitted to its width, and its height with plumbing; clamped to **[0.52, 0.95]** (`journeyScale`) | `enterJourney` — the head at the top of the board, nothing above it, centred across when it fits, else from its first screen |
| `calls` | the smallest scale at which a data node's name reads at **11 px** (`callsScale` = 11 ÷ the computed font size of `.map-pd .nm`, else a call's, else a screen's name); dropped when not 4 % above the journey stop (a short journey reads fitted) | by `+`: the world point at the centre stays across, the head at the top (`frameCalls`); by a gesture: none |
| `enter` | a screen **64 %** of the board's height (`enterScale`, so the engine's 60 % rule arms) | the screen nearest the zoom's point centred (`frameEnter`), ringed `.near`, and the hint says *Zoom in again to enter …* in the accent |

A wheel, pinch or Safari gesture zooms continuously between stops, but the first stop it crosses holds it for the rest
of that gesture (160 ms after its last wheel event, or the pointers lifting; reversing releases it), and the stop's
frame runs when the gesture ends. `+` / `−` and the ± tools (`mapZoom` → `zoomStep(±1)`) jump stop to stop; past
the last stop `+` zooms by 1.25. So from a journey `−` goes calls → journey → board and never leaves the journey
before its fitted stop. **Zoom-to-enter is earned:** a screen opens (`onSnap`) only when a zoom-in gesture ends
with the same screen armed as when it began — the hint was on screen first — or on `+` while one is armed; it arms
only from the calls stop on, on the journey the street is on. **Fit / `0`** (`mapFit`) fits the journey in view
(the one the street is on, or the open screen's) with plumbing when on; only from the board does it fit every
journey; the crumb keeps the journey until the reader leaves it (the board, or another journey). Esc from the
street is the board. Programmatic moves animate 450 ms (`.anim`, off under `prefers-reduced-motion`); gestures never
do. Leaving a screen lands on the street at scale **1.0** centred on it; a ⌘/Ctrl scroll out past a small budget,
or a two-finger pinch out, over the open screen leaves it (the rest of that scroll is swallowed for 400 ms).

**Below the screen: the action and the code, and one LAYOUT control** (lanes round 2026-10-10, proposal 1 steps 1–2;
`surfaces/map-stops.js`). The level control reads **ALL · JOURNEY · SCREEN · ACTION · LINES** (`map.level.act`,
`map.level.code`, both registers; `stopNow()` says which is on). The first three are the board, the street and the
property; the last two are drawn by the journey's own drill code on the Map's stage, never by a second surface:
- **the action stop** (`openAction(flow, ci, { order, beat, code, dock })`, `ci` a Sheet column — the journey's stop):
  entered from a call card's *walk its beats* door, a property call row's door (`ctx.onOpenAction`), `+` on an open
  screen (`stopZoom`) or the ACTION button. `.map-act-host` (under the chrome) holds a slim **strip** of the journey's
  screens (the one it is on lit, *action n of m*; a click opens that screen), the drill's caption and **lanes** for one
  action (`jrnDrillStageHtml()` + `jrnDrillMount()` from `journey-drill.js`, the beats from `lib/journey-model.js
  drillBeats`) and a keys line. The full journey answer (with its walk — the board reads `steps=0`) is fetched once per
  journey per sync and becomes `S.JOURNEY` with `S.JRN_HOST` = the host: `journeys.js jrnHostEl()` makes selection,
  folds and rings look there while the overlay is closed, and the closed overlay's `#jrn-tl` is emptied so the drill's
  ids are unique. `←` / `→` walk the beats (`walkBeat`), `[` / `]` the journey's actions, `−` back to the screen,
  `+` the code. First draw measured into `.map-act-host[data-draw-ms]`;
- **the code stop** is the dock opening, not a zoom: the drill's inspector (`#jrn-insp`, DOCS · CODE · FORKS · TESTS ·
  CHANGE IMPACT, REQUEST / RESPONSE on a seam) shown in place · bottom · right (`setActDock`, `d`; the journey's
  `fs-jrn-dock`, so both surfaces remember one place); it opens on the CODE tab (DOCS in the business lens) on the
  beat that is a part (a screen kept open from an earlier action has no code here);
- **LAYOUT** (`MAP_LAYOUTS`, `registerMapLayout({ id, word, when, onPick })` — the registration point a lane adds a
  layout through; `when` is `nb` · `st` · `act`; `layoutAt(when)`, `v` cycles): `chain` at the board, `screens · table`
  at the journey — **table** draws the Sheet (`jrnSheetIndex` + `jrnSheetHtml`) in `.map-table-host` in place of the
  street, under the street head, a column (its head or a part in a cell) opening that action's beats (`syncTable()`
  after every canvas change) — and `beats · ladder` at the action (the ladder of that action's lines only). The board's
  storyline and band pickers step aside below the board (`.map-chrome.below`);
- **the crumb** is a strip under the toolbar (`.map-crumbs`, `crumbHtml()`): *storyline › journey · step n of m ›
  screen · screen n of m › action n of m · name*, the bold part being where the reader is (positions, not counts —
  docs/COUNTS.md);
- **the street head** carries what the journey page's header did besides its counts (`streetFactsHtml`, and `forLineHtml` in its chip row — *For <persona> · <group>*): the storyline
  position with ‹ › to the journeys before and after, the lifecycle strip through `jrnLifecycleHtml` (lane W's strip) and *Save* (`registerExport('street')` — the
  stop in view: the action with its dock, the table, or the journey's district);
- **the address**: `#/map/<flow>?screen=<n>&action=<k>[&beat=<b>][&layout=<l>][&dock=<d>]` (`lib/route-url.js
  mapStopHash` / `mapStopOf`, pure and tested; `dock` only at the code stop, `layout` only when not the stop's
  default). `applyRouteTarget` opens the stop a link names; `writeHash` writes it (`actionParams()`).

**The opening frame and the edge cues.** `#/map/<flow>` opens at the journey stop (refitted once its walk lands,
unless the link names `z/x/y`). When screens run past an edge, `.map-edgecue.l` / `.r` (on the stage, in the gap
under the screens' row so it never sits on a name) prints *◂ n more* / *n more ▸* (`map.edge.more`, the number a
`plainTip` over `map.edge.scope`): n is the screens of the journey whose middle is past that edge
(`edgeCounts`). A click slides the board about one board's width toward that side, never past the journey's end, and
the link follows.

**The chrome.** `.map-chrome` is an opaque band (`--panel`, a bottom rule); the board starts under it
(`top: var(--map-chrome-h)`, measured by a ResizeObserver), so nothing on the board draws under the toolbar and
the frames need no chrome offset. Tips inside `.map-surface` (`data-tip-mode="hover"`, `lib/tooltip.js`) open on
hover after `TIP_QUICK_MS` (450 ms), stand `TIP_HOVER_GAP` (14 px) clear of their trigger, and a click does what the
trigger sits on (a chip on a screen opens the screen); `?` on a focused trigger still opens its tip. Elsewhere in the
viewer tips are unchanged.

**The engine — `lib/map-canvas.js`.** `attachCanvas(stage, world, opts)` (alias `createCanvas`) knows no map data.
It moves `world` under `translate(tx,ty) scale(s)` inside `stage`, sets `--map-inv` (`min(1/s, 4)`), and asks its
owner for: `stops(anchor)` → `[{ id, s, frame?(anchor, via) }]`, `min` / `max` (numbers or functions), `level(s)`
(default `levelOf`), `snapTargets()` + `armFrom()` + `snapCover` (0.6); it tells `onChange`, `onLevel`,
`onStop(stop, via)`, `onArm(el|null)`, `onSnap(el)`, `onGestureEnd`; `holdWheel()` swallows wheels while the owner
finishes a gesture of its own. Its handle: `state`, `level`, `armed`, `stops`, `stopAt`, `inGesture`, `set`, `shift`,
`rearm`, `zoomAt`, `zoomTo`, `zoomBy` (no stops), `zoomStep(±1)` (stops), `centerOn`, `fit`, `viewCenter`, `toWorld`,
`worldCenter`, `destroy`. **Input normalisation:** `normaliseWheel` turns `deltaMode` 1 into 16 px a line and 2 into
the stage's height, and reads shift + a vertical wheel as sideways; a ⌘/Ctrl wheel event zooms by
`wheelFactor(dy)` = exp(−dy × 0.012), clamped to one 1.25× notch — so a mouse notch (100 px, or 3 lines) is one
1.25× step and a trackpad keeps the rate per pixel it had (18.6 px of travel is one notch); a plain wheel pans.
`settle(stops, from, to, skip)` and `nextStop(stops, s, dir)` are the pure detent rules
(`packages/server/test/map-canvas.test.ts`). **Adopting it on the code map:** give the graph's pan/zoom layer a
stage and a world element, pass `stops` for its own altitudes (say, every file fitted, one module fitted, the
names readable — computed from its own stylesheet the way `callsScale` is), `level` for its classes, and
`snapTargets` / `onSnap` only if a zoom should open something; replace its wheel and pinch handlers with the
engine's, and its `+ − 0` with `zoomStep` and its own fit.

**The neighbourhood.** One `.map-district` per flow. The layout rule is `layoutDistricts(items, { aspect })` in
`lib/map-model.js` (pure; tested on 1, 3, 8, 21 and 40 synthetic journeys for no overlap and the board's shape):
- **bands by source** (`repo`), stacked top to bottom in the order the design answer names the sources; each band is
  a **panel** (`.map-band`, clarity pass 2026-10-04): a faint wash with a 1-px border at any zoom (`--map-s`), as wide
  as the board's widest row so the bands line up (`band.w`, `pad` either side of its districts, `pad` below), headed
  in its `labelH` strip by `bandHeadHtml()` — the band's word, *n journeys* (`map.band.journeys`, a number with its
  tip, `b.n` slots) and, banded by persona, the persona's `description` from the tree — drawn under the links layer;
- inside a band, `neighbourhoodModel` orders the journeys that contain another (every screen of a smaller one is
  theirs) first, then by name, and they are packed left to right in **rows** that wrap at one maximum row width;
- the board is laid out **twice** (`MAP.lay = { nb, st }`; clarity pass 2026-10-04): **a cover is a card, a street is
  a street — the two no longer share a width.** The board (`nb`) is drawn in *board px* × `BOARD_K` (5) world units:
  a card is `CARD_BASE + CARD_SCREEN × screens` wide with its screens clamped to 2–4 (`boardWidth()`, so a 14-screen
  journey is at most twice a 1-screen one, where their streets differ 6×) and `CARD_H` tall; its gaps, header strip
  and panel inset are board px too (`BAND_GEOM.nb`). The streets (`st`) keep their own width and height. `geom`,
  `bands`, `size` and `echoes` are the layout of `MAP.alt`; `ensureAlt(alt, keepId)` swaps them where the level
  changes, shifting the canvas so the kept journey's corner stays where it was on the stage — a gesture keeps the
  journey under the pointer (`altKeep()`, `MAP.ptr`) and opens it; a programmatic move (`enterJourney`, `fitAll`,
  `centreScreen`, `applyView`, `fitAffected`) swaps first under `holdingAlt()` and computes its target in the new
  layout, so the animation starts from the card. Stops and frames are measured on the street rect (`stRect()`), the
  board stop on the board's size;
- every district takes its band's tallest height, so rows line up;
- the row width is the one, among the widths a row could break at, that brings the board's aspect nearest the
  stage's (width ÷ height under the chrome), so a fit uses the screen. Re-run on resize, on plumbing, and as each walk
  lands (the re-layout shifts the board so the journey in view stays put).
- **Band by: source · domain · persona** (`MAP.band`, `fs-map-band`; `bandToolHtml` draws the picker when the graph
  has domains or the tree has personas). `neighbourhoodModel(designs, work, tree)` puts on each district its
  `personaIds`, `groupId`, `order` and `places` (`[{ persona, group, order, rank }]`, `placesFromTree`), and hands on
  `personaOrder` and the persona names. `layoutDistricts(items, { bandKey: 'persona', personaOrder, echoW })` bands
  by the tree's persona order and orders a band by `rank` (group, then journey order); a journey for two people is
  laid out in each band — its first place keeps its id, every other is an **echo** slot `<id>\u0001<persona>` listed
  in `L.echoes`. The surface draws the street once and, in the other bands, a dashed `.map-echo` card (`drawEchoes`,
  `map.band.echo` *walk it under <persona>*, click / Enter enters the journey), narrowed to `DMIN`. Districts — and
  every count the board prints — stay one per journey.
  With `groupRows: true` (the surface passes it, `GROUP_W` per altitude) a persona band reads as its groups: each
  group's run starts on a row of its own after a gutter of `subW`, and `L.subs` (`{ band, key, x, y, w, h, n }`)
  places each run's word — `.map-band-grp` (`groupWordHtml`: the tree's group name, *Other journeys* for the trailing
  bucket, counter-scaled like the band header). A band of one group keeps no gutter.
- **Storyline** (`MAP.storyline`, `?storyline=<id>` in the hash beside the other view params; `storylineToolHtml`
  draws the picker when the tree declares a storyline — a segmented *All journeys · <name> · …* that folds to its
  current value under 1800 px, and with it *Band by* folds there too). `applyStoryline(id)` sets `MAP.nb` to
  `storylineModel(MAP.nbAll, story)` (`lib/map-model.js`: only the storyline's districts, in its order, each with
  `step` / `steps`, and `then` — `{ from, to, kind: 'then', fromSides: ['e','s'], toSides: ['w','n'] }`), lays them
  out as **one band** named by the storyline (`.map-band.story`, its description in the header), puts the step number
  on each card and street head (`.map-step`, tip *step n of m*), and `drawLinks` adds the `then` lines — routed by
  `routeLinks` out east or south and in west or north, so the chain reads on — which `linkVisibility` shows at every
  altitude, the one line the board draws unhovered. *Band by* is hidden while a storyline is drawn; *All* restores
  the bands. The Affected mode paints whatever is drawn. Every other journey is not drawn (h / l walk the storyline).
  **Branches**: `storylineModel()` appends each branch district (`d.branch = { of, when, rejoins, step }`, no `step`
  of its own) and two link kinds — `branch` (parent → branch, sides s → n, its label *when …* drawn even at the board)
  and `rejoin` (dashed, branch → the step it rejoins, sides w/e); `layout()` lays the steps out, then
  `placeBranches(L, branches, { gap })` puts each branch on a row of its own under its parent's row (at the parent's
  x), pushing later rows down and growing the band. A branch card is dashed, carries the fork glyph in place of a
  number and a *branch of … · when …* line. **Cards and evidence**: on a storyline's board each card is taller
  (`STORY_THUMB_H`) for its picture and carries the journey's evidence word (`summary.coverage.journey.evidenceWord`,
  core's one decision; the quiet *stale* mark is not repeated beside it); the band header adds one `Counted`,
  `storylineEvidence(ids, words)` — *n of m journeys with a run's evidence*, its breakdown with a run's evidence ·
  declared or reached only · with no test · not read yet, refilled as each journey is read (`fillStoryEvidence`).

**Swimlanes** (round 2026-10-10 §2; `lib/map-lanes-model.js`, `surfaces/map-lanes.js`, `drawLanes()` and its
neighbours in `surfaces/map.js`). With a storyline drawn the toolbar carries *Layout: chain · lanes*
(`layoutToolHtml`, `?layout=lanes`, the `w` key; `MAP.layout`). Lanes: `laneLayout(storyline, designs, tree,
summaries, { lanes?, handoffs?, byId })` folds the tree's storyline and the journeys read so far into **lanes** —
one per persona that owns a journey (the tree's order; a branch on its first persona other than its step's lane) or
uses a screen of one — a stage sits in its **screen's** persona's lane when its own row (`screens[].persona`), a
persona's `routes` or the sign-in guard its code meets places it (`seg.screen.persona` once read, else the tree row's
`screenPersonas[]`; the stage carries `persona` · `personaFrom`, the card `data-lane` · `data-persona-from` and the
reason in its name's tip; lane persona 2026-10-13) — and one per store a stage's write markers name — **stages** (the steps' screens in order, a screen met again drawn
once; a branch's screens on its lane from the column after its step), **pills** (per store, a row per record it
writes: a record with a lifecycle gets one pill per status the storyline's code moves it into, in the lifecycle's
order, `created` for the first declared status; any other record one *written* pill; two rows drawn, the rest
folded into the lane head's *+n records written*), **arrows** (one *moves* per pill from the first stage that makes
it; *then* inside a lane; *branch*; *seen* only from a declared hand-off whose screen reads the record), and
`counts` / `notes`. `laneGeometry(model, { aspect, extraH })` places it in board px, wrapping the columns into the
number of segments that fits largest on the stage (each segment repeats the lanes). The layer `.map-lanes` sits in
the world scaled by `LANE_K` (2); while it shows, the world has `lanes-on` and nothing else of the chain is drawn.
The canvas sees one altitude (`level` returns `nb`) with two stops (`laneStops`: the lanes fitted, a stage large
enough to enter, framed by `frameStage`); a click, Enter or a zoom into a stage card (`enterStage`) sets
`MAP.lanesAway` and centres that journey's street at that screen; Fit on the lanes, Esc from the street and a zoom
back out to the board (`lanesReturn`) bring the lanes back. Under the lanes: the main record's strip
(`lifecycleStripHtml`, the same call as the journey header), the footer (journeys · screens · built · branches ·
*lanes from …* · notes) and a legend; Save draws the layer whole (`mapPicture`).

Each district has a **cover** (`.map-dcover`) drawn **by altitude** (clarity pass 2026-10-04). At the **board**
(below `LEVEL_NB`) a cover is a card: the name (two lines, its tip the whole name and sentence), **one status chip**
— *built*, *partly built · n of m* or *designed, not built*, the summary's own `counted.built` with its number tip —
its marks: **stale** (muted) and **not built** (amber), one or both (round 2026-10-05 §3.3, below; they replaced
the single *at risk* mark — the same facts the risk headline sums) and **→ n**, how many journeys it
leads to (`fillLeadMarks`, from the lines `drawLinks` routes; its tip names them). Everything else — the sentence,
screens, tests with their evidence word, ERP, owner, actions, gates, stores, declared-not-called, the work chip — is
in the journey's **head** (`.map-dhead`, `aggHtml`), drawn from the journey-fitted stop up; nothing is dropped from the
data, only from what is drawn below the stop. The street under a card is hidden at the board. A cover's inside is
scaled by `--map-cs` (`coverScale(s)` = min(`BOARD_K`, min(`BOARD_K` × fit, 1.25) ÷ s)): at the fit its board px are
as large as the board fits them (a chip ≈ 10 px, a name ≈ 13 px on a laptop, never more than 1.25× when few
journeys fit large), and zoomed in past the fit they keep that size on screen while the card grows — counter-scaled.
Band headers and echo cards use the same scale at the board and `--map-inv` on the street. `foldCoverChips` still
folds a row that would overflow into `+n`. The district under the pointer or the focus rises above its neighbours.

**Links** come from each journey's own `summary.links` as it lands, never inferred by the viewer. **At the board**
(clarity pass 2026-10-04) no line is drawn but those of the journey under the pointer or holding the focus
(`MAP.hot`) — both ends lit (`.link-end`), every other district dimmed (`.links-lit`, as the Affected mode dims) — and
no label at all; the cover's *→ n* says the lines exist, and the board's routes use 40-unit lanes without labels.
**From the journey-fitted stop up**: *leads to* (and its mirror *requires*, drawn once; two journeys that lead to each
other are one line with an arrowhead at each end and the one label *lead to each other*) always, dimmed; *part of*
(dashed) only for the district under the pointer or the focus, or when both its ends are in view (`linkVisibility()`,
run on every move). **Routes** (lane L, 2026-10-03) are `routeLinks(rects, links)` in `lib/map-model.js`, pure and unit-tested on 3
to 40 journeys: a shortest path over the grid of lanes 70 world units outside every district's edges, charging a bend
600 and a lane another line already uses a little, from the middle of one side to the middle of a side — so a line is
square, runs in the gutters and never crosses a district; lines sharing a lane are spread 14 apart. A line whose
straight runs are all too short for its word (two journeys side by side) goes over the top by the row gutter instead.
**Labels** are placed once per line, on its longest straight run where the box clears every district and every label
before it, at the largest counter-scale it fits at (4, 3, 2, 1.5, 1 — `label.scale`); a label is drawn only while
`--map-inv` is at most its scale, so a short run's word appears as you zoom in and never lands on a cover. Strokes are
`vector-effect: non-scaling-stroke` (1.6 px at any zoom); arrowheads and labels are counter-scaled by `--map-inv` with
a CSS transform. The words are measured once per word on the links layer (`labelWidth`).

The journeys are read one at a time, the one the route names first, under a generation counter; answers are cached per
entry per sync (`JOURNEY_CACHE`, the `FLOW_CACHE` pattern), so a register flip never refetches.

**The street.** Screens in step order (`.map-scr`: `designThumbHtml(node, 'map')` with the lightbox click switched
off — a click opens the screen — or a placeholder with the absence word; the ordinal; the name; the route as
`.map-code`; *designed, not built* on a planned screen, whose stripe is warm; the screen's Counteds), joined by
*then*. **Plumbing** (`p`, the *Plumbing* / *Calls and data* tool, `?plumb=1`, remembered per reader in
`localStorage` `fs-map-plumb`): each screen owns the pathway straight below it — a trunk, its calls stacked in
order (`.map-pl`, a top bar in the service's colour `svc-<index % 6>` from `summary.systems` api rows, the
evidence word when not spec-backed, *again* when the journey made the call on an earlier screen, the call's words,
method and path as `.map-code`), and beside each call its records, messages and third parties (`.map-pd`, *reads*
cool, *writes* warm, *reads · writes* both, arrowheads by direction; *reached* — the walk recorded no direction —
a plain dim dotted line with no arrowhead, never a write by default). Planned and declared calls are dashed and
carry nothing beside them. A limited screen walk adds the persistent `.map-walk-cut` banner above its existing
reached-action count. Its tip and the active drill caption reuse core’s `journeyCutWarning` clause from
`summary.walkCuts`; the separate `declared` Counted counts resolved declared operations not reached on that screen.
Those available operations remain listed as *declared, not reached* (*offered here, not reached* in business) in
the screen’s calls and the drill’s expandable list. `callEvidenceKey()` in `map-model.js` supplies the same fact
to the street, explore card, property rows and legend. Each drill row includes its own recorded reason, including
actions beyond the warning’s bounded preview. The list has its own scroll boundary. The card prints only a
nonzero count: *n declared actions not reached*, or *n actions it offers were not read* through the
grammar-checked `map.biz.*` business catalog.
The card’s accessible name includes this qualifier; the badge has no nested keyboard stop. If a cap omitted
the screen’s entire card and lost a declared action, its core warning remains in the journey head. Switched-off and unbuilt actions retain
their own words and never enter this count. Re-visits and depth cuts hiding nothing available add no warning;
a cut with no declaration lost stays off cards and business views. In hybrid/code it appears once as a neutral
note in that screen’s code inspector, separate from the action caption. The viewer does not classify cuts or alter action/stop counts. Nothing crosses; the legend lane names the services, the two colours, *reached* only when
a node on the street uses it, and the **stores** the journey touches (`storesOf(model)`), each with its swatch.

**Data stores** (`docs/proposals/data-stores.md`, 2026-10-03). A data node whose node or marker carries a `store`
names it on its kind line in words — `Invoice DB · record` for a record, `Example ERP · ERP` for a third party used
as a store (kind words `map.store.kind.*`: sql *database* · document *document store* · files *file store* · erp
*ERP* · other *store*) — and its left bar takes the store kind's colour (`.st-<kind>` sets `--stc`: sql and document
the record's violet `--tbl`, erp amber, files a cyan-grey, other dim). A store-like third party is drawn in the
record anatomy (`.map-pd.rec`, `data-store`, `data-store-kind`) with its *reads* / *writes* from the marker's `op`, or
*reached*; a third party that is not a store keeps the warm `.ext` bar. A store's name is a product name or a
settings word, so every register prints it. The cover and head carry *n data stores* — the summary's own `counted.stores`, not drawn at 0.

**The folds** keep a long pathway short (the journey view's `▸ n inside` is the precedent for the words; the map keeps
its own state, `MAP.open`, for as long as the board is mounted). Beside a call the first **3** data nodes are drawn —
writes and *reads · writes* before reads, so the warm lines are never the folded ones — and the rest fold into one
`▸ n more` row; under a screen the first **4** calls, the rest in one `▸ n more calls` row. A fold only appears when it
saves a row (a call with 4 data nodes and a screen with 5 calls draw whole). Clicking a fold opens it in place (`▾
fewer` / `▾ fewer calls` folds it back); the district redraws, and its height follows the pathway **as drawn** — the
folded height by default, so the neighbourhood packing stays tight, growing downward when a fold opens (the band
re-lays, the journey in view stays put). The fold's number is that call's or screen's own markers beyond those drawn,
with a `plainTip` (`map.fold.scopeCall` · `map.fold.scopeScreen`); no count of the journey moves. Lane L widened the column (`COL` 480 → 600, `SH` 214 → 236): a call node is
**250** wide and as tall as its words need — its name and its method and path wrap whole (`callTextH`, a safe estimate
of characters per line), never an ellipsis; a screen's name wraps to three lines and its route shows whole; a data
node is **280** wide (`DW`): its name and its kind words (store · kind, then *reads* / *writes* / *reached*) show
whole, and only the hybrid identifier at the end of the kind line may give way (the card prints it whole). The data order is writes, *reads · writes*, reads, then *reached*
(`MODE_ORDER`).

**The model** (`lib/map-model.js`, pure, `packages/server/test/map-model.test.ts` over a captured answer in
`test/fixtures/map-billing-cycle.json`). `streetModel(data, graphById)` → `{ journey, services, screens, links }`;
a `MapScreen` is `{ index, ordinal, node, id, name, business, designId, route, state, chips: { calls, gates, tests,
work: null }, calls, gates, decisions, absent, segment }`; a `MapCall` is `{ nodeId, marker, moment, service,
method, path, operationId, summary, label, business, evidence, repeat, data[] }`, data `{ kind, nodeId, name, node,
mode, store }` — `mode` one of `read` · `write` · `both` · `reached`, `store` the node's `StoreRef` (name, kind,
engine, via, ref) else the marker's `{ name, kind }` else null. `mergeMode(a, b)`: the same node met twice on one
call — a known direction wins over `reached`, and `both` comes only from a read and a write. `streetModel(...).stores`
(read through `storesOf(model)`) is `summary.system.stores` in its order, then any store a drawn data node names that
the summary does not, in the order the street meets them — so the legend explains every swatch: `{ name, kind, ops }`. Measured on the fixture and different from the proposal's first draft: a call's data is what the call
reached, found up the markers' `under` chain (falling back to its moment's call); a planned screen's calls are its
**planned call markers** (`via: 'planned'`), not `segment.declaredOnly` — that field lists operations a *built*
screen's design names and no code on it calls, kept as `evidence: 'declared'` rows. Evidence: `spec-backed`
(contract `both`) · `implied` (in the code, not in the spec) · `not built` (planned, or spec-only) · `declared`.
`screensUsing(model, kind, nodeId)` answers the card's *on* row.

**The explore card** (`.map-xcard`, §5): kind and direction (the service and what the call reads or writes; a data
node's store and kind and what this call does to it), the evidence word, the name in the register, for a data node
with a store its swatch, name and kind and — `.map-code`, so hybrid and code only — *known from* and the `via` in
words (`map.store.via.*`) with the `ref`, the identifier line
(`.map-code`: method path · operationId · handled by …; a data node's name and file), *on* — the screens of this
journey it is drawn under, each opening that screen — and its doors from `detailLinks` (the contract, the spec line, the handler, the code map — see *every detail is a
door* below) with *walk its beats* (the action stop) under them. `b` on the map asks *what uses
this?* about the card's node (`mapSelected()`). No number is printed on it in v1: nothing per call is typed yet.

**The property hook** (lane B fills it). Opening a screen — a click, Enter, a snap, `?node=` — makes the stage's
`.map-prop-host` overlay visible and calls `openMapProperty(host, ctx)`, which imports
`surfaces/map-property.js` and calls its `mountMapProperty(host, ctx) → { update(ctx), destroy() }`; until that
module exists a minimal stand-in (name, route, sentence, picture, Back, previous / next) answers. `ctx` is
`{ data /* the /api/journey answer */, model /* streetModel */, screenIndex, screen /* model.screens[screenIndex] */,
flow, lens, onClose(), onStep(delta), onOpenScreen(index) }`. Stepping calls `update(ctx)` on the same handle; a
lens or register change calls `update(ctx)` with the new `lens`; closing calls `destroy()`. `[` `]` call
`onStep`, Esc `onClose`; the street underneath stays centred on the open screen.

**Keys** (`keymap.js` asks `mapKey(e)` first, only while the map is mounted):

| key | where | does |
|---|---|---|
| Tab / Shift-Tab | everywhere | the board holds the focus when the Map opens (`focusBoardOnOpen`, only when nothing else has it), so the first Tab lands on a journey; Shift-Tab reaches the level pills → crumb's as-of → tools. On the board: at the neighbourhood one stop per journey (its cover); on the street each screen (and its number chips), then each screen's calls with their data, journey after journey. A stop off the stage pans into view (`onBoardFocus` → `revealEl`) |
| Enter / Space | the board | a cover walks into the street (the keyboard lands on its first screen); a screen opens its property (focus on Back); a call or data node opens the explore card; with nothing on the board focused, the cover the keys last walked to (round 2) |
| Esc | | card → screen (focus back on it) → street → neighbourhood (focus on the journey's cover) |
| `j` / `k` | street · board | on the street the next / previous screen of the current journey, slid to the middle across at the reader's zoom (the board keeps its height); on the board the next / previous cover, like `l` / `h` (round 2) |
| `h` / `l` | both | previous / next journey: the cover takes the focus on the neighbourhood, the board walks to its street on the street |
| arrows | outside the property and card | pan 80 px (Shift: 240) |
| `[` / `]` | property | previous / next screen |
| `p` · `+ − 0` · `b` · `y` | | plumbing · the next stop in or out, fit what is in view · what uses the card's node · copy the link |
| `g` | | after the chord window, opens and closes the legend (`mapToggleLegend` → `toggleLegend`) whatever has the focus; `g s` opens Settings and cancels the pending legend toggle. Over an open screen a lone `g` does nothing. `?` is the keymap here as everywhere (2026-10-05: it had four jobs) |

What a level does not show is `inert` (`applyTabbing`, redone when the level or the property changes): the ghosted
streets and heads at the neighbourhood, the board under an open property; covers are `visibility:hidden` on the
street, and a cover's own chips are not stops. A walk landing redraws a district without losing the focus
(`focusKey`). The ring is the accent outline counter-scaled by `--map-inv` with an accent-dim glow.
`e2e/tests/map-keys.pw.spec.ts` holds all of it.

**What the business lens hides.** Every `.map-code` element (routes, method and path, operation ids, handler
names, a data node's identifier and file) is not drawn, the accent warms, and names are words: a call reads the
sentence written for it (`plainWords`), a record or message its label or its name said as words (`ledger_entries`
→ *Ledger entries*, `invoice.finalized` → *Invoice finalized*), a flow name that is code goes through `unCode`.
Service names are the spec titles (`SystemRow.label`) in every lens. Lane L finished the job: a data node's kind line
is the store and a plain word (`map.biz.kind.*`: *Invoice DB · database record*, *Example ERP · ERP record*, *notice*,
*outside system*); a call prints *declared, not called* and *not built* but never *spec-backed* or *implied* (the card
and the property's chips too, `evShown` / `evChip`); a checkpoint is a *check* or a *rule* (`map.biz.check` ·
`map.biz.rule`) named in words — a permission name said through `humanize()` — and checkpoints said in the same words
are one row with their times added (`dedupeGates`, `map.prop.timesSame`); the property's Changes leave out the
index's own facts (`edge_confidence_changed`); a test's name drops document references (`caseWords`). The e2e specs
hold the board, the legend, the street with plumbing, the card and all eight property tabs to the journey-numbers
identifier check and to none of *spec-backed · implied · guard · edge confidence · MEDIUM*.

**The legend** (lane L; its own glyph `sym('legend')` on the toolbar and the `g` key; `.map-legend`, strings
`map.legend.*`). **Closed until asked for** (2026-10-05: opened by itself it covered a third of the board on every
first visit — the `fs-map-legend-seen` key and the `mapLegendSeen` e2e fixture are historic), closes with its ✕, Esc or
`g`; it sits under the toolbar and ends inside the stage, scrolling inside itself. It lists only what the board has drawn
(`legendFacts`): between journeys *leads to* and its *requires* reading, *lead to each other*, *part of*; under each
screen *reads*, *writes*, *reads and writes*, *reached* and the stores by kind; on a screen the built and designed
stripes, *again*, the call evidence words, the ×n mark when a checkpoint repeats; and the evidence words the journeys
earned (the cover's own evidence chip as the swatch). Each swatch is drawn with the board's own classes (the drill
legend's rule), so a swatch cannot describe a line the board does not draw; each word carries its define.

**Toolbar and crumb.** The Map's own lens switch is gone (the header's lens is global). The whole toolbar needs about
1490 px, so it folds in steps and keeps one row down to 1024 px (clarity pass 2026-10-04): under **1500 px** *Band by*
(one segmented control, `.map-segs`) folds to its current value (`.map-band-cur`) with the choices in a menu under it
(`MAP.bandMenu`; a click outside or Esc closes it); under **1360 px** the as-of stamp leaves the toolbar (sync, day and
commit stay in the header's sync-chip tip) and the level buttons shrink to a glyph and one word
(`map.level.*.short`, the whole name their label and tip). The crumb shrinks and ellipsizes rather than take a row;
the trail is whole in its tip at any width. The Portfolio's switch reads *Table · Board* (`map.portfolio.board`); the nav tab stays
*Map*.

**e2e.** `e2e/tests/map-street.pw.spec.ts`: flag off → no tab and `#/map` lands on the Portfolio; flag on → the
Portfolio switch, three districts, the links, entering Billing cycle → three screens in order; plumbing (service
bar, a *writes* node, Discard draft's dashed *not built* call, `p`); the property through the hook, `[` `]`, Esc, a
`?node=` deep link; `+` stop to stop, entering only after the hint, leaving by ⌘-scroll out, `0` fitting the journey
and Esc the board; the explore card; the business lens; data stores
(the store on a data node and its bar colour, the ERP *writes* from `op` and *reached* with no method, the legend's
stores, the card's *known from* in hybrid and hidden in business, the business street with stores) over
`e2e/tests/map-stores-stub.ts`, a `page.route` stub that adds stores in the proposal's shapes and skips what the real
answer already carries. `e2e/tests/map-zoom.pw.spec.ts` (over a `page.route` stub repeating Billing cycle's screens
twelve-journey board stubbed over the fixture (`/api/design` and `/api/journey` through `page.route`) where every line

#### The Map and the journey open each other; every detail is a door — `lib/route-url.js`, `lib/detail-links.js`, `lib/detail-doors.js` (round 2026-10-05 §3)

**One address** (since the lanes round 2026-10-10 — the journey page retired; *The five stops* above has the
grammar). Pure, in `lib/route-url.js` and `packages/server/test/route-url.test.ts`: `mapScreenHash(flowId, n, { node?,
kind? })` → `#/map/<flow>?screen=n[&plumb=1&card=<kind>:<id>]` (the street with screen n framed and focused —
`screenRowAt`: a segment the street folds into the next screen lands there; a node opens its explore card with plumbing
on); `mapStopHash` / `mapStopOf` for the stops below; `overlayToMap` for an old journey link; `partOrder` for a part a
link names. `?j=<flow>` names the street for a link written without the path. Storylines open their journeys on the
Map — the front door's chips and *open the first journey*, the street head's ‹ ›; the explore card, the property head
and the street head print *in storyline: <name> · step n of m* (`storylineLineHtml`, over `storylineOf`).

**The doors rule.** A detail that names something in the graph is a link to where that thing is best read. One pure
builder, `detailLinks(kind, node, ctx) → [{ word, href, external?, code?, editor? }]` (`lib/detail-links.js`,
`packages/server/test/detail-links.test.ts`): `word` is a catalog key (`door.*`), a lookup over `ctx.byId` and the
edge index `ctx.edgesOf` (`S.EDGES_OF`) — never a scan of the graph's edges. The table:

| detail | doors, in order |
|---|---|
| gate / rule (`gate` · `guard` · `rule`) | *open in the editor* (its line) · *see it on the code map* |
| call (`call` · `route`) | *read the contract* (`#/apis/<apiId>?op=<routeId>`) · *read the spec file* (`?view=spec&line=`) · *open the handler in the editor* (the marker's handler, else the route's first `calls` edge) · *see it on the code map* |
| record / store / third party / message | *see it on the code map* · *open the schema in the editor* |
| test | *see the cases* (`#/tests?flow=`) · *open the test file in the editor* |
| work | *see it on the work board* (`#/work/<id>`) · *open in the tracker* (its link, new tab) |
| screen / page / component | *see the page on the code map* · *open the design file in the editor* · *open in Figma* |
| package | *see where it is included* (`#/codemap?view=package&package=`) |
| anything else | *open in the editor* · *see it on the code map* |

A door the graph cannot name (no root, no `loc`, no spec line, no tracker link, not in the graph) is not returned, and
the surface's absence word stays. Doors into code (`code: true` — the editor, the code map, the spec file) are left
out in the business register, so a gate there is its words. `lib/detail-doors.js` draws them (`doorsHtml`, the
`.dd-door` chips with their define as the tip) and answers the keys from `keymap.js` (asked before the Map's):
**Enter** on a focused detail (`[data-doors]`) opens its first door, **o** its editor door (also with the Map's
explore card open). Where they are drawn: the journey's gate and rule rows carry their doors on the row itself
(`.jrn-gl-go`; the ▸ and `jrnGateExpand` are gone — a gate's click opens the gate card, below) and the card reads its own lines from
**The status lifecycle — `lib/lifecycle-strip.js` + the pure `lib/lifecycle-model.js`** (round 2026-10-10 §3). The journey
header and the Map property's Overview draw one strip per record from `/api/journey`'s `lifecycles[].views` (core
`lifecycleViews`, the persona(s) the flow is for): the statuses in declared order in the persona's words — business the
word (the constant and *no word declared* in the tip), hybrid the word and the constant, code the constant — joined by
`→` only where some code moves a record straight from the one before, else `·`; the counts as `Counted`s (business
*statuses · that the app moves · nothing moves yet*). *What each one means* (`lcToggle`) opens one table under the strip
— the word · in the code · what moves it, then the overlays as rows of their own kind — and asks `GET
/api/lifecycle?node=&flow=` to place every writer on the journey screen it runs from (this journey first, else the first
whose screens reach it; `flowWalks` folded once per index), each a door built by `route-url.js journeyStepHash`. The old
row of arrow chips is gone; its doors live in the table.

**`GET /api/source?node=<id>`** (the node's span from disk inside its source's root, or 12 lines from its line when it
has none; `codeSlotHtml` + `fillCode`, one answer per node per sync; `packages/server/test/source-api.test.ts`); the
marker inspector's head (`jrnInspDoorsHtml`); the explore card (its `.acts`, contract first); every property row the
graph names (`.mp-row[data-doors]`: a click opens `.mp-exp` — a gate's lines or a call's contract, then the doors).

**The board's marks and reading floor (§3.3).** A cover carries *stale* (`.map-mark.stale`, muted, the sync glyph —
the code moved under the tests) and *not built* (`.map-mark.notbuilt`, amber — a screen is only designed), one or
both, each with its own define (`map.cover.mark.*`); the single *at risk* mark is gone (the risk headline above the
board still counts). No word on a cover draws under **8 px** on screen (`FLOOR_PX`; a cover's chips, 10 board px, are
its smallest words): `coverScale` stops shrinking there, the card clips, the world wears `.floor`, and the hint says
*n journeys · zoom in to read* (`map.floor.read`, the number with its tip). e2e: `e2e/tests/map-journey-links.pw.spec.ts`.

#### Gates by tier — `jrnGateTiers` / `jrnGateTiersHtml` in `surfaces/journeys.js` (gates lane 2026-10-10)

Every journey gate carries `tier` (business · policy · technical) and `class` from the core (`gate-class.ts`
`gateTierOf`; `query.ts` puts them on each step's gates, the segment's and the business band's). The **business
register** reads a gate list by tier — `jrnGateListHtml` hands it to `jrnGateTiersHtml`: *Who may* (identity and
authorisation; sign-in checks worded the same fold to one row, times summed), *The record must be* (record state and
completeness — the preconditions the parser read, `GraphNode.precondition`), *Policy*, and the technical checks
folded in a `<details>` behind *+ n technical checks*; the screen-wide list adds a legend (*business n · policy n ·
technical n — tier from the kind of check*). The Map property's Gates tab (`gatesByTierHtml`) and the drill (the
technical ones counted on the lane) read the same split. Hybrid and code keep the one list with a `.gate-tier` chip
per row. The header prints `counted.gatesBusiness` · `counted.gatesTechnical` in place of `gates`, which sits in
their tips. A precondition's words (`jrnGateInWords` → `precondition.words`) and a role a guard was handed
(`g.requires` → *approver role*, `jrnRoleWords`) are the words every list and the card print. The card adds a
**Tier** section (`tierLine` in the model, from `/api/gate`'s `gate.{tier, class, tierFrom, precondition}`) and, for a
precondition, its sentence, *Otherwise: 409 conflict* and how it refuses.

#### The gate card — `lib/gate-card.js`, `lib/gate-card-model.js` (swarm-fixes 2026-10-05, finding 4)

A gate answers its click. Clicking a gate anywhere — a row of the journey's gate lists (timeline *Gates & rules*
tab, the Sheet's and the storyboard's *Gates & business* cell, the ladder; `jrnGateRowHtml`), a gate banner of the
spliced timeline, the drill's gate box (`jrnDrillGateBoxHtml`) and its inspector's *gates on this step*, a row of
the Map property's Gates tab (`map-property.js row()` for `kind: 'gate'`), the code map's gate badge and the
inspector's *Rules & gates* cards (`graph-render.js`) — opens **one card**, the same whichever surface opened it.
A surface opts in with `gateAttrs(id, { step, config })` on the element that names the gate (`data-gate-card`, a
tab stop, `role="button"`, `onclick="openGateCard(this, event)"`, which stops the click from also selecting the
step or the card underneath). **Enter** or **Space** on a focused gate opens it (`gateKeydown`, asked by `keymap.js`
before the doors' keys), **Esc** closes it and the focus goes back to the gate (the tip layer's own Esc).

The card is a pinned rich tip (`showTip`, class `gc-tip`, up to 620 px wide): portalled to `<body>`, never clipped by
the rail or the band. It holds, top to bottom:

| part | from | business register |
|---|---|---|
| kind (*check* · *rule* · *config check*, *declared in the config*), the name, `path:line` | the node (`S.BYID`) | the name is `jrnGateInWords()` in plain words, else *a check nobody has put in words*; no `path:line` |
| the doors — *show it in the journey* (when opened in a journey: `jrnScrollTo(step)`), *open in the editor*, *see it on the code map* | `detailLinks('gate' \| 'rule')` | the code doors are left out (the doors rule) |
| **What it allows** — the authored `@business` sentence, else *Lets a request through only when: …* (the `@guard` words, by `jrnGateInWords`), else *Nobody has written down what this allows* with **who should write it** (business: the team that owns the project's code; elsewhere: a business line above the function at its file, or the config file); a config check adds *Checks how the application was started, not a request*; the doc comment's first sentence | `gateSentence()` | yes (no doc comment) |
| **Where it stands** — *n of m calls* · *n pages* (typed, with tips), *it sits on …* | `/api/gate` `counted.calls` / `.pages`, `sitsOn` from `S.EDGES_OF` | yes (no *sits on* identifiers) |
| **Its code** — the gate's own lines, each wrapping under its own number (never cut at a column), up to 80 | `GET /api/source?node=` (`fetchSource`) | no |
| **The calls it guards** — nearest first, *guards it directly* / *n calls down*, `path:line`, each with its doors (contract, spec, handler, code map) | `/api/gate` `calls` | the spec's summary in words; the contract door stays |
| **The tests that reach it** — count + the fold's evidence chip (`mapEvidenceChip`), level · name · *reaches the check itself* / *through <call>* · `path:line` · the test file door | `/api/gate` `tests`, `evidenceWord` | yes (no `path:line`, no file door) |

`lib/gate-card-model.js` is pure (`packages/server/test/gate-card-model.test.ts`): `gateFacts(id, ctx, hint)` reads the
node and its own edges through `ctx.edgesOf` — one lookup, never a scan of `S.GRAPH.edges` — `gateSentence()` picks
the sentence, `gateCardModel()` folds the service's answer (`null` while on its way: *reading what reaches it…*;
`false`: *the service could not say*), capping calls and tests at `GATE_CARD_CAP` (8) with *n more*. The answer is
fetched once per gate per sync; the card waits 350 ms for it, else opens and redraws whole when it lands.

**Config checks.** A guard that reads the process environment and takes no request (core `config-check.ts`) is a
*config check*: the journey lists it under its own heading (*Config checks*, `journey.bizGroup.configChecks`, the gear
glyph, muted) after the gates and rules of the screen it was met on, and the Map property's Gates tab under *Config
checks met on the way* — never counted with the screen's gates (`segments[].configChecks`, `counted.configChecks`;
docs/COUNTS.md § Gate card). On the reference app's submit screen these are the three ops sign-in and email settings
checks the page meets through `serverContext() → loadWebEnv()`; their card says they reach 63 of 75 calls.
e2e: `e2e/tests/gate-card.pw.spec.ts`.

#### Affected — `surfaces/map-affected.js`, `lib/map-affected-model.js` (map pass 2, lane I, 2026-10-03)

Blast radius as a mode of the Map, not a tab (`docs/proposals/map-pass-2026-10-03.md` §4). Pick a thing and the
whole board dims to what reaches it, at every altitude; Esc or *clear* lights it again.

**Seeds and the link.** `?affected=<nodeId>` (a screen's page, a call's route, a record, message or third party) ·
`package:<nodeId>` · `work:<KEY or item id>` · `commit:<sha prefix>`, with `ahops=<1–5>` when the distance is not
the default 2 (`ahops`, so it never collides with the impact drawer's `hops`). `parseRoute` reads both;
`writeHash` writes `affectedParams()` with every other picture parameter, so the mode survives zoom, level
changes and a copied link, and `applyRouteTarget` → `routeAffected` sets or clears it from the link. A work item
resolves through `GET /api/work?q=KEY` → `/api/work/item/<id>`: the parts its commits touched (`commits[].nodes`),
else the parts it links; a commit through `GET /api/history/commit?sha=` (its resolved hunks, else every part
defined in a file it changed). At most 8 parts are asked about (`pickSeeds`: screens, calls, components first);
the rest are named on the bar as *n more parts not asked*.

**The answer.** One `/api/impact?node=<seed>&direction=upstream&hops=H&tests=1&reach=1` per seed, cached per seed,
distance and sync. `reach` is core `affectedReach(index, report)` (`packages/core/src/affected.ts`): journeys and
screens whose walk meets the seed (`hop: 0`, said *its path meets it* — not a distance) or a listed node (the
fewest hop), the routes and data nodes in the hop sets, and four `Counted`s partitioned by distance (docs/COUNTS.md
§Map → Affected). `flows=1` is not asked: the walk sets supersede the per-node flows, and they are what lets a
package reach its journeys (through the rule a journey's gate is). Several seeds: `combineReaches` keeps every seed
that reaches a place with its own distance; the badge shows the nearest, its tip names each part — never a count
across them.

**Drawing** (`paintDistrict(el, flow, model)`, called at the end of `renderDistrict` and on every change of the
mode): classes `aff-hit` / `aff-dim` / `aff-seed` and `.map-affb` badges only — nothing hidden. The neighbourhood
dims districts not reached (`.lvl-nb .aff-dim`), badges the rest in the cover's and head's chip row, and rings the
journey the seed was picked on or shows as a screen. The street dims screens, calls and data nodes not reached and
badges the rest (screen: under its title; call: in its service row; data node: above its corner); the seed is
ringed (double outline, *the thing picked*). Words: *its path meets it* · *reached at hop n* (hybrid, code) ·
*through what uses it directly / through what uses those / further out* (business) · *not reached*.

**The mode bar** (`affectedBarHtml`, a second row of `.map-chrome`, so the board starts under it): the seed's name
(the business name in business; a work item's key and title; a commit's subject), its journeys and screens when
one seed was asked about, *n more parts not asked*, the distance stepper 1–5 (`impact.hops.*` words, the current
one `aria-pressed`), the state (*reading…*, failed, unknown link, no parts), *clear*.

**Entry points.** *What's affected* on the explore card (a call or a data node, `origin` = its journey) and on the
property's head (the screen's page); *Affected* on each row of the property's Work tab (`work:<key>`) and Changes
commit rows (`commit:<sha>`), which also open the Affected tab; a link from the Portfolio, the code map or anywhere
that writes `?affected=`.

**The Affected tab** (the property's ninth tab, present only while the mode is on; its number is the picked seed's
`counted.screens`): a seed chooser when several parts were asked about; the scope label and the seed; the four
Counteds (calls not in business); the bound (`impact.bound.floor` with the report's note, or `impact.biz.floor` with
its reasons in business); then one section per distance — *its path meets it*, *uses it directly*, *reaches it
through those*, *reaches it through n others* (the impact panel's words) — each with its journeys, screens (links
that open them, the mode carried), calls and the tests first met there (names and evidence class; business: the
count with its levels); then *not walked* — the report's stops with *n behind it* (business: *not followed past
…*). While the mode is on the explore card's *on* chips and the property's *also in* chips carry how each screen or
journey is reached.

Esc closes the list, then clears the mode, before anything else (`mapEscape`). e2e: `e2e/tests/map-affected.pw.spec.ts`; the pure parts:
`packages/server/test/map-affected-model.test.ts`; the fold over HTTP: `impact-api.test.ts` (`?reach=1`) and
`history-api.test.ts` (`/api/history/commit`).

#### Property — `surfaces/map-property.js`, `lib/map-property-model.js` (lane B, 2026-10-03)

One screen up close (proposal §1, §3.2): the picture is the hero on the left, a 352px rail of eight tabs on the
right (two rows of tabs), the step bar below; under 860px the rail goes under the hero. CSS: the
`/* ── MAP property */` block at the end of `viewer.html`'s `<style>`. Strings: `map.prop.*`, §B of
`core/src/strings-map.ts`.

**The hook.** `mountMapProperty(host, ctx) → { update(ctx), tab(name?), destroy() }`. `host` is the full-stage
overlay the map surface creates; `ctx = { data, model, screenIndex, flow, lens, onClose(), onStep(delta),
onOpenScreen(index) }` — `data` the `/api/journey` answer, `model` `streetModel(data, S.BYID)`, `screenIndex` an
index into `model.screens`. Back calls `onClose()`, the step bar `onStep(±1)`, a dot `onOpenScreen(i)`; an
*also in* chip is a link to `#/map/<otherFlow>?node=<pageId>`. `update(ctx)` redraws in place (new screen, lens,
answer) and keeps the open tab. The map surface owns the keys (`[` `]` `Esc`) and the zoom-out gesture. The module
never writes `S.JOURNEY` — the journey overlay's — and reads the journey's helpers only where they are pure:
`jrnGateLabel`, `jrnGatesShown`, `jrnAbsentHtml`, `jrnWords`, `jrnRefAnchors`, and the tests foot's parts
(`jrnFoldFacts`, `jrnEvChipHtml`, `jrnObsText`, `jrnRunLineHtml`, `jrnFootScopeHtml`, exported for it).
`jrnTestsFootHtml` itself checks `S.JOURNEY` and so is not called.

**The model.** `propertyModel(data, screenIndex, graphById, model, { edges })` is pure (no DOM, no catalog, no
lens): the street's `MapScreen`, `prev`/`next`, `alsoIn` (other flows whose `renders` edges reach the page), the
hero kind (`image` · `figma` · `none`), each tab's facts, `changeIds` (the page, its components, the routes and
handlers its calls reach) and `counts` — the tab strip's numbers, each the summary's own `Counted` object or
`null`. `packages/server/test/map-property-model.test.ts` holds it to a captured answer
(`test/fixtures/map-property-billing-cycle.json`).

| tab | reads | number on the tab |
|---|---|---|
| Overview | the screen's sentence (`MapScreen.business`) in a quest-amber rule; at-a-glance chips; the calls (brief); the gates; the work rows | none |
| Gates | `segment.gates` split guard / rule in walk order, named with `jrnGateLabel` (business: the words after the `@guard` colon, the rest counted as *N more that nobody put in plain words*); `segment.decisions`, `class: 'business'` only in the business register | `segment.counted.gates` |
| APIs | `MapScreen.calls`: service (`SystemRow.label`, colour `svc-<index>`), what it is for, method + path outside business, the evidence chip (*spec-backed* · *implied* · *declared, never called* · *not built*), what it reads, writes or reaches; then *Data this screen reaches*: every record, message and third party reached, once, with its modes (*reached* only while nothing known says which way), grouped by store (`dataByStore`: named stores first in the order the screen meets them, headed by the store's name and kind word; what no store names last under its plain kind word, records · third parties · messages) | `counted.actions`; a screen not built: `counted.actionStops` |
| UX | the page node, the components the walk met (`screenComponents`), story chips (`storyChipsHtml(screenStoryIds(…))`) | none |
| Tests | `summary.coverage.segments[i]` through `jrnFoldFacts`: the evidence chip, the run behind it, the counts sentence, their own last run; the cases (not run-level) with how each is evidenced and its status; coverage runs that name no case apart | `coverage.segments[i].counted.tests` |
| Route | the page name, built or planned, the design manifest that declares it, where the code routes it; the journey's `summary.links`; *other ways in* = edges into the page that are not `contains`, `covers`, `tracks` or a flow's `renders`; the design and `@see` links (`jrnRefAnchors`) | none |
| Work | lazy, cached per sync: `GET /api/work/links?node=<page>` and the flow's `findings` (`flowWork`) kept to those items. With no work source configured nothing is asked and the tab says so | `counts.items` of the links answer, once it arrives |
| Changes | lazy, cached per sync, two groups (lane N, 2026-10-03). **Commits that touched this screen's parts** first: `GET /api/history/touching?repo=&nodes=<changeIds>` — the application's commits, newest first, each with its subject (business: the sentence without its conventional type and scope, through `unCode`), day, author, the first three parts it touched (*n more parts*), short sha and work keys (not in business), and *these lines* / *its file* for how it was matched; the group's head prints `counted.commits`. `read: 0` → *no commit history has been read for this source*; none matched → *no commit read touched these parts*; 503 → *history is not kept on this server*. Then **What the index changed**, labelled as such: `/api/history?repo=` for the spine, `/api/changes?from=sync:<previous>&to=sync:<latest>` kept to `changeIds` (one sync → *no earlier sync to compare against*; nothing matched → *nothing on this screen changed between these syncs*). Never blank | none |

**One number, one word (lane N, 2026-10-03; `lib/map-chips.js`).** The swarm read 14, 10 and 23 for one journey's
screens with nothing naming the unit. Now: the cover and street head print `counted.screens` (*14 screens*, its tip
split *reached by the walk* / *not reached*) and, only when the walk reached fewer, `counted.screensReached` (*10
reached*) beside it (`mapScreensChips`); the footer says *screen 4 of 10 reached · journey* — its 10 the summary's
`screensReached` with its tip (`placeOf()` hands the same object on, only when it counts the street's rows) — and,
when the design names more, *14 declared, 4 not reached*, the 4's tip naming each screen with its absence word
(*not reached*, or *not built* for a design-only screen). The drill keeps *stop n of t*, whose define says it counts
stops. Every count of tests carries its evidence word right after it (`mapTestsChips` → `mapEvidenceChip`: the
fold's `evidenceWord`, *not built* on `sharedEvidence` — the Portfolio's word for the same fold) on the cover, the
head, each screen card (`MapScreen.chips.evidence`) and the property's Overview (`tabs.overview.evidence`). The cover
also prints `reaches the ERP · <system>` (Portfolio's rule over `summary.systems`, else *ERP hand-off declared, not
built*) and `owner · <name>` from the manifest. Head order: screens, reached, built, tests + evidence, ERP, owner,
then actions, gates, stores, declared-not-called — wrapping as the head needs. Since the clarity pass the board's
card prints only the status chip and its two marks; the evidence word and *stale* stay one chip in the head.
e2e: `e2e/tests/map-numbers.pw.spec.ts`.

**The hero.** A design image (`designThumbHtml(node, 'mp-shot')`, the lightbox on click) sized to the stage, kept in
the code lens too. Served screen data carries `hasImage` and, when false, `imageAbsent` from the existing absence
words. The server checks only local facts: a declared file, a fresh cached Figma render, or configured credentials
plus remote coordinates. Missing metadata or an unconfigured Figma frame gets `journey.absent.notIndexed` and
the placeholder immediately, without an image request. A configured frame with no cached render still requests
its bytes; an unsuccessful request swaps to the placeholder with `design.noImage`. Fresh cached bytes work without
a credential. Historical screen availability also requires an image resolvable by the live endpoint for the same
node id. The served graph body is cached by its graph mtime/sync and local image stat signature; unchanged requests
reuse those bytes. Only design nodes are checked on a repeat request. MCP calls the core image reference *image
declared*, since it does not establish local bytes. These are response fields; the stored graph declaration is unchanged. The placeholder: the design glyph, the screen's name, its route (not in
business), its sentence, *designed, not built* when it is, the parts found (or *no components found*), the design
link. No paste or upload control is drawn (proposal §9).

**A real screen (2026-10-03, second pass).** The dogfood graph showed three things the fixture hid. *The picture is
whole*: each `.mp-frame` is a size container and the shot takes the image's own aspect (`--ar`, set from
`naturalWidth / naturalHeight` when it loads and remembered per screen) up to the frame's box, with
`object-fit: contain` — a 1:3 export is letterboxed, never cropped. *Free text is clamped*: `clampHtml(key, text)`
prints the first two sentences (at most about 280 characters) and a catalog *more* / *less* that opens the rest in
place — the Overview sentence, the placeholder's sentence, decisions, work findings and change sentences.
*Lists are capped*: `capRows(key, rows, counted, api)` shows `MAP_PROP_CAP` (10) rows and a *show all n* row; n is
the list's own `Counted` when it counts exactly those rows, else the rows on screen with a `plainTip`. The story
chips above the hero fold past three parts into *n stories on m parts* (n's tip is the per-part breakdown), and the
step bar's *also in* shows three journeys and *n more*. What the reader opened is kept per screen and forgotten on a
step. Under 860px the step bar puts *screen n of N* on its own row and the chips truncate.

**The lens.** The business register drops the route from the crumb and the placeholder, method + path, file
lines, test runners and levels, change kinds, work keys and ids; it names components and records with `bizName()`
and calls with `plainWords()`; the accent warms with the lens. Every row naming a call, record, gate, component,
test or decision carries `data-map-card="<kind>" data-id="<nodeId>"` for the map's explore card.

**e2e.** `e2e/tests/map-property.pw.spec.ts` deep-links through the map: the Invoice list hero and its counts, the
APIs rows by service, New invoice's case verified by declaration, Discard draft's placeholder, the step bar, and no
identifier-shaped word on any tab of any screen in the business lens.

#### Round 2 of the map pass (2026-10-04) — what the second swarm found

- **The current journey is the one the reader opened** (`MAP.journey`, `openedJourney()`): a click on a cover,
  Enter, a deep link, ⌘K, `h` / `l`, a snap, an open screen or an explore card. It holds the crumb, the ring, the
  link (`writeHash`), Fit, plumbing, the edge cues and the Affected ring until the reader leaves it — Esc, another
  journey, the board (level `nb`), or a pan that takes all of it off the stage (`journeyInView`), which leaves a
  **back to <journey>** chip (`.map-backto`) beside the hint. Only while nothing is open does the journey nearest the
  stage's middle stand in. Before: a fourteen-screen journey opened at its fitted floor had its middle off the stage
  and its neighbour took the crumb, `j` and the plumbing.
- **Plumbing** brings the open journey's head back to the top when the pathways grow; **`j` / `k`** slide across
  only. The open journey's **name rides the stage's edges** (`stickHead`: `--head-x` / `--head-y`), so a zoom at
  its far end still says whose screens these are.
- **Zoom**: hover tips hold while a wheel or drag is in flight and 300 ms after (`quietHoverTips` in
  `lib/tooltip.js`); a gesture that settles on the journey stop makes the least move that frames it
  (`settleJourney`) — `+` / `−` still frame it as it opens; a link with only `z` is honoured at that scale. The
  engine's `bounds()` option keeps at least 120 px of the board on the stage (`clampPan`, unit-tested).
- **The legend** (round 2 opened it by itself as a strip; since 2026-10-05 it stays closed until asked). Implied, declared-not-called
  and not built calls differ by stroke (solid · dashed · dotted and hatched) on the board and in the legend. While
  the Affected mode is on the legend lists its badges.
- **The Affected mode at board altitude**: Fit and the bar's **fit these** frame the reached districts
  (`fitAffected`); lit districts get a counter-scaled frame and a corner badge (`.map-affb.corner`), dimmed ones a
  dashed stroke; **list these** opens `.map-afflist` — per distance the journeys with owners, each screen once with
  its journeys, the owners, the tests, the floor line — with **copy as CSV / JSON** (`affectedRows` ·
  `affectedCsv` · `affectedJson`, `farsight-affected v0`, not frozen). The bar reads screens first, each page once
  (core `affectedReach` counts distinct pages), then *in N journeys*; a longer reach that finds nothing says
  *nothing more past N*. The property's head shows the seed and its counts, and its *What's affected* opens the tab.
  Every copy (the link, the rows) confirms with a toast by the tools (`.map-toast`, 2 s).
- **Scope words**: a screen's numbers say *on this journey*; the property's Tests heading is *Cases that run over this
  screen*; the tab's tests carry *within how far N*; a **risk headline** over the board counts journeys stale, not
  fully built and reaching the ERP (`riskCounteds`, docs/COUNTS.md). The call card names the handler's file and line.
- **The property's rail** (`data-tip-place="left"`) opens its tips to the left of the rail, never over its rows.
- **The code map grouped**: a folded group spanning projects is drawn once per project; parts are counted under their
  own kind; test files are file cards; card rows follow measured heights; the GROUP choices share one casing; the
  Views menu's headings stay in place.

e2e: `e2e/tests/map-round2.pw.spec.ts` (a twelve-journey board whose first journey is fourteen screens wide).

## Export — `lib/export.js`, `lib/export-model.js`, `share.js` (2026-10-05)

Three views save as files, all drawn **in the browser** (no server route; `docs/SECURITY.md`): the **Map's board**
(the storyline drawn, or every band — the whole board at the fit, never only the part on screen), a **journey as its
Storyboard** (every screen in order, the open screen's actions and its ledger; a journey on another view switches to the
storyboard first, so the reader sees what is saved), and the **Portfolio** (its tables; the stories catalogue under it
is left out). Each has a *Save* control in its own toolbar — `exportToolHtml(surface, cls)`: the `save` glyph, the word,
the catalog tip, `aria-haspopup="menu"` — beside *Copy link* on the Map, beside *see it on the Map* in the journey
header (`#jrn-export`), at the right of the Portfolio's heading row. It opens a menu (`role="menu"`, arrows walk it, Esc
gives the focus back): *save as picture (PNG)* · *save as PDF* · and on the Portfolio *save as spreadsheet (CSV)*. The
words are the same in every lens and are business words (`strings-export.ts`).

**How a picture is drawn.** A surface registers what to draw (`registerExport(surface, provider)`): either `{ el }`, an
element drawn whole, or `{ world, size, scale }`, the Map's transformed world (ADR 10) at the scale *Fit* chose
(`mapPicture()` fits the board first, closing a property). The copy (`drawPicture`) keeps form values, reads every
same-origin `<img>` into a data URL (the design screenshots), replaces each sprite `<use href="#sym-…">` with the
symbol's own paths, drops `[data-export-skip]`, and is placed in **bare shells of its real ancestors** inside an SVG
`foreignObject` with **the page's own stylesheet** (`pictureCss()`: every rule whose media query holds in this window,
flattened; `:root`, `html`, `body` renamed to `.fx-root`/`.fx-html`/`.fx-body` by `pictureSelector()`; animations and
transitions stopped, since an SVG picture is drawn at its first frame). The HUD's fonts are system fonts (Futura, Avenir
Next, SF Mono), which an SVG picture may use, so nothing is inlined for them. The SVG is drawn on a canvas at
`pictureScale()` (≥ 2× and the long side brought to ~3200 px, within the browser's canvas limits). An element's copy can
lay out a little taller than the page, so it is drawn with room to spare and `keptRows()` cuts the empty rows under its
last drawn part. Under the picture the **footer** (`footerFacts` → `footerLines`, three lines): *what* (`Map · An
invoice, end to end`), *where and when it is true* (`<source> · sync N · source <commit> · as of <day> · <lens> words`
— the facts the sync chip and the Map's as-of stamp print, the day in the reader's time zone), *who drew it*
(`drawn by Farsight <build> · saved <day>`). A missing fact drops its whole part (`fill()`), never an empty slot.

**The PDF is the same picture on a page:** the canvas as a JPEG (0.92) inside a one-page PDF written by
`pdfFromJpeg()` (catalog, page, a DCTDecode image XObject, the content stream, an info dictionary with the footer's
first two lines as title and subject, the xref). The page keeps the picture's shape, at 0.75 pt per CSS pixel, its long
side capped at 1191 pt (A3). **The CSV** (`tableRows`) is the Portfolio's journey rows as the reader sees them —
`who,group,` then the table's own columns, each cell's lines joined with ` · ` (`cellWords`) — quoted the way the Tests
matrix CSV is. **File names:** `farsight-<surface>-<source>[-<storyline|journey>]-sync<N>-<YYYY-MM-DD>.<ext>`
(`exportFilename`; a part the graph lacks is left out). After a save the control carries `data-export-file`,
`data-export-footer`, `data-export-size` and `data-export-ms`, a status line says *saved <file>*, and
`window.farsightSave(surface, format, { dataUrl: true })` returns the same file as a data URL (what
`e2e/tests/export.pw.spec.ts` reads). Measured on the reference app's graph (18 journeys): the storyline board 0.24 s
(3203 × 1657), the whole board 0.47 s (3203 × 1888), a storyboard 1.1 s (most of it reading four screenshots), the
Portfolio 0.14 s (2880 × 6618); zero page errors.

**The pinned, dated link** (`share.js`): the Share menu's *Copy pinned link* is the live link with `@sync:N` before
the query — the grammar `parseRoute` reads and a journey link always carried — and `asof=<day>` in it (`pinnedHash`).
The server draws its own latest sync and cannot draw an older one (`farsight serve --as-of sync:N` serves a snapshot
from the start), so when the address is pinned to a sync the server is not drawing, **the pin note** beside the sync chip
says *pinned to sync N · this server shows sync M* (`drawPinNote`, kept beside the chip by a MutationObserver on
`#syncchipwrap` and a `hashchange` listener; `pinMismatch`). A graph without a sync number has no pinned link; the menu
says so.

## Who may do what — `surfaces/roles.js` (outsider round 2026-10-13, F4)

`#/roles[?role=&guard=&flow=&repo=]`: one row per action a role check stands in front of — the action in its authors'
words (hybrid adds `METHOD path`), one column per role the code names (*may* · *not listed*, or *roles not read*
across them), *read from* (the constant; not in business), the journeys and screens that reach it (doors to the Map)
and the test that proves it, quoted, with its own last run. Reads `GET /api/roles` and folds nothing; saves CSV and
JSON. Doors: the front door's state of play (*still open* column), the Map dock's *about* tab (`?flow=`) and every
role guard's gate card (*who may do what*: the action the card was opened from first, `here`, then *also guards n
actions*). A gate is drawn at every action it guards with that action's roles (`lib/journey-model.js jrnGatesIn`
over `segments[].gates[].at`), and each gate group carries `data-gate-ids` — the register parity spec reads it. A
gate's business name falls back to its `@business` sentence before *a check nobody has put in words*; the hybrid
card prints the sentence with the code form beside it.

## Release readiness brief — `surfaces/readiness.js`, `lib/readiness-door.js` (round 2026-10-10, proposal 6)

`#/readiness/<storyline>[?repo=<source>]` (a surface reached by doors, not a tab): `GET /api/readiness` drawn as a
document sheet — the brand line, the title, the provenance line (the export footer's own facts), a sign-off line,
the summary strip (`counted.steps · ship · hold · skipped · unreached`), one table row per step and branch (built ·
its own verdict word in this lens's words and the day of its newest run · skipped / never run · gates no test is known
to reach of the journey's gates · commits since the last green run · SHIP / HOLD with the reasons), then the rules
register (gate · in plain words · screens · tests · owner, *not declared* in warn italics). The page sets
`data-theme="light"` on mount and gives the reader's theme back on unmount (`body.rd-on` while it shows). Print:
`@page A4`, the chrome and `[data-export-skip]` hidden, a white ground, the steps on the first page and the register
after a page break. Save (`registerExport('readiness', …, { csv })`) writes a light PDF on **one A4 page**
(`export-model.js pdfA4` places the picture inside 28 pt margins; `pdfFromJpeg` takes `place`) and a CSV with one
line per row. The doors are `readinessDoorHtml(id, cls, repo)`: one call site in `map.js bandHeadHtml` (the storyline
band head) and one in `journeys.js` (the storyline card's ways in). e2e: `e2e/tests/readiness.pw.spec.ts`.


## Compare two syncs on a storyline — `surfaces/map-compare.js`, `lib/compare-model.js` (round 2026-10-10, proposal 7)

`#/map?storyline=<id>&compare=<a>..<b>`: the Map's **Compare** control (beside the storyline picker, only while a
storyline is drawn; `compareToolHtml`) picks the earlier end — the sync before, a sync the history holds, *since the
last green run*, *since a day…*, *since a release…* — and `<b>` defaults to the served sync. One answer,
`GET /api/compare?storyline=&from=&to=` (core `storylineDiff` over two `compareSideOf` reads; server `compare.ts`), feeds
everything: the chips on the chain's covers (`paintCompareCovers`, a row under the cover's `.agg`) and on the lanes'
stage cards (`paintCompareLanes`, under the name; `.ln-stage.cmp-on` hides the sub-line and the decision so the
changes fit), the right-hand panel `.map-cmp` (*what changed on this storyline*: the range, the `Counted` with its
kind breakdown, one item per delta with its kind · change label, its sentence — identifiers in `<code>` in hybrid and
code, `map.biz.compare.*` words in business — and its door: the gate card in place (`gateAttrs`), the screen on its
journey, the writer on the code map, the cases, the contract on APIs). When the later end is not the served sync the
board is drawn **as of** it: `MAP.asof` adds `&asof=` to `/api/design` and every `/api/journey` (the cache keys on it).
The map.js hooks are `syncCompare()` (ask, then paint; asks again only when the storyline or the spec moved),
`onCompareAct()` and `onComparePanelClick()`; `writeHash` carries `compare=` only with a storyline. Save while
comparing (the panel's *save A → B*, or the toolbar's Save) titles the picture *changes on <storyline> · sync a → sync b*,
names the file `…-<storyline>-sync<a>-to-sync<b>-…` and writes one line per change under the footer (`extraLines`,
`lib/export.js`). The Changes page draws one row per storyline linking into the same range on the Map. A sync the
history does not hold is the panel's one sentence with the absence word *not indexed*, and no chip is drawn.
`/graph?asof=<sync>`, `/api/journey?…&asof=`, `/api/journeys?asof=` and `/api/design?asof=` answer from the snapshot
store for any sync it holds (the swarm's 9.1); every sync now keeps its meta (`snapshot_meta`) so an older sync draws
its storylines — a sync recorded before 2026-10-10 is read with the later sync's declaration and says so.
e2e: `e2e/tests/map-compare.pw.spec.ts` (its own server on a two-sync workspace, `makeCompareWorkspace`).

## Walk me through it, and Ask — `lib/tour.js`, `lib/ask.js` (round 2026-10-10, proposal 8)

**WALK** in the Map's toolbar (`walkToolHtml`, after the band control) and the **`a`** key (`w` is the lanes', `t` the
tests') open the guided walk in an aside beside the board (`.map-tour`, `walkHostHtml` in `stageHtml`; on the right, or
along the bottom when the reader docks the code there — the dock's own `fs-jrn-dock`). A link opens it with `walk=1`
(`#/map?storyline=<id>&walk=1`, `#/map/<flow>?walk=1`): the front door's storyline cards and journey cards carry the
door *walk me through it* (`walkDoorHtml`). What it walks (`walkTarget` in `map.js`): the storyline drawn, else the
journey on screen, else the tree's first storyline; the panel asks again while the tree is still loading.

The panel reads one `GET /api/tour` answer (core `tourOf()`) and prints, per stop: *stop n of m* (m is
`tour.counted.stops`, with its tip) and the stop's kind (screen · hand-off), its title and sub-line, a branch's
*branch of … · when …*, then each clause — its template filled from `vars` (`bizVars` in the business register, the code
already said in words by core `codeFree()`), `{count}` as the clause's `Counted` with its tip, `{word}` as the one
verdict's chip (`testEvidenceHtml`), a precondition's evidence after it (*no test is known to reach it* when none), a
warn clause (*not checked by the code*) amber with its glyph — and after each a chip per cited part (`citeChipHtml` in
`lib/ask.js`): a gate opens the gate card, a case the Tests page (cases fold into one *see the cases* door), a screen
frames that screen on its street, a call or a record opens its explore card on the street, anything else opens the
action that holds it (`part=`), the storyline kept in the address. Then REFERENCED (every cited part of the stop, each a
chip), the dots, ‹ PREV · NEXT ›, *every sentence is read from the graph · nothing is inferred by a model*, the copy
doors (`copyDoorsHtml('tour', …)`) and the ASK box. ← → walk the stops while the panel has the focus; Esc closes it.

**The Map moves with the stop** (`walkFrame` in `map.js`): a screen stop sets `#/map/<flow>?screen=n` (the street,
that screen framed); a hand-off sets the same with the call that makes the move as the open card
(`&plumb=1&card=call:<route>`); when the reader opened the walk with the storyline's lanes on, a hand-off returns to the
lanes (`?storyline=&layout=lanes`) and marks the move's pill (`.ln-pill.walk-hot`, matched by `data-record` and
`data-status`).

**Ask** (`askBoxHtml`, `askCardHtml`, `askNow`): a box in the walk panel and on the front door under the state of play
(the front door scopes it to the one source picked, if one is). `GET /api/ask` answers; the card prints the
*derived · no model* chip (a phrased answer would add *phrased by a model*, beside its cited lines), the lead lines, the
sections — MUST BE TRUE FIRST · PROVEN BY · PATH · CHECKS · CASES · WHO MAY · ALSO CHECKED · WHAT CONFIGURES IT · WHAT
HAPPENS NEXT · WHERE IT IS SEEN — one row per line with its glyph and its chips, the shapes when the question is in none
of them, and the doors: the gate card, the Map at the action, the cases, and copy as MCP · curl · CLI. A question Ask
read as its nearest shape (outsider round 2026-10-13, F7) prints that reading first, set apart (`.ask-read`: *I read
that as: “who may approve an invoice?”*, with the status a verb was read as). An answer is kept per box, so a lens change
redraws it without asking again (`redrawAsk`).

e2e: `tour.pw.spec.ts` (the walk on the fixture's storyline moving the Map, Ask's skipped proof, the business register's
identifier walk over every stop, WALK and the front door's doors).

## Decisions, work done outside the code, parties — `lib/decisions.js`, `lib/parties.js`, `lib/parties-model.js` (outsider round 2026-10-13, F8)

**Decisions.** `lib/decisions.js` reads `GET /api/decisions` once per graph (`loadDecisions()`; the Map calls it when it
loads its designs, the gate card and the lifecycle table on open) and indexes the rows by every node they bear on
(`indexDecisions()`, pure). `decisionChipsHtml(ids)` draws a chip — *pending decision D7 · <title>* (amber), *decided
D5 · …* (green), *decision D3 · named in code* (a comment names it, nothing declares it) — for the decisions on any of
those nodes. The chip is a tip trigger (`data-tip-id="decision"`); a click opens its card pinned everywhere, the Map
included (a bubble-phase click listener after the tip primitive's own): the state, the owner, the team's summary
quoted, the cited document's heading and first paragraph quoted (*quoted from <path>*, a door to it), each code line
that names it with the comment's own words and a door (not in the business register), what it bears on, and the file
that declared it. Where the chips are: the gate card (a section with the card in place, `decisionsSecHtml`), the Map
property's Overview under *what it is* (the page, its components and handlers, its gates and calls —
`decisionIdsOf()`), each WALK stop (the screen, the stop's cited nodes and a hand-off's writer), and each mover of the
lifecycle table. Nothing on the card is generated: every word is the team's or the catalog's (`strings-decisions.ts`).

**Work done outside the code and parties.** A screen's `steps[]` entry with `by` reaches the viewer as
`segment.offPlatform` on `/api/journey`. `lib/parties-model.js` (pure, no DOM) turns them into lanes cards:
`offPlatformStages()` — one card per declared step at its screen's column, in the party's own lane when `who` names a
party external, else under the screen in its person's lane (the next row); `partyLanes()` — one lane per party,
between the people's lanes and the stores'; `partyLaneCount()` and `offPlatformCounted()` the two counts.
`laneLayout()` calls them; the cards are never screens (not in `lanes.count.distinctScreens`, not in the *then*
arrows, not in a persona lane's count). `lib/parties.js` draws them: `offPlatformStageHtml()` — a dotted, hatched card
with the step's name, *done by <who>* and where, *done outside the code* and *no test can reach it* where a test chip
would be (never a status chip, never a verdict); `partyLaneHeadHtml()` — the party's name, its count and *a party · no
code reaches it*; `offPlatformListHtml()` — the rows the Map property's Overview lists under *done outside the code*.
The WALK prints a stop of kind `offPlatform` after the screen's hand-offs (core `tour.ts`).

## Sentinel — `surfaces/sentinel.js`, `lib/sentinel-model.js`, `lib/sentinel-editor-model.js` (Sentinel v2 lane L-UX, U-2 · U-3)

The Sentinel tab is a ladder with the Map's shape: a chrome that holds still and one dock on the right. **Row 1**: the
five stops SCANS · PIPELINE · STAGE · ENTRY POINTS · PATH (`.map-lvls`, the last two greyed *not yet built* — a press
goes nowhere), the LAYOUT slot (`list · compare` at SCANS with compare greyed, `ladder · table` at PIPELINE,
`detail · table` at STAGE) and the tools (**Scan**, Refresh). **Row 2**: the crumb (workspace › scan #n · when · source
commit outside the business register and the planner's profile in the code register only · the stage tally; at STAGE
*stage n of m* and its kind) and the
verdict chips (required coverage, the report's findings, model observations when a stage is agentic, the policy word).
Beside Scan, **Edit pipeline** opens the edit mode and, on a finished scan, **Report · HTML** and **Report · Markdown**
read the retained report with the pass and save it as a file.

| stop | draws | the dock |
|---|---|---|
| scans (`#/sentinel[?before=<n>]`) | one page of retained scans, newest first: #number, when, findings, model observations, policy word, stages, agentic stages, cost, duration; *Older scans* / *Newest scans* page by number | the owner panel |
| pipeline, edit mode (`#/sentinel?edit=1[&pick=<stage>]`) | the workspace's pipeline file (`GET <companion>/api/sentinel/pipeline`) as its ladder, one row a stage: number, id, kind, scanner or runner (not in business), where it runs and, after a check, *reuses* · *changed* · *runs again* · *added*; *edited* and *problem* marks; `+ add a stage here · built in · tool · script · agent` under the picked stage; the picked stage's JSON beneath (*what this writes*, not in business) | the editor drawer: kind, the kind's own fields and the shared ones (reads, produces, after, one per, required, budget), the service's problems on this stage; *Check*, *Remove stage* |
| pipeline (`#/sentinel/<run id>[?layout=table][&pick=<stage>]`) | the stages top to bottom on a rail; a level of two or more stages draws as one row side by side; each card its kind, provenance line (code and hybrid only: adapter and version, the image its try ran), status and time, findings or observations, cost, what it read and its primary outputs | the picked stage (else the running one, else the first agent): where it ran, runner (a review's command line or model service and how Sentinel drove it, in every register; a check's adapter and version outside business), the provider entry (outside business), model requested and reported, prompt and skills, turns (*n of m* when the admitted limit was read), tokens (not in business), cost, tries, files given and the files the model read of them, what ran (from its first check's try: image, scrubbed command, environment names, limits), implementation digest and whether this installation still holds it, everything it read and produced; *Open the stage*, *Rerun this stage* greyed with its reason and, outside business, the owner command line's two lines (`pipeline adopt --confirm`, `rerun <run> --stage <stage> --confirm`) |
| stage (`#/sentinel/<run id>/<stage>[?unit=<k>][&layout=table]`) | its checks or reviews on the left (the file each covered, a guided review's rule; *n files* in business); on the right the open one (`unit=`, read on its own): a review's instructions (the prompt, folded), each exchange by the reply grammar (*asked to read lines*, *answered*, a refusal's reason) with its tokens and, outside business, its retained words behind *read the words*, and the cited observations; a check's tries, what its try ran and what it left (each output's size and, when its class and the scan allow, its text) | the stage |

Every number is a `Counted` from the read model (docs/COUNTS.md § Sentinel read model) printed through
`lib/counted.js`; a duration and a cost carry their scope as a tip; a cost never prints `$0` for an unobserved price.
The business register prints no provenance line, digest, commit, profile id, path or token count (the e2e spec walks
all three stops for identifier-shaped words). A review whose record says *unfinished* (the model gave no final answer)
prints *unfinished* and its turns where a finished stage prints *done* — on its card, in the dock, in the STAGE list and
at the head of the open review (`reviewState()`); a stage whose reviews disagree prints *n of m reviews unfinished*. `lib/sentinel-model.js` is pure and unit-tested
(`packages/server/test/sentinel-model.test.ts`): the address grammar, the words of a duration and a cost, the ladder's
rows, the picked stage, the card's outputs and the Scan button's state.

**Where the data comes from.** Farsight's server imports no Sentinel code (ADR 18). The page discovers the companion
origin from `GET /api/sentinel/companion` (and the served page's `data-sentinel-owner-origin`); when the companion is
paired with this server's other loopback spelling (`localhost` ⇄ `127.0.0.1`, same port) the answer names it
(`pairedWith`) and the view prints *The owner companion is paired with <origin> — open Sentinel there* as a link to the
same address there, framing nothing; mounts the companion's
own frame in the dock's *Owner panel* pane (built once and only shown or hidden: moving an iframe reloads it, and the
frame's page is its pairing), and reads the read model cross-origin — `GET <companion>/api/sentinel/scans`,
`/scans/before/<n>`, `/scans/<run id>`, `/scans/<run id>/stages/<stage>`, `.../units/<k>` — with the **read pass** the paired frame posts it (`sentinel-owner-read`, bound to the
frame's nonce and document; renewed with `sentinel-owner-read-request` after a 401). The pass reads and nothing else.
A scan still running is read again every 2 s, so the ladder fills in as it runs.

**Scan** asks the owner panel to preview a fresh capture (`sentinel-owner-scan`); the owner confirms there, the panel
waits for the preparation and previews the start for a second confirmation — for a start that calls models, the
composite: its stages and each model with its budget, confirmed once (ADR 48, owner-panel amendment). On a scan's
PIPELINE and STAGE stops, **Start or resume**, **Pause** and **Cancel** (what its state allows: Start while nothing of
it runs, Pause while it runs, Cancel until it ends) ask the panel the same way (`sentinel-owner-control`, with the run
id); the panel previews the control and the owner confirms it there, and its `sentinel-owner-action-result` makes the
view read again. Greyed with their reason on a read-only session or before pairing. Scan is greyed with its reason as its tip — the session is read-only, no companion, not paired yet, or
the read model's `scanAction` says the browser may not start this scan (no adopted settings; a configured model stage
needs the owner command line) — and a press then does nothing. `#/sentinel?do=scan` (the Settings source row's door,
`sentinelScanDoorHtml()`) presses it once and rewrites the address. The frame's view revision moves only when what it
may confirm changes (a pinned sync, a read-only session), so a preview open in the owner panel survives moving along
the ladder. e2e: `sentinel-ladder.pw.spec.ts` (a stand-in companion through `page.route` serving answers recorded from a
genuine scan).

**The edit mode** edits a copy of the pipeline in the page (`lib/sentinel-editor-model.js`, pure and unit-tested in
`packages/server/test/sentinel-editor-model.test.ts`: a field replaced where it stood, a kind changed keeping the
wiring, a stage added after another reading its outputs, one removed and dropped from every stage that named it, and
the text the CLI writes — two-space JSON and a final newline). Nothing is checked in the page: **Check** posts the whole
copy and the file digest it started from to the frame (`sentinel-owner-pipeline`); the frame has the service check and
preview it, shows what would run again and its own *Confirm writing the pipeline*, and posts the service's answer back
(`sentinel-owner-pipeline-result`: checked · refused · written, the problems by stage, the preview — never a receipt).
Written, the page reads the file again (*changed since adopted*) and says to adopt it from the command line; the page
never adopts. A service word's `{detail}` is filled in the code registers and its parenthesis dropped in business.
e2e: `sentinel-edit.pw.spec.ts` (a stand-in frame answering with recorded service answers);
`packages/sentinel/test/owner-ui-stage-config-browser.test.ts` runs the same flow through the real companion and
service behind `SENTINEL_OWNER_UI_BROWSER=1`.

The optional **Sentinel** surface is `surfaces/sentinel.js`: it discovers only a validated companion origin,
embeds its static owner-origin frame (the owner panel: confirmations only — the companion's own page is retired, ADR 48),
and supplies exact frame/document/host/revision context plus theme/register.
It never receives a browser capability, reload token, descriptor nonce or receipt — only the read pass and the
service's answers to a pipeline it handed the frame — and cannot confirm an action.
A pinned sync or a read-only session changes the frame's revision and invalidates pending confirmations; host
read-only and unavailable initial context also veto.
The companion, not the Farsight application host, talks to the already running Sentinel owner service.
