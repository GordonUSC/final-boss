"""GAZE regressions (Gordon 12/6: "the heads should not pass through their own bodies to look at things"), Playwright WebKit.
Run: python3 tests/test_gaze.py
In World Champions (worlds/, Mixed Foam, so both builds) and Sin City (play/), for every player on court, at 48 look targets all around
(every 30 degrees, low, chest and high), after the gaze settles:
 1. the head's yaw relative to the torso stays within the neck limit (GAZE.neck, about 38 degrees) and its pitch within +0.25 / -0.3 plus the pose
 2. the head never turns alone past the shoulder line: a look past about 35 degrees moves the torso (and the feet when the hands are free)
 3. collision sanity: no head, hair or ear vertex sits inside the shoulder caps or below the shoulder line beside the neck,
    beyond what the same player already has at rest (the rest pose is the baseline)
 4. the gaze is eased: a 90 degree change of target reaches half way in 9 to 44 frames (no snapping, no sluggish drift)"""
import functools, json, sys, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://127.0.0.1:{srv.server_port}/'

RUN = r"""(mode) => {
  const g = FBGame._game(); if (g.raf) cancelAnimationFrame(g.raf); window.requestAnimationFrame = () => 0; g.opts.facts = false;
  if (mode === 'wc') { FBGame.worlds('mf'); g.wcStartMatch(); } else g.start();
  for (let i = 0; i < 6000 && !(g.phase === 'play'); i++) { if (g.phase === 'brief') g.briefGo = true; if (g.phase === 'rps' && g.rpsPick == null) g.rpsPick = 0; g.tick(); }
  for (let i = 0; i < 30; i++) g.tick();
  const T3 = g.camera.position.constructor, M4 = g.camera.matrixWorld.constructor;
  const A = g.all.filter(a => a.active && a.role === 'in');
  const out = { n: 0, maxYaw: 0, maxPitchG: 0, headAloneMax: 0, intr: [], worst: 0, ease: 99, limit: null };
  const neck = 0.66;
  // shoulder caps and head vertices in torso space
  const headMeshes = (a) => { const L = []; a.headG.traverse(o => { if (o.isMesh) L.push(o); }); return L; };
  const caps = (a) => {
    const m = a.torso.children.find(o => o.isMesh); const P = m.geometry.attributes.position; const S = [[], []];
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i); if (y > 0.42 && y < 0.7 && Math.abs(x) > 0.2) S[x > 0 ? 1 : 0].push([x, y, P.getZ(i)]); }
    return S.map(L => { if (!L.length) return null; const c = [0, 1, 2].map(k => L.reduce((s, p) => s + p[k], 0) / L.length); let r = 0; for (const p of L) r += Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]); return { c, r: 0.85 * r / L.length }; });
  };
  const intrusion = (a, C) => {
    a.root.updateMatrixWorld(true); const inv = new M4().copy(a.torso.matrixWorld).invert(); let n = 0; const v = new T3();
    for (const m of headMeshes(a)) { const P = m.geometry.attributes.position; const M = new M4().multiplyMatrices(inv, m.matrixWorld);
      for (let i = 0; i < P.count; i += 2) { v.set(P.getX(i), P.getY(i), P.getZ(i)).applyMatrix4(M);
        for (const c of C) if (c && Math.hypot(v.x - c.c[0], v.y - c.c[1], v.z - c.c[2]) < c.r) n++;
        if (v.y < 0.5 && Math.hypot(v.x, v.z) > 0.16 && Math.abs(v.x) < 0.42 && v.z > -0.2) n++; } }
    return n;
  };
  const pick0 = g.gazePick.bind(g);
  for (const a of A) {
    const C = caps(a);
    // rest baseline: no look
    a.gzP = null; a.gzB = null; g.gazePick = () => {}; a.held = a.held || null;
    a.set('idle'); a.gzY = a.gzPt = a.gzVY = a.gzVP = a.gzF = a.gzT = a.gzH = 0;
    for (let f = 0; f < 4; f++) { g.frame++; g.place(a); }
    const rest = intrusion(a, C);
    let worst = 0;
    for (let k = 0; k < 12; k++) for (const hy of [0.3, 1.3, 2.6]) {
      const ang = a.yaw + k * Math.PI / 6;
      g.gazePick = (b) => { if (b === a) { b.gzB = null; b.gzP = { x: a.x + Math.sin(ang) * 4, y: hy, z: a.z + Math.cos(ang) * 4 }; b.gzWhy = 'test'; } };
      a.set('idle'); g.gazePick(a);
      for (let f = 0; f < 150; f++) { g.frame = (g.frame + 1) % 100000; if (((g.frame + a.gzSeed * 7) % (240 + (a.gzSeed % 180))) < 36) g.frame += 36; g.place(a); }
      out.n++;
      const hy_ = a.headG.rotation.y, hx = a.headG.rotation.x, pose = -a.pose.head * 0.6 - a.pose.lean * 0.3;
      out.maxYaw = Math.max(out.maxYaw, Math.abs(hy_)); out.maxPitchG = Math.max(out.maxPitchG, Math.abs(hx - pose) > 0 ? (hx - pose) : 0, -(hx - pose));
      // head alone: the share of a large look carried by the neck when the look is past 1 rad
      if (Math.abs(a.gzY) > 1.0) out.headAloneMax = Math.max(out.headAloneMax, Math.abs(a.gzH) / Math.abs(a.gzY));
      const n = intrusion(a, C) - rest; worst = Math.max(worst, n);
      if (n > 6) out.intr.push([a.num || a.key, mode, k * 30, hy, n]);
    }
    out.worst = Math.max(out.worst, worst);
  }
  // easing: from straight ahead to a target 90 degrees to the side
  { const a = A[0]; g.gazePick = (b) => { if (b === a) { b.gzB = null; b.gzP = { x: a.x + Math.sin(a.yaw + 1.57) * 4, y: 1.4, z: a.z + Math.cos(a.yaw + 1.57) * 4 }; b.gzWhy = 'test'; } };
    a.set('idle'); a.gzY = a.gzVY = 0; let f = 0; const half = 0.5 * Math.min(1.57, 0.6 + 0.45 + 0.6);
    g.frame = 1000; for (; f < 120 && Math.abs(a.gzY) < half; f++) { g.frame++; if (((g.frame + a.gzSeed * 7) % (240 + (a.gzSeed % 180))) < 36) g.frame += 36; g.place(a); } out.ease = f; }
  g.gazePick = pick0;
  return JSON.stringify(out);
}"""

