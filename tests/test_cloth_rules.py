"""WDBF Cloth Rules 2026 on the World Champions Cloth court (Mixed Cloth), Playwright WebKit. Run: python3 tests/test_cloth_rules.py [--shots DIR] [--sets N]
Rulebook: ~/work/worlds-dodgeball-20261205/src/*WDBF-Cloth-Rules-2026.txt. Audit: ~/work/worlds-boss-rush-20261205/CLOTH-AUDIT.md.
 1. lines (1.1, 1.3.1, 1.3.4, 1.3.5): 18 x 9 m court, attack lines 5.5 m and neutral zone lines 2 m from center, drawn in one color that is not the
    boundary color, the neutral zone tinted; Foam keeps its 3 m activation lines and no neutral zone
 2. where a player may be (1.4.2, 26.3, 26.4): standing in the neutral zone, across the center line, is legal; touching the opponent's neutral zone
    line is out, with the friendly call; a walk at the line is held there (teeter), as at the Sin City center line
 3. throws (1.4.2, 28.6.2, 13.11.1): a throw from inside the neutral zone is a legal live throw; nobody can throw from the opponent's territory
    (they are out first); a rushed ball not yet behind the 5.5 m attack line is a dead ball
 4. balls (9.9.4, 18.2, 30.2, 31.13): a ball in the neutral zone can be picked up by either team and counts for the closer team; the ball crew puts
    a ball back behind the attack line
 5. reset (9.9.5, 9.10.1 to 9.10.3): one foot on the back line, neutral zone balls stay where they were, the other balls gathered on each half; when
    the first player crosses an attack line, anyone still on the back line is out (and nobody who stepped in is)
 6. AI across N simulated sets (bots both sides): every release is by a live player standing legally (never past the opponent's neutral zone
    line), every rushed ball thrown only after it crossed the attack line, no dead balls
With --shots DIR: WebKit 844x390 and 390x844 shots of the Cloth court (Game and Broadcast), a neutral zone line call and a reset."""
import functools, json, sys, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
SHOTS = Path(sys.argv[sys.argv.index('--shots') + 1]) if '--shots' in sys.argv else None
NSETS = int(sys.argv[sys.argv.index('--sets') + 1]) if '--sets' in sys.argv else 6
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://127.0.0.1:{srv.server_port}/'

# to play (no clocks running while staging); AI idle so nothing moves unless the test moves it
SETUP = r"""(div) => {
  const g = FBGame._game(); if (g.raf) cancelAnimationFrame(g.raf); window.requestAnimationFrame = () => 0; g.opts.facts = false;
  FBGame.worlds(div); g.wcStartMatch();
  for (let i = 0; i < 6000 && !(g.phase === 'play'); i++) { if (g.phase === 'brief') g.briefGo = true; if (g.phase === 'handshake') g.finishHandshake(); g.tick(); }
  g.endRush(); g.camSet('game', true); if (g._wcxRS) g._wcxRS.remove(); document.querySelectorAll('.wcx-rush').forEach(e => e.remove());   // the timed rush sting would cover the shots
  const idle = () => ({ mx: 0, mz: 0, dash: 0, holdRun: false, throw: false, catch: false, catchHeld: false, jump: false, pass: false });
  window.__idle = idle; window.__ai0 = g.aiIntent; window.__ui0 = g.userIntent;
  g.aiIntent = idle; window.__in = idle(); g.userIntent = () => { const e = g.edge || {}; g.edge = {}; return Object.assign({}, window.__in, { throw: !!e.throw || window.__in.throw }); };
  g.wcBurden = () => {};
  g.wcClockTick0 = g.wcClockTick;
  return JSON.stringify({ phase: g.phase, fmt: FBGame.wc().fmt, court: FBGame.court });
}"""

