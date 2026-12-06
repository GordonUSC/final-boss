"""World Champions worlds/ page regressions (Playwright WebKit). Run: python3 tests/test_worlds.py
 1. the page never renders "COACH" (innerText at load, picker, board, play, pause, result) and the bench card reads NINA FIORE PLAYBOOK from first paint
    (textContent too, so a hidden element cannot flash it); Sin City play/ keeps COACH FIORE
 2. pool standings start at 0-0-0 before Team USA plays and are labeled as simulated game standings
 3. the pause menu's Exit to divisions returns to the picker, and Sin City RULES are untouched afterwards
 4. divisions: Men's all men, Women's all women, Mixed 3 and 3
 5. Sin City is 8 on 8: the unnamed YOU slot sits; controlling YOU sits BENEDETTO; 2+ non-male on court
 6. play as any nation: USA by default (zero taps); choose Hungary in Men's Cloth with the chip (2 taps), start a match: the user's team is Hungary
    and the opponents come from Hungary's real pool (all-pools-2026.json via WC_ALL), in real match order; the choice is saved per division"""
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
fails = []
def check(ok, what):
    if not ok: fails.append(what)
with sync_playwright() as p:
    b = p.webkit.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True)
    ctx.add_init_script("try{localStorage.removeItem('fbg-worlds-v1');localStorage.setItem('fbg-ftue','done');sessionStorage.setItem('fbg-tall','1');sessionStorage.setItem('fbg-tut-catch','1');}catch(e){}")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(B + 'worlds/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(800)
    seen = []
    def snap(where):
        t = pg.evaluate("() => document.body.innerText"); c = pg.evaluate("() => (document.querySelector('.fbg-coach > span') || {}).textContent || ''")
        seen.append(where); check('COACH' not in t.upper(), f'COACH in innerText at {where}'); check(c == 'NINA FIORE PLAYBOOK', f'bench card at {where}: {c!r}')
    snap('load')
    for div, want in [('xf', 'm'), ('wf', 'f'), ('mc', None)]:
        pg.evaluate("() => { try { localStorage.removeItem('fbg-worlds-v1'); } catch (e) {} const g = FBGame._game(); g.wcT = null; g.showTitle(); }")
        snap('picker'); pg.tap(f'.fbg-wc-div[data-div="{div}"]'); pg.wait_for_timeout(300); snap('board ' + div)
        st = pg.evaluate("() => [...document.querySelectorAll('.fbg-wk-pool.mine li i')].map(e => e.textContent)")
        check(st and all(x == '0-0-0' for x in st), f'{div} standings not 0-0-0 before play: {st}')
        check('simulated' in pg.evaluate("() => document.querySelector('.fbg-wk-pool.mine h4').innerText").lower(), f'{div} standings not labeled simulated')
        pg.tap('.fbg-wc-go'); pg.wait_for_timeout(200)
        gs = pg.evaluate("""() => { const g = FBGame._game(); for (let i = 0; i < 3000 && g.phase !== 'play'; i++) { if (g.phase === 'brief') g.briefGo = true; g.tick(); } for (let i = 0; i < 120; i++) g.tick(); return [0, 1].map(t => g.teams[t].map(a => a.look.g).join('')); }""")
        for s in gs: check((s == want * 6) if want else (sorted(s) == sorted('fffmmm')), f'{div} genders {gs}')
        snap('play ' + div)
        pg.evaluate("() => FBGame._game().pause('menu')"); pg.wait_for_timeout(200); snap('pause ' + div)
        check(pg.evaluate("() => !!document.querySelector('.fbg-wc-exit')"), f'{div} no Exit to divisions')
        pg.tap('.fbg-wc-exit'); pg.wait_for_timeout(300)
        check(pg.evaluate("() => !!document.querySelector('.fbg-wc-divs') && FBGame._game().phase === 'title'"), f'{div} exit did not return to the picker')
    snap('after exits')
    check(not errs, f'worlds errors {errs}')
    ctx.close()
    # 6. play as Hungary in Men's Cloth (real Pool B: LUX, SUI, CZE, USA, GER, HUN; Dodgeball Hub)
    REAL_B = {'lux', 'sui', 'cze', 'usa', 'ger'}
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True)
    ctx.add_init_script("try{if(!sessionStorage.getItem('nat-t')){localStorage.clear();localStorage.setItem('fbg-ftue','done');sessionStorage.setItem('nat-t','1');}sessionStorage.setItem('fbg-tall','1');sessionStorage.setItem('fbg-tut-catch','1');}catch(e){}")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(B + 'worlds/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(800)
    chip = pg.evaluate("() => (document.querySelector('.fbg-wc-asb b') || {}).textContent")
    check(chip == 'USA', f'default chip {chip!r}')
    pg.tap('.fbg-wc-div[data-div="xc"]'); pg.wait_for_timeout(300)
    check(pg.evaluate("() => FBGame._game().wcT.nat") == 'usa', 'xc default nation is not USA')
    pg.tap('.fbg-wc-asb'); pg.wait_for_timeout(300)
    sh = pg.evaluate("() => ({ dlg: !!document.querySelector('.fbg-wc-sh-in[role=dialog][aria-modal=true]'), focus: document.activeElement && document.activeElement.dataset.nat, g: [...document.querySelectorAll('.fbg-wc-sh-g h4')].map(e => e.textContent) })")
    check(sh['dlg'] and sh['focus'] == 'usa' and sh['g'][0].startswith('YOUR POOL') and len(sh['g']) == 6, f'nation sheet {sh}')
    pg.tap('.fbg-wc-tile[data-nat="hun"]'); pg.wait_for_timeout(300)
    st = pg.evaluate("() => { const g = FBGame._game(); return { open: !!document.querySelector('.fbg-wc-sheet'), nat: g.wcT.nat, div: g.wcT.div, chip: document.querySelector('.fbg-wc-asb b').textContent, saved: JSON.parse(localStorage.getItem('fbg-wc-nation-v1') || '{}') }; }")
    check(not st['open'] and st['nat'] == 'hun' and st['div'] == 'xc' and st['chip'] == 'HUNGARY' and st['saved'].get('xc') == 'hun', f'pick Hungary {st}')
    pg.tap('.fbg-wc-go'); pg.wait_for_timeout(200)
    m = pg.evaluate("""() => { const g = FBGame._game(); for (let i = 0; i < 3000 && g.phase !== 'play'; i++) { if (g.phase === 'brief') g.briefGo = true; g.tick(); } for (let i = 0; i < 60; i++) g.tick();
      const D = g.wcD();
      return { home: g.teams[0].map(a => a.key), opp: g.opp.wk && g.opp.wk.nid, pool: D.pool, poolName: D.poolName, coach: (document.querySelector('.fbg-coach > span') || {}).textContent, kit: g.kit && g.kit.wc && g.kit.wc.id, bkk: g.kit && g.kit.wc && g.kit.wc.bkk, hud: (document.querySelector('.fbg-team.l .fbg-tname') || {}).textContent }; }""")
    check(all(k.startswith('HUN ') for k in m['home']) and m['kit'] == 'hun' and not m['bkk'] and m['hud'] == 'HUN', f'user team is not Hungary {m}')
    check(m['pool'][0] == 'hun' and set(m['pool'][1:]) == REAL_B and m['poolName'] == 'POOL B', f'Hungary pool {m["pool"]} {m["poolName"]}')
    check(m['opp'] == 'usa', f'Hungary opens against its first real opponent (USA, Sun Dec 6, 8:30 PM PT), got {m["opp"]}')
    check(m['coach'] == 'PLAYBOOK', f'bench card for Hungary {m["coach"]!r}')
    pg.reload(); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(800)
    pg.evaluate("() => FBGame._game().wcShowBoard(true)"); pg.wait_for_timeout(200)
    pg.evaluate("() => { FBGame._game().wcSelDiv = 'xc'; FBGame._game().wcShowBoard(true); }"); pg.wait_for_timeout(200)
    chip = pg.evaluate("() => document.querySelector('.fbg-wc-asb b').textContent")
    check(chip == 'HUNGARY', f'saved choice not shown after reload: {chip!r}')
    check('COACH' not in pg.evaluate("() => document.body.innerText").upper(), 'COACH on the Hungary board')
    check(not errs, f'nation errors {errs}')
    ctx.close()
    # Sin City keeps COACH FIORE and its rules
    ctx = b.new_context(viewport={'width': 844, 'height': 390}, has_touch=True); ctx.add_init_script("try{localStorage.setItem('fbg-edition','mobile');}catch(e){}")
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + 'play/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(800)
    c = pg.evaluate("() => (document.querySelector('.fbg-coach > span') || {}).textContent")
    check(c == 'COACH FIORE', f'Sin City bench card changed: {c!r}')
    r = pg.evaluate("() => ({ c: FBGame.rules.control, s: FBGame.rules.saveOnTeammateCatch, HX: FBGame.court.HX })")
    check(r == {'c': 15, 's': True, 'HX': 9}, f'Sin City rules {r}'); check(not errs, f'play errors {errs}')
    # Sin City bench (Gordon 12/6, "sit the unnamed player"): 8 on 8; YOU sits by default; controlling YOU sits BENEDETTO; 2+ non-male on court
    ST = "() => { const g = FBGame._game(); const on = g.teams[0].filter(a => a.active && a.role === 'in'); return { on: on.length, bench: g.teams[0].filter(a => a.role === 'bench').map(a => a.key), nm: on.filter(a => a.look.g !== 'm').length, user: g.user && g.user.key }; }"
    pg.evaluate("() => FBGame.start()"); pg.wait_for_timeout(1500); b1 = pg.evaluate(ST)
    check(b1['on'] == 8 and b1['bench'] == ['YOU'] and b1['nm'] >= 2, f'Sin City default bench {b1}')
    pg.evaluate("() => { FBGame._game().showTitle(); FBGame.setPlayer('YOU'); FBGame.start(); }"); pg.wait_for_timeout(1500); b2 = pg.evaluate(ST)
    check(b2['on'] == 8 and b2['bench'] == ['BENEDETTO'] and b2['user'] == 'YOU' and b2['nm'] >= 2, f'Sin City bench as YOU {b2}')
    b.close()
print(json.dumps({'checked': seen, 'fails': fails}, indent=1))
print('PASS' if not fails else 'FAIL', fails)
sys.exit(1 if fails else 0)
