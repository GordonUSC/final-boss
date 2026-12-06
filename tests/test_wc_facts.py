"""World Champions fun facts (wc-facts) regressions, Playwright WebKit. Run: python3 tests/test_wc_facts.py [--shots DIR]
 1. WC_FUN: 40 to 60 facts, each at most 140 characters, four categories, no athlete-name house-rule breaks (no NINA/ANDREW etc.)
 2. a pool result (sim) puts exactly one fact card on the board; Next fact swaps it; facts never repeat in a session
 3. a played match: the card is gone before the rules brief, and is never in the DOM during lineup or play
 4. the first match of a run (no board card) gets the card over the intro; the brief still arrives (the hold is capped)
 5. reduced motion: the card has wcf-rm and its children run no animation
 --shots DIR: WebKit screenshots of one card per category at 390x844 and 844x390, plus a frame strip of the slide-in"""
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
fails = []
def check(ok, what):
    if not ok: fails.append(what)
INIT = "try{localStorage.removeItem('fbg-worlds-v1');localStorage.setItem('fbg-ftue','done');sessionStorage.setItem('fbg-tall','1');sessionStorage.setItem('fbg-tut-catch','1');}catch(e){}"
def boot(b, w, h, rm=False):
    ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=True, reduced_motion='reduce' if rm else 'no-preference')
    ctx.add_init_script(INIT); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + 'worlds/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(600)
    pg.evaluate("() => { const g = FBGame._game(); g.wcEnter('xf'); g.wcT = g.wcNew('xf'); g.wcShowBoard(); }"); pg.wait_for_timeout(200)
    return ctx, pg, errs
