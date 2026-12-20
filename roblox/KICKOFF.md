# First prompt for Claude Code

Open the repo in Claude Code on your computer (Roblox Studio needs Windows or a Mac) and paste everything below the line.

---

We're starting the Roblox version of Nuts. Read `roblox/CLAUDE.md`, `roblox/README.md` and the `nuts-rules` skill first. Then work through these steps one at a time, and tell me what you found after each one. Stop and ask me whenever a step needs me to click something in Studio or approve something.

1. **Tools.** Check that Rokit is installed (`rokit --version`). If it isn't, tell me how to install it on my system and wait. Then run `rokit install` in `roblox/` and check that `lune`, `stylua`, `selene` and `rojo` all run.

2. **Rules tests.** In `roblox/`, run `lune run tests/rules.spec`. All 54 checks should pass. Then run `stylua --check .` and `selene .` and fix anything they report in our own files, without changing what the code does. Run the tests again afterwards.

3. **Roblox skills.** I want these skills from the MIT-licensed `TabooHarmony/roblox-brain` library: `roblox-luau`, `roblox-architecture`, `roblox-networking`, `roblox-security`, `roblox-data`, `roblox-ui`, `roblox-text`, `roblox-monetization`, `roblox-studio-mcp`, `roblox-tooling`, `roblox-debugging` and `roblox-publish-checklist`. Before installing anything, fetch each one's SKILL.md, tell me in one line what it does, and point out anything that runs commands, installs software or contacts the internet. Only after I say yes, install them into this repo's `.claude/skills/` (one folder per skill) and list what you added.

4. **Studio setup.** Walk me through these steps in Studio, one at a time:
   - Create a new Baseplate experience and save it as `roblox/Nuts.rbxlx` (git ignores it).
   - Turn on Script Sync (File → Beta Features), restart Studio, then sync ReplicatedStorage, ServerScriptService and StarterPlayerScripts to the `roblox/` folder.
   - In the Assistant, open Manage MCP Servers, enable Studio as an MCP server, and turn on Quick connect for Claude Code. Then check that you can see the Studio tools.

5. **Check that everything works.** Through the Studio MCP server: list what's in ReplicatedStorage and ServerScriptService, confirm that `Shared/Rules` is a ModuleScript and `Main` is a Script, start a playtest, and show me the Output line that starts with `[Nuts] server ready`. Then stop the playtest.

6. **Commit.** Commit what changed (formatting fixes, the new skills) on a new branch with a plain message, and show me the summary. Don't push to `main`.

7. **Next step.** Read phase 1 of the Roblox development plan (I'll paste it or give you the link) and propose how to build the server-side table: game state, RemoteEvents and move checks. Don't write that code until I agree with the plan.
