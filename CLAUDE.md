# Nuts — notes for Claude

Giel's own card game. Get your hand to 5 or less, hold it a turn, call **Nuts**. Single-file browser game plus a small game server for online tables. The game used to be called Balls; that name is being removed everywhere (see the `nuts-rules` skill for how to rename safely). A Roblox version is planned.

## Skills
- `nuts-rules` (`.claude/skills/nuts-rules/`): the official rules and the test cases every version must pass. Read it before any change to game logic.
- `nuts-style` (`.claude/skills/nuts-style/`): look-and-feel rules and the theme design process. Read it before any change players can see.

- Live: https://pelgrim32.github.io/ballscardgame/ (`index.html`)
- Beta: https://pelgrim32.github.io/ballscardgame/beta.html (`beta.html`, only exists while there is something to test)
- Game server: https://balls-server.pelgrim32.workers.dev (Cloudflare Workers + Durable Objects)

## Giel's rules
- **Publish to live only when Giel says "publish".** Push to beta only when he asks for beta.
- Publish = copy `beta.html` over `index.html`, delete `beta.html`, bump the cache name in `sw.js` (`nuts-<version>`), commit, push.
- What's new (`DEVLOG` in the html) is for players: no dev/admin/server items. New versions go on top, date as DD-MM-YYYY. Entries still have `en` and `nl` lines until the Dutch text is removed.
- Secrets only as GitHub/Cloudflare secrets, never in chat or files.
- The game should feel original, not AI-made. Themes can be reworked and new ones added: follow the `nuts-style` skill's theme design process and show Giel three directions before building. Avoid generic AI-style copy and effects.
- Player-facing text is English. The web game still wraps text in `L('English','Nederlands')`; keep using `L()` until the Dutch text is removed, so nothing breaks. Ports (Roblox, apps) are English only.
- Commit messages: plain description of what players get.

## Files
- `index.html` (~3,200 lines) — the whole game. Sections, find them with grep `/\* =====`:
  - `ENGINE` (rules, bots, `VERSION`, `DEVLOG`) — also copied into the server, so engine changes affect online play
  - `HELPERS`, `CONTROLLER` (local and online play, server connection), `TABLETOP` (score keeper), `GUIDED FIRST GAME`, `RENDER` (all screens, CSS is in `<style>` at the top), `BOOT`
  - Read only the section you need; don't read the whole file.
- `server/server.js` — Table, Lobby and Accounts Durable Objects and the HTTP routes. `server/build.mjs` writes `server/dist/worker.js` = engine from `beta.html` (or `index.html` when there's no beta) + `server.js`.
- `sw.js`, `manifest.webmanifest`, `beta.webmanifest`, `icons/` — installable app. `privacy.html`.
- `.github/workflows/pages.yml` — on push to main: deploys the server, then the site.

## Things to know
- Live and beta share **one** game server, built from `beta.html` when it exists. Engine or server changes pushed to beta are live for online tables right away; only the page itself waits for publish. Mention this to Giel when it matters.
- Online state the browser gets is a per-player view: other hands are `'back'`, the deck is zeros. Spectators get everyone face down.
- Table codes are 4 letters (no digits). `/api/lobby` is cached 4 s, the home screen polls it every 20 s.
- GitHub Actions sometimes queues for minutes or fails with "No artifacts named github-pages": rerun with `gh workflow run pages.yml --ref main`.
- Free Cloudflare plan: keep storage writes low (Table only writes keys that changed).

## Testing
`tests/run.sh` builds the server, runs it locally (no Cloudflare needed) and runs every check (~3 min), including `tests/rules.mjs`: the official test cases from the `nuts-rules` skill. `tests/run.sh quick` skips the browser. See `tests/README.md`.
Run the tests before every beta push. Add a check to the right test file when adding a feature.