with sync_playwright() as p:
    b = p.webkit.launch()
    ctx, pg, errs = boot(b, 844, 390)
    src = (ROOT / 'game' / 'game.js').read_text()
    blk = src[src.index('const WC_FUN = ['):src.index('// WC_FUN END')]
    F = [json.loads(l.strip().rstrip(',')) for l in blk.splitlines()[1:] if l.strip().startswith('{')]
    check(40 <= len(F) <= 60, f'fact count {len(F)}')
    check(all(len(f['text']) <= 140 for f in F), 'a fact is over 140 characters')
    check({f['cat'] for f in F} == {'history', 'legends', 'game', 'bangkok'}, 'categories')
    check(not any(w in f['text'].upper() for f in F for w in ('NINA', 'ANDREW', 'FIORE')), 'athlete name in a fact')
    # 2. sim a pool match: one card on the board
    check(pg.evaluate("() => document.querySelectorAll('.wcf').length") == 0, 'card on a fresh board (no result yet)')
    pg.evaluate("() => FBGame._game().wcSimMatch()"); pg.wait_for_timeout(300)
    check(pg.evaluate("() => document.querySelectorAll('.wcf').length") == 1, 'no single card after a sim result')
    seen = [pg.evaluate("() => document.querySelector('.wcf .wcf-text').textContent")]
    for i in range(8):
        pg.evaluate("() => document.querySelector('.wcf .wcf-next').click()"); pg.wait_for_timeout(60)
        seen.append(pg.evaluate("() => document.querySelector('.wcf:not(.wcf-out) .wcf-text').textContent"))
    check(len(set(seen)) == len(seen), f'a fact repeated: {seen}')
    pg.evaluate("() => FBGame._game().wcShowBoard()"); pg.wait_for_timeout(100)
    check(pg.evaluate("() => document.querySelectorAll('.wcf:not(.wcf-out)').length") == 1, 'board re-render added a second card')
    # 3. play the next match: the card leaves before the brief and never shows in play
    r = pg.evaluate("""() => { const g = FBGame._game(); g.wcStartMatch(); const bad = []; let briefSeen = false;
      for (let i = 0; i < 4000 && g.phase !== 'play'; i++) { if (g.phase === 'brief') { briefSeen = true; if (document.querySelector('.wcf-card')) bad.push('brief'); g.briefGo = true; } g.tick(); if (['lineup', 'play'].includes(g.phase) && document.querySelector('.wcf-card')) bad.push(g.phase); }
      for (let i = 0; i < 200; i++) { g.tick(); if (document.querySelector('.wcf-card')) bad.push('play'); }
      return { bad, phase: g.phase, briefSeen }; }""")
    check(r['phase'] == 'play' and not r['bad'], f'card during brief/lineup/play: {r}')
    # 3b. fast paths: Next fact then PLAY at once (old card mid-fade), and an intro card skipped straight to the brief: no .wcf-card in brief, lineup or play
    pg.evaluate("() => FBGame._game().wcShowBoard()")
    r = pg.evaluate("""() => { const g = FBGame._game(); const T = g.wcT; T.done = null; g.wcFactDue = true; g.wcShowBoard(); const nx = document.querySelector('.wcf .wcf-next'); if (nx) nx.click(); const bad = [];
      const run = () => { for (let i = 0; i < 4000 && g.phase !== 'play'; i++) { if (g.phase === 'brief') { if (document.querySelector('.wcf-card')) bad.push('brief'); g.briefGo = true; } g.tick(); if (['lineup', 'play'].includes(g.phase) && document.querySelector('.wcf-card')) bad.push(g.phase); } };
      g.over = true; g.wcStartMatch(); run();
      g.wcFactGap = false; g.over = true; g.wcStartMatch(); const had = !!document.querySelector('.wcf-card'); const c = document.querySelector('.wcf .wcf-text'); if (c) c.click(); g.introT = 160; g.tick(); if (g.phase !== 'intro' && document.querySelector('.wcf-card')) bad.push('fast-skip ' + g.phase); run();
      return { bad, had, phase: g.phase }; }""")
    check(not r['bad'] and r['phase'] == 'play', f'fast paths left a card: {r}')
    ctx.close()
    # 4. first match of a run: intro card, then the brief still comes (hold capped)
    ctx, pg, errs2 = boot(b, 390, 844)
    r = pg.evaluate("""() => { const g = FBGame._game(); g.wcStartMatch(); const intro = !!document.querySelector('.wcf.wcf-at-intro'); let n = 0;
      while (g.phase === 'intro' && n < 2000) { g.tick(); n++; } return { intro, n, phase: g.phase, gone: !document.querySelector('.wcf:not(.wcf-out)') }; }""")
    check(r['intro'] and r['phase'] == 'brief' and r['gone'] and r['n'] < 500, f'intro card / hold: {r}')
    ctx.close()
    # 5. reduced motion
    ctx, pg, errs3 = boot(b, 844, 390, rm=True)
    pg.evaluate("() => FBGame._game().wcSimMatch()"); pg.wait_for_timeout(200)
    r = pg.evaluate("() => { const c = document.querySelector('.wcf'); return c && [c.classList.contains('wcf-rm'), [...c.querySelectorAll('.wcf-wrap *')].every(e => getComputedStyle(e).animationName === 'none')]; }")
    check(r == [True, True], f'reduced motion: {r}')
    ctx.close()
    check(not (errs + errs2 + errs3), f'page errors: {errs + errs2 + errs3}')
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        picks = [('history', 'his-02'), ('legends', 'leg-12'), ('game', 'gam-09'), ('bangkok', 'ban-04')]
        for w, h in [(390, 844), (844, 390)]:
            ctx, pg, _ = boot(b, w, h)
            pg.evaluate("() => FBGame._game().wcSimMatch()"); pg.wait_for_timeout(200)
            for cat, fid in picks:
                pg.evaluate(f"() => FBGame._game().wcFact('board', '{fid}')"); pg.wait_for_timeout(3200)
                pg.screenshot(path=str(SHOTS / f'facts-{cat}-{w}x{h}.png'))
            for fid in ('gam-07', 'his-07'):   # the other two illustrations (court rule, globe)
                pg.evaluate(f"() => FBGame._game().wcFact('board', '{fid}')"); pg.wait_for_timeout(3200)
                pg.screenshot(path=str(SHOTS / f'facts-art-{fid}-{w}x{h}.png'))
            # the intro card (first match of a run)
            pg.evaluate("() => { const g = FBGame._game(); g.wcFactHide(); g.wcFactGap = false; g.wcStartMatch(); for (let i = 0; i < 100; i++) g.tick(); }"); pg.wait_for_timeout(2600)
            pg.screenshot(path=str(SHOTS / f'facts-intro-{w}x{h}.png'))
            ctx.close()
        # frame strip of the slide-in and word pop, 844x390
        from PIL import Image
        ctx, pg, _ = boot(b, 844, 390)
        pg.evaluate("() => FBGame._game().wcSimMatch()"); pg.wait_for_timeout(200)
        pg.evaluate("() => FBGame._game().wcFactHide()")
        pg.evaluate("() => FBGame._game().wcFact('board', 'leg-02')")
        frames = []
        for t in (60, 220, 420, 700, 1000, 1500, 2200, 3200):
            pg.wait_for_timeout(t - (frames[-1][0] if frames else 0))
            fp = SHOTS / f'_f{t}.png'; pg.screenshot(path=str(fp)); frames.append((t, fp))
        ims = [Image.open(fp).convert('RGB').crop((90, 95, 754, 290)) for _, fp in frames]
        strip = Image.new('RGB', (664 * 2, 195 * 4), '#000')
        for i, im in enumerate(ims): strip.paste(im, ((i % 2) * 664, (i // 2) * 195))
        strip.save(SHOTS / 'facts-strip-844x390.png')
        for _, fp in frames: fp.unlink()
        ctx.close()
    b.close()
print('FAIL\n- ' + '\n- '.join(fails) if fails else 'PASS: wc-facts')
sys.exit(1 if fails else 0)
