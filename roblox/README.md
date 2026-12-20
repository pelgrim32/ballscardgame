# Nuts on Roblox

The start of the Roblox version: the folder layout, the tools, the rules engine and a server-run table (phase 1), all in Luau with tests. There's no real UI yet: a temporary keyboard client prints the table to Output. The plan for building it is in the "Nuts – Roblox development plan" doc.

## What's here

- `ReplicatedStorage/Shared/Rules.luau`: the Nuts rules (card values, throws, calling, scoring, resets, elimination, sudden death) as pure Luau.
- `ReplicatedStorage/Shared/Game.luau` and `Bot.luau`: a table from deal to match end, and bots for empty seats.
- `ServerScriptService/TableServer.server.luau`: one table on the server, with RemoteEvents and a check on every move.
- `ReplicatedStorage/Client/DebugTable.client.luau`: temporary keyboard client for testing (phase 2 replaces it).
- `tests/rules.spec.luau` (54 checks, every case from the `nuts-rules` skill) and `tests/game.spec.luau` (45 checks, including 200 full bot matches). They all pass.
- `ServerScriptService/Main.server.luau`: prints one line when you press Play, to prove syncing works.
- `CLAUDE.md`: instructions Claude Code follows when it works in this folder.
- `KICKOFF.md`: the first prompt to give Claude Code.
- `rokit.toml`, `selene.toml`, `stylua.toml`, `default.project.json`: tool settings.

## One-time setup on your computer

1. **Roblox Studio** (Windows or Mac), signed in.
2. **Git** and this repo on your computer.
3. **Claude Code**, in the terminal or the VS Code extension.
4. **Rokit**, the tool installer: see the install steps in the [Rokit README](https://github.com/rojo-rbx/rokit). Then run `rokit install` in this `roblox/` folder.
5. Open the repo in Claude Code and paste the prompt from `KICKOFF.md`. It walks you through the Studio steps (Script Sync and the MCP connection) and checks everything works.
