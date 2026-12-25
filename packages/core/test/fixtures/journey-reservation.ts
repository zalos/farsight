import { buildIndex, journey } from '../../dist/index.js';
import { fairFixture } from './fair-walk.ts';

/** Twelve screens, ten short declared paths each, and heavy server tails. */
export function reservationFixture(unlistedCreate = false) {
  const f = fairFixture(0);
  f.edges.splice(0);
  const screens: string[] = [], routes: string[] = [];
  for (let s = 0; s < 12; s++) {
    const ops = Array.from({ length: 10 }, (_, a) => `action${s}_${a}`);
    const screen = f.screen(`Screen${s}`, ops);
    screens.push(screen);
    f.link(f.flow, screen, 'renders', s);
    if (unlistedCreate) {
      const create = f.route(`create${s}`);
      f.link(screen, create, 'http', 0);
      let at = create;
      for (const name of ['handler', 'service', 'writeExternal']) {
        const next = f.add('function', `${name}${s}`);
        f.link(at, next); at = next;
      }
      for (let g = 0; g < 3; g++) f.link(f.add('guard', `requireCreate${s}_${g}`), at, 'guards');
    }
    for (let a = 0; a < 10; a++) {
      const ui = f.add('function', `click${s}_${a}`), dispatch = f.add('function', `dispatch${s}_${a}`), route = f.route(ops[a]!);
      routes.push(route);
      f.link(screen, ui, 'calls', a + 1);
      f.link(ui, dispatch);
      f.link(dispatch, route, 'http');
      let at = route;
      for (let d = 0; d < 3; d++) {
        const next = f.add('function', `server${s}_${a}_${d}`);
        f.link(at, next); at = next;
      }
      for (let g = 0; g < (a === 9 ? 3 : 1); g++) f.link(f.add('guard', a === 9 ? `requireLate${s}_${g}` : `requireAction${s}_${a}`), at, 'guards');
      for (let k = 0; k < 35; k++) f.link(at, f.add('function', `tail${s}_${a}_${k}`));
    }
  }
  return { ...f, screens, routes };
}

/** A page entry with no own operations bypasses replanning. Explicit render depth matches a flow's plain walk. */
export function plainReservationWalk(f: ReturnType<typeof reservationFixture>) {
  const nodes = f.nodes.map(n => n.id === f.flow ? { ...n, kind: 'page' as const } : n);
  return journey(buildIndex(nodes, f.edges), f.flow, { renderDepth: 3 });
}

export function screenGates(j: ReturnType<typeof journey>) {
  const result = new Map<string, Set<string>>();
  let screen = j.entryId;
  for (const step of j.steps) {
    if (step.depth === 1) screen = step.nodeId;
    if (step.setup || step.deferred || step.switchedOff || step.planned) continue;
    const gates = result.get(screen) ?? new Set<string>();
    for (const g of step.gates) if (!g.config && !g.planned) gates.add(g.id);
    result.set(screen, gates);
  }
  return result;
}

/** The generated benchmark shape: early actions, 1,500 UI helpers, late actions and shared server code. */
export function generatedReservationFixture() {
  const f = fairFixture(0);
  f.edges.splice(0);
  const screens: string[] = [], routes: string[] = [];
  const shared = f.add('function', 'sharedChecks');
  for (let i = 0; i < 8; i++) f.link(shared, f.add('function', `sharedPart${i}`));
  f.link(shared, shared);
  for (let s = 0; s < 6; s++) {
    const ops = Array.from({length:11}, (_,a) => `action${s}_${a}`), screen = f.screen(`Screen${s}`,ops), ui = f.add('component',`Screen${s}View`);
    screens.push(screen); f.link(f.flow,screen,'renders',s); f.link(screen,ui,'renders');
    const action = (a: number, line:number) => {
      const client=f.add('function',`act${s}_${a}`), route=f.route(ops[a]!), handler=f.add('function',`handle${s}_${a}`), guard=f.add('guard',`require${s}_${a}`);
      routes.push(route); f.link(ui,client,'calls',line); f.link(client,route,'http'); f.link(route,handler); f.link(handler,shared);
      f.link(handler,f.add('table',`orders${s}_${a}`),'writes'); f.link(guard,handler,'guards'); f.link(guard,route,'guards',0,{via:'handler',handler});
    };
    for (let a=0;a<5;a++) action(a,a);
    for (let i=0;i<1500;i++) f.link(ui,f.add('function',`noise${s}_${i}`),'calls',i+100);
    for (let a=5;a<11;a++) action(a,a+2000);
  }
  return {...f,screens,routes};
}