LINES = r"""() => {
  const g = FBGame._game(), cv = g.courtTex.image, c = cv.getContext('2d');
  const P = 80, X = (x) => Math.round((x + 13) * P), Z = (z) => Math.round((z + 7.5) * P);
  const px = (x, z) => { const d = c.getImageData(X(x), Z(z), 1, 1).data; return [d[0], d[1], d[2]]; };
  const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= (tol || 6));
  const L = hex('#38c8ff'), W = hex('#fbf6ee'), zz = 3.2;
  return JSON.stringify({ atk: FBGame.court.ATK, hx: FBGame.court.HX, width: FBGame.court.width, nz: FBGame.wc().fmt === 'cloth' ? g.clothNZ() : 0,
    atkL: near(px(-5.5, zz), L), atkR: near(px(5.5, zz), L), nzL: near(px(-2, zz), L), nzR: near(px(2, zz), L),
    boundary: near(px(-9, zz), W), side: near(px(-7, -4.5), W), center: near(px(0, zz), W, 40), notLineAt1: !near(px(-1, zz), L) && !near(px(-1, zz), W),
    tint: px(-1, zz), outside: px(-3.5, zz), foamLine: near(px(-3, zz), L) });
}"""

def stage_js(body):
    return r"""() => { const g = FBGame._game(), u = g.user, foes = g.inPlayers(1), mates = g.inPlayers(0).filter(a => a !== u);
  const place = (a, x, z, yaw) => { a.x = x; a.z = z; a.vx = a.vz = a.vh = 0; a.h = 0; a.oob = 0; a.set('idle'); a.yaw = yaw == null ? (a.team === 0 ? Math.PI / 2 : -Math.PI / 2) : yaw; };
  const loose = (b, x, z) => { if (b.holder) g.unhold(b); Object.assign(b, { state: 'loose', live: false, cleared: true, team: -1, thrower: null, vx: 0, vz: 0, vh: 0, h: 0.1, x, z, pop: null, pending: null, restF: 0 }); };
  window.__in = window.__idle(); g.qa.length = 0; g._wcBrushUntil = 0; g._wcBrushQ = [];   // real-time callout queue: clear it so the call shows in the shot
""" + body + "}"

POSITION = stage_js(r"""
  const r = {};
  g.balls.forEach((b, i) => loose(b, -7.5, -3 + i * 1.5));
  mates.forEach((m, i) => place(m, -7, -3 + i * 1.5)); foes.forEach((f, i) => place(f, 7, -3 + i * 1.5));
  // (a) standing across the center line inside the neutral zone is legal
  place(u, 1.2, 0.3); for (let i = 0; i < 20; i++) g.tick(); r.inNZacross = u.role === 'in';
  // (b) walk toward their neutral zone line slowly: held at the line, never past it
  place(u, 1.2, 0.3); window.__in = Object.assign(window.__idle(), { mx: 0.25 }); for (let i = 0; i < 90; i++) g.tick();
  r.heldAt = +u.x.toFixed(3); r.heldIn = u.role === 'in'; window.__in = window.__idle();
  // (c) grounded on their neutral zone line: out, with the call
  place(u, 1.96, 0.3); const pops = []; const p0 = g.popBrush; g.popBrush = function (t, s) { pops.push(String(t) + ' / ' + s); return p0.apply(this, arguments); };
  g.tick(); r.onLineOut = u.role !== 'in'; r.call = pops.filter(t => /NEUTRAL ZONE LINE/.test(t)); r.qa = g.qa.filter(e => e.ev === 'nzLine').length; g.popBrush = p0;
  g.render(); return JSON.stringify(r);
""")

