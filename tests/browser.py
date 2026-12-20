"""Plays the game in a real browser (headless Chrome via Playwright) and checks the screens players use.
Usage: python3 tests/browser.py [page] [server]
  page    index.html or beta.html (default: beta.html if it exists, else index.html)
  server  game server for the online checks (default http://localhost:8787, started by tests/run.sh); 'none' skips them
Set CHROME=/path/to/chrome if Playwright's own browser isn't installed."""
import os, sys, time, random, string
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PAGE = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else ('beta.html' if (ROOT / 'beta.html').exists() else 'index.html')
SERVER = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:8787'
URL = (ROOT / PAGE).as_uri()
CHROME = os.environ.get('CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
SHOTS = ROOT / 'tests' / 'shots'; SHOTS.mkdir(exist_ok=True)
passed = failed = 0
def ok(cond, name, extra=''):
    global passed, failed
    if cond: passed += 1
    else: failed += 1
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or not extra else f'  → {extra}'), flush=True)

def fresh(b, vp, skin='classic', name='Giel', tut_done=True, url=URL, lang='en'):
    pg = b.new_context(viewport=vp).new_page(); pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)))
    pg.goto(url)
    pg.evaluate(f"localStorage.clear(); localStorage.setItem('nuts.lang','{lang}'); localStorage.setItem('nuts.skin','{skin}'); localStorage.setItem('nuts.name','{name}')" + (";localStorage.setItem('nuts.tutDone','1')" if tut_done else ''))
    pg.reload(); pg.wait_for_timeout(700)
    return pg

def my_turn(pg): return pg.locator('#b-throw').count() > 0 and 'Your turn' in (pg.locator('.status').inner_text() if pg.locator('.status').count() else '')

def take_turn(pg):
    """throw the last card and draw from the deck (or call Nuts when the button lights up)"""
    if pg.locator('#b-call:not([disabled])').count(): pg.click('#b-call', force=True); return 'call'
    cs = pg.locator('.hand .card'); cs.nth(cs.count() - 1).click(force=True); pg.wait_for_timeout(420)
    pg.click('#b-throw', force=True); pg.wait_for_timeout(250)
    if pg.locator('#b-deck').count(): pg.click('#b-deck', force=True)
    return 'throw'

def wait_turn(pg, ms=30000):
    t = time.time()
    while time.time() - t < ms / 1000:
        if my_turn(pg): return True
        if pg.locator('#b-next').count(): pg.click('#b-next', force=True)
        pg.wait_for_timeout(200)
    return False

