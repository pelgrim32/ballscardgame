# Nuts on Roblox

The start of the Roblox version: the folder layout, the tools, and the rules engine in Luau with its tests. There's no gameplay yet. The plan for building it is in the "Nuts – Roblox development plan" doc.

## What's here

- `ReplicatedStorage/Shared/Rules.luau`: the Nuts rules (card values, throws, calling, scoring, resets, elimination, sudden death) as pure Luau.
- `tests/rules.spec.luau`: 54 checks, including every case from the `nuts-rules` skill. They all pass.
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