THROWS = stage_js(r"""
  const r = {};
  // bring the user back in for the throw tests
  if (u.role !== 'in') { g.queue[0] = g.queue[0].filter(a => a !== u); u.role = 'in'; u.active = true; u.root.visible = true; }
  g.balls.forEach((b, i) => loose(b, -7.5, -3 + i * 1.5));
  mates.forEach((m, i) => place(m, -7, -3 + i * 1.5)); foes.forEach((f, i) => place(f, 7, -3 + i * 1.5));
  // (a) a throw from inside the neutral zone (just past center) is a legal, live throw (1.4.2; 28.6.2 names the neutral zone as a place for valid plays)
  place(u, 0.8, 0); g.give(u, g.balls[0]); g.balls[0].cleared = true; const B = g.balls[0];
  g.edge = { throw: true }; let i = 0; for (; i < 80 && B.state !== 'flight'; i++) g.tick();
  r.nzThrow = B.state === 'flight' && B.type !== 'pass'; r.nzThrowStillIn = u.role === 'in'; r.fromX = +u.x.toFixed(2);
  for (let j = 0; j < 120; j++) g.tick();
  // (b) a rushed ball not yet carried behind the 5.5 m attack line is a dead ball (13.11.1)
  if (u.role !== 'in') { g.queue[0] = g.queue[0].filter(a => a !== u); u.role = 'in'; u.root.visible = true; }
  place(u, -4.0, 0); const R = g.balls[1]; loose(R, u.x, u.z); g.give(u, R); R.cleared = false; g.tick(); r.uncleared = R.cleared === false;
  g.edge = { throw: true }; for (let j = 0; j < 80 && R.state === 'held'; j++) g.tick(); r.deadBall = R.state === 'loose' && !R.live;
  // (c) carried behind the attack line it clears
  place(u, -6.0, 0); const R2 = g.balls[2]; loose(R2, u.x, u.z); g.give(u, R2); R2.cleared = false; g.tick(); r.clearsBehind = R2.cleared === true;
  // (d) a player past the opponent's neutral zone line is out before any throw: never a throw from their territory
  for (let j = 0; j < 30; j++) g.tick(); place(u, 2.4, 0); if (!u.held) g.give(u, g.balls[3]); g.balls[3].cleared = true; const T = u.held;
  g.edge = { throw: true }; for (let j = 0; j < 40; j++) g.tick(); r.noThrowFromTheirs = u.role !== 'in' && !(T.state === 'flight' && T.thrower === u && T.live);
  return JSON.stringify(r);
""")

BALLS = stage_js(r"""
  const r = {};
  mates.forEach((m, i) => place(m, -7, -3 + i * 1.5)); foes.forEach((f, i) => place(f, 7, -3 + i * 1.5));
  const m0 = mates[0], f0 = foes[0];
  g.balls.forEach((b, i) => loose(b, -8, -3 + i * 1.5));
  // (a) a ball in the opponent's half of the neutral zone: our player may pick it up (30.2: no team possesses it)
  place(m0, 0.9, 1.0); loose(g.balls[0], 1.2, 1.0); for (let i = 0; i < 4; i++) g.tick(); r.pickAcross = g.balls[0].holder === m0;
  // (b) a ball in their fair territory: not ours to take even within reach
  place(m0, 1.75, -1.0); loose(g.balls[1], 2.4, -1.0); for (let i = 0; i < 4; i++) g.tick(); r.noPickTheirs = g.balls[1].holder !== m0;
  place(m0, -7, -3);
  // (c) 18.2: a ball resting in the neutral zone counts for the closer team
  loose(g.balls[2], 1.0, 3.0); place(f0, 1.6, 3.0); r.closer = g.nzCloser(g.balls[2]);
  // (d) 31.13: a ball out of the side line in the neutral zone comes back behind the team's attack line
  loose(g.balls[3], 1.0, 5.2); g.shag(g.balls[3]); r.shagX = +g.balls[3].x.toFixed(2);
  // (e) no nudge: a ball at rest on the center line stays (it is open to either side)
  foes.forEach((f, i) => place(f, 7, -3 + i * 1.5)); loose(g.balls[4], 0, -2.0); for (let i = 0; i < 120; i++) g.tick(); r.centerStays = Math.abs(g.balls[4].x) < 0.05 && g.balls[4].state === 'loose';
  return JSON.stringify(r);
""")

