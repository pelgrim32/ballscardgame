# Nuts on Roblox — notes for Claude

The Roblox version of Nuts. It is a new codebase in Luau, not a copy of the web game: the web game's rules and design carry over, its code does not. English only.

Read the repo's skills first: `nuts-rules` (rules and test cases) and `nuts-style` (look and theme process).

## Layout

| Folder | In Studio | What goes there |
| --- | --- | --- |
| `ServerScriptService/` | ServerScriptService | Server scripts: tables, turns, scoring, data, purchases |
| `ReplicatedStorage/Shared/` | ReplicatedStorage.Shared | Modules both sides use: `Rules.luau` (rules engine), `Game.luau` (a table's state and moves), `Bot.luau` (bots) |
| `ReplicatedStorage/Client/` | ReplicatedStorage.Client | Client scripts: input, UI, camera |
| `tests/` | not synced | Tests that run outside Studio with Lune or Luau |

File names decide the script type: `*.server.luau` = Script with RunContext Server, `*.client.luau` = Script with RunContext Client, `*.luau` = ModuleScript. Script Sync does this, and Rojo does the same because `default.project.json` sets `emitLegacyScripts: false`.

Client scripts go in `ReplicatedStorage/Client/`, not StarterPlayerScripts: a RunContext Client script in StarterPlayerScripts runs twice (once where it is, once in the player's copy), and Studio warns about it. StarterPlayerScripts is not synced.

## Syncing files and Studio

- **Script Sync** (built into Studio, no longer a beta) is the default. In Studio's Explorer, right-click ReplicatedStorage and ServerScriptService → Script Sync → Sync to…, and pick this `roblox` folder itself, not the service's folder (Studio adds the service name). When Studio asks which version to keep, choose **Disk version**.
- **Rojo** is the fallback (`default.project.json`, `rojo serve`). Use one or the other, never both at once.
- Things that aren't scripts (the lounge, tables, StarterGui layouts) are built in Studio, through the **Studio MCP server** when you do it. Describe what you changed, because it isn't in git: the place file is ignored.

## Status

- **Phase 1 (server table) is written:** `Game.luau` runs a table from deal to match end, `Bot.luau` fills empty seats, `ServerScriptService/TableServer.server.luau` runs one table with RemoteEvents (`Remotes.TableAction`, `Remotes.TableState`) and checks every request. `ReplicatedStorage/Client/DebugTable.client.luau` is a temporary keyboard client (J, N, 1-6, T, D, G, C, and X for a cheat test) that prints the table to Output; delete it in phase 2.
- `Rules`, `Game` and `Bot` are tested outside Studio (102 checks, strict types). Studio playtest (20-12-2026, server with 2 players and 2 bots): dealing, throwing, drawing and bots work, and the X cheat test is refused on all 12 tries (cards you don't have, junk data, five cards, the same card twice, mixed ranks, grabbing before throwing, calling too early, re-dealing or restarting mid-round, unknown actions, spamming, acting out of turn). A full match to the end has only run outside Studio (200 bot matches in `game.spec`).
- The shared modules require each other by string (`require("./Rules")`), which works in Lune, Luau and current Studio. If Studio refuses a string require, switch to `require(script.Parent.Rules)` in the module and keep the tests working with Lune's path.

## Rules that always apply

- **Rules live in `ReplicatedStorage/Shared/Rules.luau` only.** It is pure Luau with no Roblox services and no requires. Any change must match the `nuts-rules` skill and pass `lune run tests/rules.spec` (from this folder). Add a test for every new rule.
- **The server decides everything.** Clients send requests through RemoteEvents in `ReplicatedStorage/Remotes`. The server checks every request: is it your turn, do you own those cards, is the move legal, is the request rate sane. Never send other players' hands to a client before the reveal.
- **Player data** (XP, achievements, cosmetics, purchases) is saved with ProfileStore. Grant purchases in `MarketplaceService.ProcessReceipt`, only once per receipt.
- **Payments:** game passes for permanent items. No paid random items of any kind. XP and levels are never sold.
- **Chat and player text** go through Roblox's own text filtering (TextChatService). The web game's own moderation rules don't apply on Roblox.
- **Look:** follow `nuts-style`. The Roblox UI is designed new with the theme design process. Don't reuse the web game's Balatro font or colours.
- **Before saying something works,** run the tests and, for anything in Studio, playtest through the Studio MCP server and read the Output.

## Commands (run in this folder)

- `rokit install`: installs Lune, StyLua, Selene and Rojo at the versions in `rokit.toml`
- `lune run tests/rules.spec` and `lune run tests/game.spec`: rules tests, and game flow plus 200 bot matches
- `stylua .` and `selene .`: format and lint