def fits(pg, sel): return pg.evaluate(f"(()=>{{const e=document.querySelector('{sel}'); return !!e && e.scrollWidth<=e.clientWidth+1}})()")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
    print(f'page {PAGE}\n')

    # ---- local game in every theme, on a phone ----
    for skin in ['classic', 'pixel', 'sketch']:
        pg = fresh(b, {'width': 390, 'height': 844}, skin=skin)
        pg.click('#b-local')
        got = wait_turn(pg)
        ok(got, f'{skin}: a local game reaches your turn')
        if got:
            ok(fits(pg, '.top'), f'{skin}: the top bar fits on a phone')
            ok(pg.locator('.opp .meter').count() == pg.locator('.opp').count(), f'{skin}: every opponent has a score meter')
            ok(pg.locator('.total .meter .ghost').count() == 1, f'{skin}: your score bar shows where you would land')
            pg.locator('.hand .card').last.click(force=True); pg.wait_for_timeout(300)
            ok(pg.locator('.total .after').count() == 1 and 'you keep' in pg.locator('.status small').inner_text(), f'{skin}: picking a card shows what you keep')
            pg.wait_for_timeout(450); pg.locator('.hand .card.sel').click(force=True); pg.wait_for_timeout(450)  # slower than a double tap, so it only unpicks
            n = pg.locator('.hand .card').count(); take_turn(pg); pg.wait_for_timeout(600)
            ok(pg.locator('.hand .card').count() == n or pg.locator('.overlay').count() > 0, f'{skin}: throwing and drawing keeps the hand size')
            pg.screenshot(path=str(SHOTS / f'game_{skin}.png'))
        ok(not pg.errs, f'{skin}: no page errors', pg.errs[:2])
        pg.close()

    # ---- the old Balls settings carry over to the new nuts.* keys ----
    pg = b.new_context(viewport={'width': 390, 'height': 844}).new_page(); pg.goto(URL)
    pg.evaluate("localStorage.clear(); localStorage.setItem('balls.name','Oldtimer'); localStorage.setItem('balls.skin','sketch')")
    pg.reload(); pg.wait_for_timeout(500)
    ok(pg.evaluate("localStorage.getItem('nuts.name')") == 'Oldtimer' and pg.evaluate("localStorage.getItem('nuts.skin')") == 'sketch', 'settings saved under the old name carry over')
    ok(pg.evaluate("document.documentElement.classList.contains('skin-sketch')"), 'the carried-over theme is used right away')
    pg.close()

    # ---- double-tap throws, two taps to quit, Esc closes windows (desktop) ----
    pg = fresh(b, {'width': 1280, 'height': 800})
    ok(pg.evaluate("document.querySelector('#app .screen').scrollHeight<=innerHeight+2"), 'the home screen fits a laptop without scrolling')
    pg.click('#b-local')
    if wait_turn(pg):
        c = pg.locator('.hand .card').first; cid = c.get_attribute('data-c'); n = pg.locator('.hand .card').count()
        c.click(force=True); pg.wait_for_timeout(120); pg.locator(f'.hand [data-c="{cid}"]').click(force=True); pg.wait_for_timeout(500)
        ok(pg.locator(f'.hand [data-c="{cid}"]').count() == 0 or pg.locator('.hand .card').count() < n, 'double-tapping a card throws it')
        pg.locator('#b-deck').click(force=True)
        # a bot may end the round (fresh pile), so look over a few turns
        heap = False
        for _ in range(4):
            if not wait_turn(pg): break
            if pg.locator('.heap .card').count() >= 1: heap = True; break
            take_turn(pg); pg.wait_for_timeout(300)
        ok(heap, 'thrown-away cards lie in a heap under the last throw')
        if not my_turn(pg): wait_turn(pg)
        pg.click('#b-chat', force=True); pg.wait_for_timeout(250)
        ok(pg.locator('[data-quick]').count() >= 6, 'the chat has quick lines')
        pg.click('[data-quick="gg"]', force=True); pg.wait_for_timeout(300)
        ok(pg.locator('.bubble.say').count() >= 1 and 'Good game' in pg.locator('.bubble.say').first.inner_text(), 'a quick line pops up over your seat')
        pg.locator('.opp').first.click(force=True); pg.wait_for_timeout(300)
        ok(pg.locator('.phead').count() == 1 and pg.locator('.stile').count() >= 4, 'tapping a player opens their profile')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        ok(pg.locator('.phead').count() == 0, 'Esc closes the profile')
        pg.click('#b-scores', force=True); pg.wait_for_timeout(300); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        ok(pg.locator('.overlay').count() == 0, 'Esc closes the scores')
        pg.click('#b-quit'); pg.wait_for_timeout(200)
        ok(pg.locator('#b-quit').inner_text().strip() == 'Sure?' and pg.locator('#b-local').count() == 0, 'one tap on Quit mid-round only asks "Sure?"')
        pg.click('#b-quit'); pg.wait_for_timeout(500)
        ok(pg.locator('#b-local').count() == 1, 'a second tap quits to the home screen')
    else: ok(False, 'desktop local game reaches your turn')
    ok(not pg.errs, 'desktop: no page errors', pg.errs[:2]); pg.close()

    # ---- after a round: how the round went ----
    pg = fresh(b, {'width': 390, 'height': 844})
    pg.click('#b-local'); t0 = time.time(); seen = False
    while time.time() - t0 < 120 and not seen:
        if pg.locator('#b-replay').count(): seen = True; break
        if my_turn(pg): take_turn(pg)
        pg.wait_for_timeout(250)
    ok(seen, 'after a round there is a button for how the round went')
    if seen:
        pg.click('#b-replay', force=True); pg.wait_for_timeout(300)
        items = pg.locator('.replay li').count()
        ok(items >= 3 and pg.locator('.replay li.call').count() == 1, 'the replay lists the start card, every move and the Nuts call', f'{items} lines')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        ok(pg.locator('.replay').count() == 0 and pg.locator('.res').count() >= 1, 'closing the replay goes back to the result')
    pg.evaluate("document.querySelector('#b-settings')&&0"); 
    ok(not pg.errs, 'replay: no page errors', pg.errs[:2]); pg.close()

    # ---- look: earned backs are locked without an account, the winter table is listed ----
    pg = fresh(b, {'width': 390, 'height': 844})
    pg.click('#b-local'); pg.wait_for_timeout(800); pg.click('#b-settings', force=True); pg.wait_for_timeout(300)
    opts = pg.evaluate("[...document.querySelectorAll('#lk-back option')].map(o=>[o.value,o.disabled])")
    ok(['calls', True] in opts and ['wins', True] in opts, 'the earned card backs are listed and locked for a guest', str(opts[-2:]))
    ok(pg.evaluate("[...document.querySelectorAll('#lk-table option')].some(o=>o.value==='winter')"), 'the winter table is in the list')
    ok(not pg.errs, 'look: no page errors', pg.errs[:2]); pg.close()

    # ---- first visit: the guided game ----
    pg = fresh(b, {'width': 390, 'height': 844}, tut_done=False)
    ok('Learn' in pg.locator('#b-learn').inner_text(), 'a first-time visitor sees Learn to play')
    pg.click('#b-learn'); pg.wait_for_timeout(2000)
    ok(pg.locator('.hand .card').count() > 0, 'the guided game deals you a hand')
    pg.screenshot(path=str(SHOTS / 'guided.png'))
    ok(not pg.errs, 'guided game: no page errors', pg.errs[:2]); pg.close()

    # ---- Dutch ----
    pg = fresh(b, {'width': 390, 'height': 844}, lang='nl')
    ok('Leer spelen' in pg.locator('body').inner_text() or 'Nieuw?' in pg.locator('body').inner_text(), 'the Dutch home screen is in Dutch')
    pg.close()

    # ---- online: two players, a reload, and a watcher ----
    if SERVER != 'none':
        ourl = URL + '?server=' + SERVER
        def online(name, vp):
            pg = fresh(b, vp, name=name, url=ourl)
            pg.click('#b-acct'); pg.fill('#a-name', name); pg.fill('#a-pw', 'secret123'); pg.click('#a-new'); pg.wait_for_timeout(900)
            return pg
        tag = ''.join(random.choice(string.ascii_lowercase) for _ in range(4))
        A = online('Host' + tag, {'width': 1280, 'height': 800}); B = online('Gast' + tag, {'width': 390, 'height': 844})
        A.click('#b-create'); A.wait_for_timeout(300); A.click('#c-cus'); A.wait_for_timeout(900)
        ok(A.locator('.code').count() == 1, 'online: create a table')
        code = A.locator('.code').inner_text().strip()
        A.click('#b-bot'); A.wait_for_timeout(300)
        B.fill('#in-code', code); B.click('#b-join'); B.wait_for_timeout(1200)
        ok(B.evaluate("document.querySelector('#app .screen').scrollTop") == 0 and B.locator('.code').count() == 1, 'online: the guest joins and the lobby opens at the top')
        B.click('#b-ready'); A.wait_for_timeout(500); A.click('#b-start'); A.wait_for_timeout(800)
        ok(A.locator('.hand .card').count() > 0 and B.locator('.hand .card').count() > 0, 'online: both players get a hand')
        # guest reloads mid-round
        B.reload(); t = time.time()
        while time.time() - t < 10 and not B.locator('.hand .card').count(): B.wait_for_timeout(200)
        ok(B.locator('.hand .card').count() > 0, 'online: a reload puts the guest straight back at the table', f'{time.time()-t:.1f}s')
        # a third person tries the code, gets "already started", and watches instead
        W = fresh(b, {'width': 390, 'height': 844}, name='Kijker', url=ourl)
        W.fill('#in-code', code); W.click('#b-join'); W.wait_for_timeout(1200)
        ok(W.locator('#b-watchoffer').count() == 1, 'online: a started game offers to watch instead')
        if W.locator('#b-watchoffer').count():
            W.click('#b-watchoffer'); W.wait_for_timeout(1500)
            ok(W.locator('.opps .opp').count() == 3 and W.locator('.hand [data-c]').count() == 0 and W.locator('#b-throw').count() == 0, 'online: the watcher sees the table but no hands and no buttons')
            A.wait_for_timeout(500)
            ok(A.locator('.watchn').count() == 1, 'online: players see the watcher count')
            W.screenshot(path=str(SHOTS / 'watcher.png'))
        # both players take a few turns
        turns = 0; t = time.time()
        while time.time() - t < 40 and turns < 4:
            for pg in (A, B):
                if my_turn(pg): take_turn(pg); turns += 1
            A.wait_for_timeout(200)
        ok(turns >= 2, 'online: players take turns', f'{turns} turns')
        for name, pg in (('host', A), ('guest', B), ('watcher', W)):
            ok(not pg.errs, f'online: no page errors for the {name}', pg.errs[:2])
    b.close()

print(f'\n{passed} passed, {failed} failed  (screenshots in tests/shots/)')
sys.exit(1 if failed else 0)
