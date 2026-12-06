"""TWO BALLS regressions (Gordon 12/6; WDBF Foam 19.1, Cloth 20.1), Playwright WebKit. Run: python3 tests/test_twoball.py [--shots DIR]
In Sin City (play/) and World Champions (worlds/, Mixed Foam), for the player you control:
 1. no second pickup while the side's balls do not outnumber its live players; a second pickup once they do (off hand, x2 badge on YOU)
 2. a throw releases one ball; the second stays in hand and goes on the next THROW tap after the recovery
 3. with two balls the timed block window is 3 frames longer (DOUBLE BLOCK), both balls stay in hand
 4. No-Blocking (World Champions): a held pair does not protect; the holder is out and both balls drop
 5. Cloth 18.9 / Play-N: a two-ball holder out before an attempt counts as two balls thrown
With --shots DIR: screenshots at 390x844 and 844x390 of the hold, the second throw and the two-ball block (Broadcast), plus the hold in Game."""
import functools, json, sys, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
SHOTS = Path(sys.argv[sys.argv.index('--shots') + 1]) if '--shots' in sys.argv else None
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://127.0.0.1:{srv.server_port}/'

SETUP = r"""(mode) => {
  const g = FBGame._game(); if (g.raf) cancelAnimationFrame(g.raf); window.requestAnimationFrame = () => 0; g.opts.facts = false;
  if (mode === 'wc') { FBGame.worlds('mf'); g.wcStartMatch(); } else g.start();
  for (let i = 0; i < 6000 && !(g.phase === 'play'); i++) { if (g.phase === 'brief') g.briefGo = true; if (g.phase === 'rps' && g.rpsPick == null) g.rpsPick = 0; g.tick(); }
  g.endRush(); g.camSet('broadcast', true);
  const idle = () => ({ mx: 0, mz: 0, dash: 0, holdRun: false, throw: false, catch: false, catchHeld: false, jump: false, pass: false });
  g.aiIntent = idle; g.userIntent = () => { const e = g.edge || {}; g.edge = {}; return Object.assign(idle(), { throw: !!e.throw }); };
  g.wcBurden = () => {}; g.rules0 = g.rules; g.rules = () => {};   // no clocks or counts while staging
  const u = g.user, T = window.__tb = { g, u };
  // three live players a side: the rest of each team walks off
  for (const t of [0, 1]) { const keep = t === 0 ? [u] : []; for (const a of g.inPlayers(t)) { if (keep.length < 3 && !keep.includes(a)) keep.push(a); } for (const a of g.inPlayers(t)) if (!keep.includes(a)) g.eliminate(a, 'line'); }
  for (let i = 0; i < 600; i++) g.tick();
  const mates = g.inPlayers(0).filter(a => a !== u), foes = g.inPlayers(1);
  const place = (a, x, z, yaw) => { a.x = x; a.z = z; a.vx = a.vz = 0; a.set('idle'); a.yaw = yaw; };
  place(u, -4.2, 0.2, Math.PI / 2); place(mates[0], -6.8, -3.0, Math.PI / 2); place(mates[1], -6.8, 3.2, Math.PI / 2);
  foes.forEach((f, i) => place(f, 5.5, -3 + i * 3, -Math.PI / 2));
  for (const b of g.balls) { if (b.holder) g.unhold(b); Object.assign(b, { state: 'loose', live: false, cleared: true, team: -1, thrower: null, vx: 0, vz: 0, vh: 0, h: 0.1, pop: null, pending: null }); }
  g.balls.forEach((b, i) => { b.x = 7.5 + (i % 2) * 0.6; b.z = -3.5 + i * 1.3; });   // every ball on the far side
  g.give(u, g.balls[0]); g.balls[0].cleared = true;
  const b1 = g.balls[1]; b1.x = u.x + 0.25; b1.z = u.z + 0.1;
  for (let i = 0; i < 8; i++) g.tick();
  T.noPickWhileEven = !u.held2 && g.sideBalls(0) === 2 && g.liveCount(0) === 3;
  // two more balls deep on this side: 4 balls against 3 live players
  g.balls[2].x = -8.6; g.balls[2].z = -4.2; g.balls[3].x = -8.6; g.balls[3].z = 4.2;
  for (let i = 0; i < 30; i++) g.tick();
  g.updateTags();
  return JSON.stringify({ noPickWhileEven: T.noPickWhileEven, picked: u.held2 === b1, sideBalls: g.sideBalls(0), live: g.liveCount(0), x2: !!(u.tagX2 && !u.tagX2.hidden), mates: mates.map(m => !!m.held2) });
}"""