RESET = r"""(stepIn) => {
  const g = FBGame._game(), u = g.user;
  g.aiIntent = window.__ai0;   // the AI plays the reset for real
  window.__in = window.__idle(); g.qa.length = 0;
  const loose = (b, x, z) => { if (b.holder) g.unhold(b); Object.assign(b, { state: 'loose', live: false, cleared: true, team: -1, thrower: null, vx: 0, vz: 0, vh: 0, h: 0.1, x, z, pop: null, pending: null, restF: 0 }); };
  if (u.role !== 'in') { g.queue[0] = g.queue[0].filter(a => a !== u); u.role = 'in'; u.root.visible = true; }
  g.phase = 'play'; g.rushT = 999;
  loose(g.balls[0], -1.2, 1.5); loose(g.balls[1], 0.6, -2.5);   // two in the neutral zone (9.9.4: they stay)
  loose(g.balls[2], -6.5, 0); loose(g.balls[3], 7.0, 2.0); loose(g.balls[4], 4.0, -1.0);   // three in fair territory (9.10.3: gathered)
  // the suspension: your time out mid-play, then resume
  g.timeoutUsed = false; g.pause(); const susp = !!g.wcSusp, card = (g.$.card.querySelector('.fbg-to') || {}).textContent || ''; g.resume();
  const r = { susp, card, phase: g.phase, kind: g.wcResume, nzStay: [g.balls[0], g.balls[1]].map(b => [+b.x.toFixed(2), +b.z.toFixed(2)]),
    gathered: [g.balls[2], g.balls[3], g.balls[4]].map(b => +(b.x).toFixed(2)), onBack: g.inPlayers(0).concat(g.inPlayers(1)).every(a => a.onBack && Math.abs(a.x) > 8.6) };
  for (let i = 0; i < 60 && g.phase === 'lineup'; i++) g.tick();   // RESET called, everyone on the back line (screenshot here)
  window.__r = r; return JSON.stringify(r);
}"""

RESET2 = r"""(stepIn) => {
  const g = FBGame._game(), u = g.user, r = window.__r;
  for (let i = 0; i < 60 && g.phase === 'lineup'; i++) g.tick();
  g._wcBrushUntil = 0; g._wcBrushQ = [];
  r.play = g.phase === 'play' && g.wcResetWatch; r.rushOff = g.rushT >= FBGame.rules.rushF;
  if (stepIn) window.__in = Object.assign(window.__idle(), { mx: u.side < 0 ? 0.6 : -0.6 });
  let f = 0; for (; f < 600 && g.wcResetWatch; f++) { g.tick(); if (f === 30) window.__in = window.__idle(); }
  r.crossAfter = f; r.userOut = u.role !== 'in'; const ev = g.qa.find(e => e.ev === 'resetCross'); r.late = ev ? ev.late : null;
  g.aiIntent = window.__idle;
  return JSON.stringify(r);
}"""

