"""First-run (wc-ftue) regressions, Playwright WebKit with touch. Run: python3 tests/test_ftue.py
 1. worlds/ fresh profile: the home is one big PLAY (no division grid); PLAY reaches live play with no rules card and no rotate card in portrait
 2. the first prompt is RUN TO A BALL and the move control carries the ring; a returning profile (fbg-edition set) never sees any of it
 3. play/ (Sin City) fresh profile: no controls picker, one big PLAY, no ro-sham-bo card; RULES untouched (15 s control, teammate save on)
 4. the pause menu has Replay tutorial, and it turns the first-run teaching back on
 5. finishing the first match saves fbg-ftue=done"""
import functools, sys, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://127.0.0.1:{srv.server_port}/'
fails = []
def check(ok, what):
    if not ok: fails.append(what)
TO_PLAY = "() => { const g = FBGame._game(); return g.phase; }"
def wait_play(pg, ms=15000):
    try: pg.wait_for_function("() => FBGame._game().phase === 'play'", timeout=ms); return True
    except Exception: return False
with sync_playwright() as p:
    b = p.webkit.launch()
    # 1, 2, 4, 5: worlds/ portrait, fresh
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + 'worlds/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(500)
    check(pg.locator('.fbg-ftue-play').count() == 1, 'worlds first run: no PLAY button')
    check(pg.locator('.fbg-wc-div').count() == 0, 'worlds first run: the division grid is still the first screen')
    words = len(pg.evaluate("() => document.querySelector('.fbg-ov .fbg-card').innerText").split())
    check(words <= 45, f'worlds first screen has {words} words (want 45 or fewer)')
    box = pg.locator('.fbg-ftue-play').bounding_box(); check(box and box['height'] >= 64 and box['width'] >= 240, f'PLAY is not a big target: {box}')
    pg.tap('.fbg-ftue-play')
    check(wait_play(pg), 'worlds: PLAY did not reach live play within 15 s')
    check(pg.evaluate("() => document.querySelector('.fbg-rotate').hidden"), 'worlds: rotate card shown in the first match')
    check(pg.evaluate("() => FBGame._game().wcS.setNo === 1 && FBGame._game().ftueOn()"), 'worlds: first match is not in first-run mode')
    pg.wait_for_timeout(600)
    pr = pg.evaluate("() => (document.querySelector('.fbg-ftue.on b') || {}).textContent || ''")
    check(pr == 'RUN TO A BALL', f'first prompt is {pr!r}')
    check(pg.evaluate("() => FBGame._game().root.classList.contains('ftue-move')"), 'move control has no ring')
    pg.evaluate("() => FBGame._game().pause('menu')"); pg.wait_for_timeout(200)
    check(pg.locator('.fbg-ftue-replay').count() == 1, 'pause menu: no Replay tutorial')
    pg.evaluate("() => { const g = FBGame._game(); g.resume(); g.endMatch({ win: true, msg: 'test' }); g.finishHandshake(); }"); pg.wait_for_timeout(300)
    check(pg.evaluate("() => localStorage.getItem('fbg-ftue')") == 'done', 'first match end did not save fbg-ftue=done')
    check(pg.locator('.fbg-ftue-res').count() == 1, 'first result card has no first-match line')
    check(not pg.evaluate("() => FBGame._game().ftueFirst()"), 'still first run after the first match')
    pg.evaluate("() => FBGame._game().ftueReplayNow()"); pg.wait_for_timeout(200)
    check(pg.evaluate("() => FBGame._game().ftueOn()"), 'Replay tutorial did not turn teaching back on')
    check(not errs, f'worlds errors {errs}'); ctx.close()
    # returning player: no first-run home on either page
    for path in ['worlds/', 'play/']:
        ctx = b.new_context(viewport={'width': 844, 'height': 390}, has_touch=True, is_mobile=True)
        ctx.add_init_script("try{localStorage.setItem('fbg-edition','mobile')}catch(e){}")
        pg = ctx.new_page(); pg.goto(B + path); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(500)
        check(pg.locator('.fbg-ftue-play').count() == 0, f'{path} returning player saw the first-run home')
        ctx.close()
    # 3: Sin City fresh, landscape
    ctx = b.new_context(viewport={'width': 844, 'height': 390}, has_touch=True, is_mobile=True)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + 'play/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(500)
    check(pg.locator('.fbg-ed').count() == 0, 'play/ first run: the controls picker is shown')
    check(pg.locator('.fbg-ftue-play').count() == 1, 'play/ first run: no PLAY button')
    pg.tap('.fbg-ftue-play'); pg.wait_for_timeout(300)
    seen_rps = False
    for _ in range(80):
        if pg.evaluate("() => FBGame._game().phase") == 'rps': seen_rps = True
        if pg.evaluate("() => FBGame._game().phase") == 'play': break
        pg.wait_for_timeout(100)
    check(not seen_rps, 'play/ first run showed the ro-sham-bo card')
    check(pg.evaluate("() => FBGame._game().phase") == 'play', 'play/: PLAY did not reach live play within 8 s')
    R = pg.evaluate("() => FBGame.rules")
    check(R.get('control') == 15 and R.get('saveOnTeammateCatch') is True, f'Sin City RULES changed: {R}')
    check(not errs, f'play errors {errs}'); ctx.close(); b.close()
print('PASS' if not fails else 'FAIL', fails)
sys.exit(1 if fails else 0)
