---
name: nuts-rules
description: Official rules and mechanics of the card game Nuts. Use whenever writing, changing, reviewing, testing or porting game logic — dealing, turns, throwing, grabbing, calling nuts, false nuts, scoring, the 100/69 resets, elimination, dealer choice — on the web game, the Cloudflare game server, Roblox (Luau), Steam or a phone app.
---

# Nuts rules

The full rules live in `references/rules.md` and the required test cases in `references/test-cases.md`. They are the single source of truth for how Nuts plays, on every platform.

## How to work with these rules

1. **Read `references/rules.md` before touching game logic**, even for a small change. Rules interact (a false nuts can land a caller on exactly 69, which resets to 0).
2. **The rules win over the code.** If existing code does something the rules don't say, report it to the user as a likely bug instead of copying it.
3. **Never invent a rule.** If a situation isn't covered, stop and ask the user. Don't pick a "sensible" default silently. When the user decides, offer to add the answer to `references/rules.md`.
4. **Change a rule only when the user says so.** When they do, update `references/rules.md` and `references/test-cases.md` in the same change as the code.
5. **Test every change against `references/test-cases.md`.** Turn the table into automated tests in whatever codebase you're in, and run them. Every case must pass before you call the work done.
6. **Keep the same behaviour on every platform.** A Roblox, Steam or app port must pass the same test cases as the web game.

## Implementation rules

- **Old name in the code:** the game was called Balls, and the whole name is being removed, code included. When you rename:
  - Player-facing text and code names (`.balls`, `#b-balls`, `balls` counters) can simply change; update `tests/browser.py` in the same change.
  - Saved settings: on first load, copy every `balls.*` localStorage key to `nuts.*`, then read only the new keys, so nobody loses their settings.
  - Achievement IDs stored on accounts (`balls1`): the server renames them in every account once, before the new code goes live.
  - Never rename the Cloudflare worker (`balls-server`): accounts live in its Durable Objects. Use a new route or custom domain instead.
  - Don't rename the repo until the user has a custom domain, because the GitHub Pages address would change.
  - Do the rename on beta and run `tests/run.sh` before the user publishes.

- **Server authority:** in online games the server shuffles, deals, validates every move, computes hand values and scores, and handles eliminations (Cloudflare Worker on web; server scripts on Roblox). Clients only send moves and display what the server tells them. A client never receives other players' hands before the reveal.
- **Separate rules from display:** keep the rules in one module with no UI or network code, so it can be unit-tested and ported to Luau or another language one-to-one.
- **Round state machine:** dealing → turns → nuts called → reveal → scoring → next round or game over. Reject any move that isn't valid in the current state.
- **Stats:** win/loss stats and achievements count only for signed-in accounts, in online games on Standard rules.
- **Rule variants:** any non-Standard option is a named table setting, off by default, and turns stats off for that table.
- **Language:** player-facing text is English. Add other languages only if the user asks.

## Quick reference

Use this for orientation only. Check details in `references/rules.md`.

- 56 cards (52 + 4 jokers), 2–6 players, 5 cards each, play goes clockwise.
- Card values: J −1, A 1, 2–10 face value, Q/K 10, Joker 25. Lower is better.
- Turn: call nuts OR throw (1 card or a same-rank set of up to 4; jokers are their own rank, not wildcards), then grab exactly 1 card (top of the draw pile or any one card from the previous player's throw).
- Call nuts at the start of your turn if your hand has been worth 5 or less since your last grab.
- Correct nuts: caller scores 0 (a negative hand is added); everyone else adds their hand value.
- False nuts (anyone ties or beats the caller): caller adds 25. One lowest player: they score 0, win the round and deal. Tie for lowest: everyone adds their hand, nobody scores 0, random dealer.
- After scoring: exactly 100 → 70, exactly 69 → 0, 101+ → eliminated. Last player left wins; if the last players are all eliminated together, sudden death from 99.