AISIM = r"""(n) => {
  const g = FBGame._game(); if (g.raf) cancelAnimationFrame(g.raf); window.requestAnimationFrame = () => 0; g.opts.facts = false;
  delete g.aiIntent; delete g.userIntent; delete g.wcBurden;   // the real AI, input and Advantage clock (SETUP staged them)
  const bad = [], st = { throws: 0, nzThrows: 0, sets: 0, dead: 0, nzOuts: 0, resets: 0, maxIntoNZ: 9 };
  const rel0 = g.release; g.release = function (a) {
    const B = a.held, pass = !!a.passing, x = a.x * a.side, cleared = B && B.cleared, inn = a.role === 'in', gr = a.h <= 0.001;
    const r = rel0.apply(this, arguments);
    if (B && !pass && B.type !== 'pass') {
      st.throws++; if (x < 2) st.nzThrows++; st.maxIntoNZ = Math.min(st.maxIntoNZ, x);
      if (!inn || (gr && x < -1.95) || x < -3.5) bad.push({ why: 'position', x: +x.toFixed(2), inn, h: +a.h.toFixed(2) });
      if (!cleared) { bad.push({ why: 'uncleared', x: +x.toFixed(2) }); st.dead++; }
    }
    return r;
  };
  const el0 = g.eliminate; g.eliminate = function (a, why) { if (a.role === 'in' && why === 'line' && WC_IS_CLOTH()) st.nzOuts++; return el0.apply(this, arguments); };
  function WC_IS_CLOTH() { return FBGame.wc().fmt === 'cloth'; }
  const go0 = g.gameOver; g.gameOver = function () { if (g.phase === 'play') st.sets++; return go0.apply(this, arguments); };
  const sd0 = g.wcSetDraw; g.wcSetDraw = function () { st.sets++; return sd0.apply(this, arguments); };
  for (let m = 0; m < 6 && st.sets < n; m++) {
    FBGame.worlds(m % 2 ? 'xc' : 'mc'); g.simAll = true; g.wcStartMatch();
    for (let f = 0; f < 60 * 60 * 14 && g.phase !== 'result' && st.sets < n; f++) {
      if (g.phase === 'brief') g.briefGo = true; if (g.phase === 'handshake') g.finishHandshake();
      if (f === 60 * 40 && g.phase === 'play') { g.clothSuspend(); if (g.clothReset()) st.resets++; }   // one mid-play reset per match, bots on both sides
      g.tick();
    }
    if (g.phase === 'result') { try { g.showTitle(); } catch (e) { } }
  }
  g.simAll = false;
  return JSON.stringify({ st, bad: bad.slice(0, 10), nbad: bad.length });
}"""

FOAM = r"""() => { FBGame.worlds('mf'); const g = FBGame._game(); g.wcStartMatch(); return JSON.stringify({ atk: FBGame.court.ATK, nz: g.clothNZ() }); }"""
SIN = r"""() => { const g = FBGame._game(); g.wcExit && g.wcExit(); return JSON.stringify({ atk: FBGame.court.ATK, nz: g.clothNZ() }); }"""

fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  {info}' if info else ''))
    if not ok: fails.append(name)

def shot(pg, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True); pg.evaluate("() => { FBGame._game().render(); document.querySelectorAll('.wcx-rush').forEach(e => e.remove()); }"); pg.wait_for_timeout(350); pg.screenshot(path=str(SHOTS / name))