THROW1 = r"""() => {
  const { g, u } = window.__tb, b0 = u.held, b1 = u.held2;
  g.edge = { throw: true }; let i = 0; for (; i < 60 && u.state !== 'release' && u.state !== 'prel'; i++) g.tick();
  const r = { first: b0.state === 'flight', kept: u.held === b1 && !u.held2 };
  g.edge = { throw: true }; g.tick();   // a tap during the follow-through does nothing
  r.tapDuringRecoverIgnored = u.held === b1;
  for (let j = 0; j < 120 && u.state !== 'idle'; j++) g.tick();
  for (let j = 0; j < 4; j++) g.tick();
  g.updateTags(); r.stillHolding = u.held === b1; r.x2After = !!(u.tagX2 && !u.tagX2.hidden);
  g.edge = { throw: true }; for (let j = 0; j < 60 && u.state !== 'release' && u.state !== 'prel'; j++) g.tick();
  for (let j = 0; j < 2; j++) g.tick();
  r.second = b1.state === 'flight' && !u.held && !u.held2; g.updateTags(); g.render();
  return JSON.stringify(r);
}"""

BLOCK = r"""(win) => {
  const { g, u } = window.__tb, foe = g.inPlayers(1)[0];
  for (let i = 0; i < 90; i++) g.tick();
  for (const b of g.balls) { if (b.holder) g.unhold(b); Object.assign(b, { state: 'loose', live: false, cleared: true, team: -1, thrower: null, vx: 0, vz: 0, vh: 0, h: 0.1, pop: null, pending: null, x: 7.5, z: -3 + b.id }); }
  u.x = -4.2; u.z = 0.2; u.vx = u.vz = 0; u.yaw = Math.PI / 2; u.set('idle'); g.give(u, g.balls[0]); g.give(u, g.balls[1]); g.balls[0].cleared = g.balls[1].cleared = true;
  for (let i = 0; i < 20; i++) g.tick();
  const B = g.balls[2]; Object.assign(B, { state: 'flight', live: true, team: 1, thrower: foe, type: 'normal', power: false, x: u.x + 0.35, z: u.z, h: 1.2, vx: -14, vz: 0, vh: 0, grav: 0, hitSet: new Set(), deflected: false, crossed: true, fromSide: 1 });
  u.set('catchready'); u.catchF = (g.wf || 0) - win;
  const pops = []; const pop0 = g.pop; g.pop = function (a, t, c) { pops.push(t); return pop0.apply(this, arguments); };
  g.contact(u, B); g.pop = pop0;
  const r = { state: u.state, both: !!(u.held && u.held2), deflected: !!B.deflected, pops, outRole: u.role };
  for (let i = 0; i < 3; i++) g.tick(); g.render();
  return JSON.stringify(r);
}"""

NOBLOCK = r"""() => {
  const { g, u } = window.__tb, m = g.inPlayers(0).find(a => a !== u), foe = g.inPlayers(1)[0];
  for (const b of g.balls) { if (b.holder) g.unhold(b); Object.assign(b, { state: 'loose', live: false, team: -1, x: 7.5, z: -3 + b.id, pop: null, pending: null }); }
  m.set('idle'); g.give(m, g.balls[0]); g.give(m, g.balls[1]);
  g.wcPlayN = { team: 0, n: 3, throws: 0 }; g.noBlock = true;
  const B = g.balls[2]; Object.assign(B, { state: 'flight', live: true, team: 1, thrower: foe, type: 'normal', power: false, x: m.x + 0.3, z: m.z, h: 1.0, vx: -14, vz: 0, vh: 0, grav: 0, hitSet: new Set(), deflected: false, crossed: true, fromSide: 1, pop: null });
  m.yaw = Math.PI / 2; m.set('catchready'); m.catchF = g.wf || 0;
  const f0 = g.forcePop; g.forcePop = 0; const mr = Math.random; Math.random = () => 0.99;   // no pop-up save: a plain hit
  g.contact(m, B); Math.random = mr; g.forcePop = f0;
  return JSON.stringify({ out: m.role !== 'in', dropped: g.balls[0].state === 'loose' && g.balls[1].state === 'loose' && !g.balls[0].holder && !g.balls[1].holder, playNThrows: g.wcPlayN ? g.wcPlayN.throws : null });
}"""

