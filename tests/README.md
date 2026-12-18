# Tests

Run everything from the repository folder:

```
tests/run.sh          # all checks, about 3 minutes
tests/run.sh quick    # without the browser test
```

It builds `server/dist/worker.js`, starts the game server on this computer, runs the checks below, and stops the server again. Each test also runs on its own.

| File | What it checks | Needs |
|---|---|---|
| `sim.mjs` | Thousands of bot games with the real rules: games finish, rounds don't drag, Easy < Normal < Hard | Node 22 |
| `fuzz.mjs` | Thousands of rounds with random and illegal moves, timeouts and removed players in every rule variant: no card is ever lost or duplicated, every match ends with a winner | Node 22 |
| `server.mjs` | Over WebSockets: accounts, tables, bots, hidden hands, joining, reconnecting, a full round, standard rules, spectators, daily deal | the local server |
| `browser.py` | Headless Chrome: local games in every theme on a phone, double-tap, Esc, two-tap quit, guided game, Dutch, online with a reload and a watcher | Python Playwright, Chrome, the local server |
| `devserver.mjs` | Not a test: runs the game server without Cloudflare (memory only) | Node 22 |

All tests use `beta.html` when it exists, otherwise `index.html`.

Play against the local server yourself: `node server/build.mjs && node tests/devserver.mjs`, then open `beta.html?server=http://localhost:8787`.

Screenshots from the browser test land in `tests/shots/` (not committed). If Playwright's own browser isn't installed, point it at Chrome: `CHROME=/path/to/chrome tests/run.sh`.
