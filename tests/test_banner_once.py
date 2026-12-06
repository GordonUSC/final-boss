"""Every banner fires exactly once (wc14, live QA 12/6: "CATCH! | CIV 15 OUT" and "SET! | USA +1 POINT" logged twice back to back).
Root cause: World Champions' one-banner gate queued a banner and wcBrushDrain then re-entered popBrush, so each queued banner went
through popBrush twice. Run: python3 tests/test_banner_once.py
 1. Mixed Foam World Champions, real-time bot match: hooks popBrush and pop (and watches the DOM); no identical banner text twice within 1 s,
    no identical player pop twice in one frame; a banner that waits its turn (SET!, CATCH!) is announced once and shown once
 2. Sin City, real-time bot match: the same
 3. American English: no nation or team name is followed by ARE / WERE / HAVE in a game.js template; teamIs() is singular for nations"""
import functools, json, re, sys, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
SECS = int(sys.argv[1]) if len(sys.argv) > 1 else 40
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://127.0.0.1:{srv.server_port}/'
fails = []; out = {}
def check(ok, what):
    if not ok: fails.append(what)
HOOK = """() => { const g = FBGame._game(); window.__L = []; const P = Object.getPrototypeOf(g);
  const log = (k, key) => window.__L.push({ k, key, t: performance.now(), f: g.frame });
  const pb = P.popBrush; P.popBrush = function (t, s, ...r) { log('popBrush', t + ' | ' + (s || '')); return pb.call(this, t, s, ...r); };
  const pp = P.pop; P.pop = function (a, t, c, ...r) { if (!/\\btiny\\b/.test(c || '')) log('pop', (a && a.key) + ' | ' + t); return pp.call(this, a, t, c, ...r); };   // the tiny ! reaction tell is per ball, not a banner
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && (n.classList.contains('fbg-brush') || n.classList.contains('wcx'))) log('dom', n.textContent.replace(/\\s+/g, ' ').trim()); }).observe(document.body, { childList: true, subtree: true });
  g.simAll = true; }"""
def doubles(L):
    bad = []; last = {}
    for e in L:
        k = (e['k'], e['key']); t = e['t']
        # a banner (popBrush, or a banner in the DOM) never repeats within 1 s; a player pop (one player blocking two balls is two events)
        # never repeats in the same game frame, which is what a duplicated call path looks like
        if k in last and (t - last[k][0] < 1000 if e['k'] != 'pop' else e['f'] == last[k][1]): bad.append(f"{e['k']}: {e['key']} x2 in {int(t - last[k][0])} ms")
        last[k] = (t, e['f'])
    return bad
def run(pg, label):
    pg.evaluate(HOOK)
    for _ in range(SECS):
        pg.evaluate("() => { const g = FBGame._game(); if (g.phase === 'brief') g.briefGo = true; if (g.phase === 'rps' && g.rpsPick == null) g.rpsPick = 0; return g.phase; }"); pg.wait_for_timeout(1000)
    L = pg.evaluate("() => window.__L"); bad = doubles(L)
    out[label] = {'popBrush': sum(e['k'] == 'popBrush' for e in L), 'pop': sum(e['k'] == 'pop' for e in L), 'dom': sum(e['k'] == 'dom' for e in L), 'doubles': bad}
    check(sum(e['k'] in ('popBrush', 'dom') for e in L) >= 2, f'{label}: too few banners to judge ({len(L)} events)')   # World Champions catch-backs are wcx overlays (DOM), not popBrush
    check(not bad, f'{label}: doubled {bad}')
with sync_playwright() as p:
    b = p.webkit.launch()
    ctx = b.new_context(viewport={'width': 844, 'height': 390}, has_touch=True)
    ctx.add_init_script("try{localStorage.removeItem('fbg-worlds-v1');localStorage.setItem('fbg-ftue','done');sessionStorage.setItem('fbg-tall','1');sessionStorage.setItem('fbg-tut-catch','1');}catch(e){}")
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + 'worlds/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(800)
    pg.tap('.fbg-wc-div[data-div="mf"]'); pg.wait_for_timeout(300); pg.tap('.fbg-wc-go'); pg.wait_for_timeout(200)
    run(pg, 'worlds mixed foam')
    # deterministic: a banner that has to wait its turn (the live SET! case) is still announced and shown exactly once, and a second waiting one is not stranded
    pg.evaluate("() => { window.__L = []; const g = FBGame._game(); g._wcBrushUntil = 0; g.popBrush('PLAY!', 'TEST', '', 0.3, 0.8); g.popBrush('SET!', 'USA +1 POINT', '', 0.3, 0.8); g.popBrush('CATCH!', 'CIV 15 OUT', '', 0.3, 0.8); }")
    pg.wait_for_timeout(3500); Q = pg.evaluate("() => window.__L")
    for key in ['SET! | USA +1 POINT', 'CATCH! | CIV 15 OUT']:
        n_call = sum(e['k'] == 'popBrush' and e['key'] == key for e in Q); n_dom = sum(e['k'] == 'dom' and e['key'].replace(' ', '') == key.replace(' | ', '').replace(' ', '') for e in Q)
        out['queued ' + key] = [n_call, n_dom]; check(n_call == 1 and n_dom == 1, f'queued banner {key}: popBrush {n_call}x, shown {n_dom}x (want 1, 1)')
    check(not errs, f'worlds errors {errs}'); ctx.close()
    ctx = b.new_context(viewport={'width': 844, 'height': 390}, has_touch=True); ctx.add_init_script("try{localStorage.setItem('fbg-edition','mobile');sessionStorage.setItem('fbg-tut-catch','1');}catch(e){}")
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + 'play/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(800)
    pg.evaluate("() => FBGame.start()"); pg.wait_for_timeout(300)
    run(pg, 'sin city'); check(not errs, f'play errors {errs}'); ctx.close(); b.close()
# American English: a name inserted into a template is never followed by a plural verb
src = (ROOT / 'game' / 'game.js').read_text()
plural = re.findall(r"(?:name|short|HOMEN\(\)|Name|nat)\s*\)?\s*\+\s*['\"`]\s*(?:ARE|WERE|HAVE|are|were|have)\b[^'\"`]*", src)
plural += re.findall(r"\$\{[^}]*(?:name|short|nat)[^}]*\}\s+(?:ARE|WERE|HAVE|are|were|have)\b", src)
check(not plural, f'British collective plural after a team name: {plural}')
check("COMING BACK'" in src and "' ARE COMING BACK'" not in src, 'opptide line still plural')
print(json.dumps(out, indent=1)); print('PASS' if not fails else 'FAIL', fails)
sys.exit(1 if fails else 0)