fails = []
def check(ok, what):
    if not ok: fails.append(what)
with sync_playwright() as p:
    b = p.webkit.launch()
    for vw, vh in ([(390, 844), (844, 390)] if SHOTS else [(390, 844)]):
        for mode, path in (('sin', 'play/'), ('wc', 'worlds/')):
            for cam in (['broadcast', 'game'] if SHOTS else ['broadcast']):
                ctx = b.new_context(viewport={'width': vw, 'height': vh}, has_touch=True)
                ctx.add_init_script("try{localStorage.setItem('fbg-edition','mobile');sessionStorage.setItem('fbg-tall','1');sessionStorage.setItem('fbg-tut-catch','1');sessionStorage.setItem('fbg-tut-throw','1');sessionStorage.setItem('fbg-tut-dash','1');}catch(e){}")
                pg = ctx.new_page(); errs = []
                pg.on('pageerror', lambda e: errs.append(str(e)))
                pg.goto(B + path); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game() && FBGame._game().phase === "title"', timeout=90000)
                tag = f'{mode}-{cam}-{vw}x{vh}'
                s = json.loads(pg.evaluate(SETUP, mode))
                if cam == 'game': pg.evaluate("() => { const g = FBGame._game(); g.camSet('game', true); for (let i = 0; i < 2; i++) g.tick(); }")
                if SHOTS: pg.wait_for_timeout(4000)   # let the rush banner and pops (real-time CSS) clear before the frame
                pg.evaluate("() => { const g = FBGame._game(); g.updateTags(); g.render(); }")
                check(s['noPickWhileEven'], f'{tag}: picked a second ball while balls <= live players {s}')
                check(s['picked'] and s['sideBalls'] == 4 and s['live'] == 3, f'{tag}: no second pickup at 4 balls vs 3 live {s}')
                check(s['x2'], f'{tag}: x2 badge not shown {s}')
                if SHOTS: pg.screenshot(path=str(SHOTS / f'twoball-{tag}-hold.png'))
                if cam == 'game': ctx.close(); continue
                t = json.loads(pg.evaluate(THROW1))
                for k in ('first', 'kept', 'tapDuringRecoverIgnored', 'stillHolding', 'second'): check(t[k], f'{tag}: throw {k} {t}')
                check(not t['x2After'], f'{tag}: x2 badge stayed after the first throw {t}')
                if SHOTS: pg.screenshot(path=str(SHOTS / f'twoball-{tag}-throw2.png'))
                k = json.loads(pg.evaluate(BLOCK, 14))   # 14 frames: past the one-ball window (12), inside the two-ball window (15)
                check(k['state'] == 'block' and k['both'] and k['deflected'] and 'DOUBLE BLOCK!' in k['pops'] and k['outRole'] == 'in', f'{tag}: two-ball block {k}')
                if SHOTS: pg.screenshot(path=str(SHOTS / f'twoball-{tag}-block.png'))
                if mode == 'wc':
                    n = json.loads(pg.evaluate(NOBLOCK))
                    check(n['out'] and n['dropped'] and n['playNThrows'] == 2, f'{tag}: No-Blocking two-ball holder {n}')
                check(not errs, f'{tag}: page errors {errs[:3]}')
                ctx.close()
    b.close()
srv.shutdown()
print('FAIL' if fails else 'PASS', 'test_twoball'); [print(' -', f) for f in fails]
sys.exit(1 if fails else 0)