fails = []
def check(ok, what):
    if not ok: fails.append(what)
with sync_playwright() as p:
    b = p.webkit.launch()
    for mode, path in (('wc', 'worlds/'), ('sin', 'play/')):
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True)
        ctx.add_init_script("try{localStorage.setItem('fbg-edition','mobile');localStorage.setItem('fbg-ftue','done');sessionStorage.setItem('fbg-tall','1');sessionStorage.setItem('fbg-tut-catch','1');sessionStorage.setItem('fbg-tut-throw','1');sessionStorage.setItem('fbg-tut-dash','1');}catch(e){}")
        pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(B + path); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game() && FBGame._game().phase === "title"', timeout=90000)
        r = json.loads(pg.evaluate(RUN, mode))
        print(mode, json.dumps({k: v for k, v in r.items() if k != 'intr'}), 'intrusions:', r['intr'][:6])
        check(r['n'] >= 200, f'{mode}: only {r["n"]} poses sampled')
        check(r['maxYaw'] <= 0.661, f'{mode}: head yaw relative to torso {r["maxYaw"]:.3f} rad > 0.66')
        check(r['maxPitchG'] <= 0.301, f'{mode}: gaze pitch {r["maxPitchG"]:.3f} rad > 0.3')
        check(r['headAloneMax'] <= 0.62, f'{mode}: the head carries {r["headAloneMax"]:.2f} of a large look (torso and feet should take the rest)')
        check(not r['intr'], f'{mode}: head intersects shoulders/torso {r["intr"][:4]}')
        check(8 < r['ease'] < 45, f'{mode}: gaze half way in {r["ease"]} frames (want 9 to 44: eased, not sluggish)')
        check(not errs, f'{mode}: errors {errs[:2]}')
        ctx.close()
    b.close()
print('FAIL:\n ' + '\n '.join(fails) if fails else 'PASS gaze: neck limits, torso and feet share, no head-torso intersection, eased')
sys.exit(1 if fails else 0)