with sync_playwright() as p:
    br = p.webkit.launch()
    for vw, vh, tag in ((844, 390, 'landscape'), (390, 844, 'portrait')):
        pg = br.new_page(viewport={'width': vw, 'height': vh}, has_touch=True)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.add_init_script("localStorage.setItem('fbg-edition','mobile'); localStorage.setItem('fbg-ftue','done'); sessionStorage.setItem('fbg-tall','1')")
        pg.goto(B + 'worlds/', wait_until='commit', timeout=180000)
        pg.wait_for_function('window.FBGame && FBGame._game() && FBGame._game().phase === "title"', timeout=180000)
        s = json.loads(pg.evaluate(SETUP, 'mc'))
        if tag == 'landscape':
            L = json.loads(pg.evaluate(LINES))
            check('court 18 x 9 m, attack 5.5 m, neutral zone line 2 m (1.1, 1.3.4, 1.3.5)', L['atk'] == 5.5 and L['hx'] == 9 and L['width'] == 9 and abs(L['nz'] - 1.85) < 1e-6, L)
            check('Cloth attack + neutral zone lines drawn in the Cloth line color, both halves (1.3.1)', L['atkL'] and L['atkR'] and L['nzL'] and L['nzR'], L)
            check('boundary lines keep the boundary color (1.3.1 note)', L['boundary'] and L['side'], L)
            check('neutral zone tinted, not a line (1.4.2)', L['notLineAt1'] and L['tint'] != L['outside'], L)
        shot(pg, f'cloth-court-game-{vw}x{vh}.png')
        pg.evaluate("() => { const g = FBGame._game(); g.camSet('broadcast', true); for (let i = 0; i < 3; i++) g.tick(); }")
        shot(pg, f'cloth-court-broadcast-{vw}x{vh}.png')
        pg.evaluate("() => { const g = FBGame._game(); g.camSet('game', true); }")
        if tag == 'landscape':
            P = json.loads(pg.evaluate(POSITION))
            check('standing in the neutral zone past center is legal (1.4.2)', P['inNZacross'], P)
            check('a walk is held at their neutral zone line, not past it (26.4)', P['heldIn'] and 1.6 < P['heldAt'] <= 1.80, P)
            check('touching their neutral zone line: out, with the call (26.4)', P['onLineOut'] and P['qa'] == 1 and P['call'], P)
        else:
            pg.evaluate(POSITION)
        shot(pg, f'cloth-violation-{vw}x{vh}.png')
        if tag == 'landscape':
            T = json.loads(pg.evaluate(THROWS))
            check('a throw from inside the neutral zone is a legal live throw (1.4.2, 28.6.2)', T['nzThrow'] and T['nzThrowStillIn'] and T['fromX'] > 0, T)
            check('a rushed ball before the attack line is a dead ball; behind it, it clears (13.11.1)', T['uncleared'] and T['deadBall'] and T['clearsBehind'], T)
            check('no throw from the opponent territory: out first (26.3)', T['noThrowFromTheirs'], T)
            Bl = json.loads(pg.evaluate(BALLS))
            check('a neutral zone ball across center can be picked up (30.2)', Bl['pickAcross'], Bl)
            check('a ball in their fair territory cannot (possession, 30.2)', Bl['noPickTheirs'], Bl)
            check('a neutral zone ball counts for the closer team (18.2)', Bl['closer'] == 1, Bl)
            check('the ball crew returns behind the attack line (31.13)', Bl['shagX'] >= 6.0, Bl)
            check('a ball resting on the center line stays there (no nudge)', Bl['centerStays'], Bl)
        pg.evaluate(RESET, False); shot(pg, f'cloth-reset-{vw}x{vh}.png')
        R = json.loads(pg.evaluate(RESET2, False))
        if tag == 'landscape':
            check('your time out mid-play suspends play; resume is a reset (9.9.5)', R['susp'] and R['kind'] == 'reset' and 'reset' in R['card'], R)
            check('reset: everyone with a foot on the back line (9.10.1)', R['onBack'], R)
            check('reset: neutral zone balls stay put (9.9.4)', R['nzStay'] == [[-1.2, 1.5], [0.6, -2.5]], R)
            check('reset: the other balls gathered on each half (9.10.3)', R['gathered'][0] < -6 and R['gathered'][1] > 6 and R['gathered'][2] > 6, R)
            check('reset: no Opening Rush; first attack-line crossing calls a player still on the back line out (9.10.2)', R['play'] and R['rushOff'] and R['userOut'] and R['late'] == 1, R)
        shot(pg, f'cloth-reset-call-{vw}x{vh}.png')
        if tag == 'landscape':
            pg.evaluate(RESET, True); R2 = json.loads(pg.evaluate(RESET2, True))
            check('reset: a player who stepped in is not called out', not R2['userOut'] and R2['late'] == 0, R2)
            A = json.loads(pg.evaluate(AISIM, NSETS))
            st = A['st']
            check(f'AI never throws illegally across {st["sets"]} simulated Cloth sets ({st["throws"]} throws, {st["nzThrows"]} from the neutral zone, {st["resets"]} resets)', A['nbad'] == 0 and st['sets'] >= NSETS and st['throws'] > 50, A)
            F = json.loads(pg.evaluate(FOAM))
            check('Foam untouched: 3 m activation, no neutral zone', F['atk'] == 3 and F['nz'] == 0, F)
            S = json.loads(pg.evaluate(SIN))
            check('Sin City untouched: 3 m attack line, no neutral zone', S['atk'] == 3 and S['nz'] == 0, S)
        check(f'no page errors {tag}', not errs, errs[:3])
        pg.close()
    br.close()
srv.shutdown()
print('FAIL' if fails else 'ALL PASS', len(fails))
sys.exit(1 if fails else 0)
