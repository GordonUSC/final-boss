"""Sin City "Playing as" chip (Gordon 12/6): FINAL BOSS by default, two taps to play as any of the 17 weekend teams. Run: python3 tests/test_sincity_pick.py
 1. play/ opens as FINAL BOSS (zero taps); the chip opens a modal sheet of 17 crest tiles in 5 labelled groups (Pools A to D, the seeded champions)
 2. pick JAZZ HANDLERS (Pool B): the user's team is that team's captain and players, with its ratings; the Sin City RULES are untouched
 3. the weekend runs from its side: Pool B on Saturday, a Pool B opponent first; FINAL BOSS is an opponent with its real roster (FIORE's pixie)
 4. the choice is saved (fbg-sc-team-v1) and shown after a reload; picking FINAL BOSS restores the ROSTER; the seeded champions start on Sunday"""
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
TO_PLAY = """() => { const g = FBGame._game(); for (let i = 0; i < 4000 && g.phase !== 'play'; i++) { if (g.phase === 'brief') g.briefGo = true; if (g.phase === 'rps' && g.rpsPick == null) g.rpsPick = 0; g.tick(); } for (let i = 0; i < 60; i++) g.tick(); return g.phase; }"""
with sync_playwright() as p:
    b = p.webkit.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True)
    ctx.add_init_script("try{if(!sessionStorage.getItem('sc-t')){localStorage.clear();localStorage.setItem('fbg-edition','mobile');sessionStorage.setItem('sc-t','1');}sessionStorage.setItem('fbg-tall','1');sessionStorage.setItem('fbg-tut-catch','1');}catch(e){}")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(B + 'play/'); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(800)
    pg.evaluate("() => { if (!document.querySelector('.fbg-sc-asb')) FBGame._game().showTitle(); }"); pg.wait_for_timeout(200)
    chip = pg.evaluate("() => document.querySelector('.fbg-sc-asb b').textContent")
    check(chip == 'FINAL BOSS', f'default chip {chip!r}')
    check(pg.evaluate("() => FBGame._game().teams[0].map(a => a.key).join(',')") == 'FIORE,YOU,HAWKINS,BELLAMY,BELLAMY III,REED,KRAMER,KETCHUM,BENEDETTO', 'default roster is not FINAL BOSS')
    pg.tap('.fbg-sc-asb'); pg.wait_for_timeout(300)
    sh = pg.evaluate("() => ({ dlg: !!document.querySelector('.fbg-sc-sheet [role=dialog][aria-modal=true]'), tiles: document.querySelectorAll('.fbg-sc-tile').length, g: [...document.querySelectorAll('.fbg-sc-sheet h4')].map(e => e.textContent), focus: document.activeElement && document.activeElement.dataset.team })")
    check(sh['dlg'] and sh['tiles'] == 17 and len(sh['g']) == 5 and sh['focus'] == 'finalboss', f'team sheet {sh}')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    check(pg.evaluate("() => !document.querySelector('.fbg-sc-sheet') && document.activeElement.classList.contains('fbg-sc-asb')"), 'Escape did not close the sheet back to the chip')
    pg.tap('.fbg-sc-asb'); pg.wait_for_timeout(300); pg.tap('.fbg-sc-tile[data-team="jazz-handlers"]'); pg.wait_for_timeout(400)
    st = pg.evaluate("""() => { const g = FBGame._game(); return { chip: document.querySelector('.fbg-sc-asb b').textContent, keys: g.teams[0].map(a => a.key), ctl: g.controlKey, saved: localStorage.getItem('fbg-sc-team-v1'),
      rules: { c: FBGame.rules.control, s: FBGame.rules.saveOnTeammateCatch, HX: FBGame.court.HX }, hud: document.querySelector('.fbg-team.l .fbg-tname').textContent, rt: g.teams[0][0].rt }; }""")
    check(st['chip'] == 'JAZZ HANDLERS' and st['saved'] == 'jazz-handlers' and st['hud'] == 'JAZZ HANDLERS', f'pick Jazz Handlers {st}')
    check(len(st['keys']) == 8 and 'FIORE' not in st['keys'] and st['ctl'] == st['keys'][0], f'user team is not the Jazz Handlers roster {st["keys"]} ctl {st["ctl"]}')
    check(st['rules'] == {'c': 15, 's': True, 'HX': 9}, f'Sin City rules changed {st["rules"]}')
    # the weekend from its side
    wk = pg.evaluate("() => { const g = FBGame._game(); g.showBracket(); const n = g.wkInfo(); return { me: g.wk.me, mp: g.wk.mp, opp: n.opp, label: n.label, pool: g.wk.pools.B }; }")
    check(wk['me'] == 'jazz-handlers' and wk['mp'] == 'B' and wk['opp'] in wk['pool'] and wk['opp'] != 'jazz-handlers' and wk['label'].startswith('SATURDAY: POOL B'), f'weekend perspective {wk}')
    pg.evaluate("() => FBGame._game().startWeekendMatch()"); ph = pg.evaluate(TO_PLAY)
    m = pg.evaluate("() => { const g = FBGame._game(); return { phase: g.phase, home: g.teams[0].map(a => a.key), opp: g.opp.id, user: g.user && g.user.key, ab0: g.teams[0].some(a => a.ab) }; }")
    check(m['phase'] == 'play' and m['opp'] == wk['opp'] and m['user'] in st['keys'] and set(m['home']) == set(st['keys']), f'weekend match {m}')
    # FINAL BOSS as an opponent (quick match draw)
    pg.evaluate("() => { const g = FBGame._game(); g.pause && g.paused && g.pause(); g.wkMatch = null; g.quickOppId = 'finalboss'; g.start(); }"); pg.evaluate(TO_PLAY)
    fbo = pg.evaluate("() => { const g = FBGame._game(); const f = g.teams[1].find(a => a.key === 'FIORE'); return { opp: g.opp.id, keys: g.teams[1].map(a => a.key), pixie: f && f.look.hs }; }")
    check(fbo['opp'] == 'finalboss' and 'BELLAMY' in fbo['keys'] and fbo['pixie'] == 'pixie' and 'YOU' not in fbo['keys'], f'FINAL BOSS opponent {fbo}')
    check(not errs, f'errors {errs}'); errs.clear()
    # saved after a reload; then back to FINAL BOSS; the seeded champions go straight to Sunday
    pg.reload(); pg.wait_for_function('window.FBGame && FBGame._game && FBGame._game()', timeout=60000); pg.wait_for_timeout(800)
    pg.evaluate("() => { if (!document.querySelector('.fbg-sc-asb')) FBGame._game().showTitle(); }"); pg.wait_for_timeout(200)
    check(pg.evaluate("() => document.querySelector('.fbg-sc-asb b').textContent") == 'JAZZ HANDLERS', 'saved team not shown after reload')
    pg.tap('.fbg-sc-asb'); pg.wait_for_timeout(300); pg.tap('.fbg-sc-tile[data-team="duchesses-of-dodge"]'); pg.wait_for_timeout(300)
    sd = pg.evaluate("() => { const g = FBGame._game(); g.showBracket(); return { day: g.wk.day, mp: g.wk.mp, path: g.wk.sun && g.wk.sun.path }; }")
    check(sd['day'] == 'sun' and sd['mp'] == 'seed' and sd['path'] and sd['path'][-1] == 'glitches' and 'duchesses-of-dodge' not in sd['path'], f'seeded weekend {sd}')
    pg.evaluate("() => FBGame._game().showTitle()"); pg.wait_for_timeout(200)
    pg.tap('.fbg-sc-asb'); pg.wait_for_timeout(300); pg.tap('.fbg-sc-tile[data-team="finalboss"]'); pg.wait_for_timeout(300)
    back = pg.evaluate("() => ({ keys: FBGame._game().teams[0].map(a => a.key).join(','), coach: document.querySelector('.fbg-coach > span').textContent, saved: localStorage.getItem('fbg-sc-team-v1') })")
    check(back['keys'].startswith('FIORE,YOU,HAWKINS') and back['coach'] == 'COACH FIORE' and back['saved'] is None, f'back to FINAL BOSS {back}')
    check(not errs, f'errors {errs}')
    b.close()
print(json.dumps({'fails': fails}, indent=1))
print('PASS' if not fails else 'FAIL', fails)
sys.exit(1 if fails else 0)
