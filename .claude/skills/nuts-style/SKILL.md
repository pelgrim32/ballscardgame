---
name: nuts-style
description: Look-and-feel rules for the card game Nuts. Use for any change to what players see (CSS, layout, screens, card art, animations, cosmetics, UI copy) and especially when designing a new theme or reworking an existing one (Pixelated, Classic, Sketch or future themes), in the web game or any port (Roblox, Steam, app).
---

# Nuts style

Nuts must look like a person with a point of view designed it, not like an AI or a template. The current themes are **Pixelated**, **Classic** and **Sketch**, but they are not fixed: you may propose new themes, and the existing ones can change. What matters most is *how* a theme is designed. It has to come from thorough, specific, out-of-the-box thinking that deliberately moves away from your own default taste.

- `references/theme-design.md`: the process for designing or reworking a theme, and the list of your own defaults to avoid. **Read it before any theme work.**
- `references/tokens.md`: the current values of each theme (colours, fonts, shapes, cards, backgrounds, motion). It describes how things are now, not how they must stay.
- `references/inspiration.md`: outside references Giel has chosen, each with what to take and what not to take.
- `references/screens/`: screenshots of the current themes.

## Two kinds of work

**1. Small UI changes inside the current themes** (a new button, screen or panel):
- All CSS is in the `<style>` block at the top of `index.html` (or `beta.html`). Shared rules come first, then `.skin-pixel`, `.skin-sketch`, `.ui-felt` and `.skin-classic` overrides.
- Build from the existing pieces (`.panel`, `.sheet`, `.btn`, `.btn.alt`, `.btn.ghost`, `.balls` (the call button), `.top .pill`, `.seg`, `.toast`, `.bubble`, `.opp`) and match how each theme styles its nearest existing element.
- Style every theme and check every table colour (Standard, Ocean, Wine, Plum, Night, Winter).

**2. A new theme, or reworking an existing one:**
- Follow `references/theme-design.md` step by step. Don't skip the divergence and critique steps, even when the first idea feels good: that feeling is usually your default taste.
- Show Giel three short theme directions before building anything. Build only the one he picks, on beta.
- When reworking an existing theme, keep its internal key (`pixel`, `classic`, `sketch`) so players who chose it keep it, and show before/after screenshots.

## Cosmetics others can see

- Card backs, call styles and profile frames must work in every theme: each is a pattern and colour that each theme draws in its own way.
- Earned items (achievement backs, Calls and Wins backs, titles, name colours) show a small star and a gold accent. Paid items never use the star or gold, so status stays readable. The developer name keeps its own gold and DEV tag.
- Cosmetics never change card faces, never mark or hide cards or scores, never loop at the table, and never play sounds on other players' devices.

## Readability is never up for debate

However unusual a theme gets:
- Card rank and suit are readable on a 390 px wide phone at hand size.
- Text contrast is at least 4.5:1; scores use tabular numbers.
- Red and black suits stay distinguishable, and the four-colour suit option still works.
- The player always sees whose turn it is, their own hand total, and when they can call.

## Motion

- Motion responds to something happening: a deal, throw, grab, score change, call or win. Keep UI motion short (about 300 ms or less), with timing that fits the theme's world.
- No new looping animations at the table. The existing loops (listed in `references/tokens.md`) stay until Giel decides otherwise.
- Everything switches off under `prefers-reduced-motion`. The global rule already does this; don't override it.

## Text

- Player-facing text is English. The current web game still wraps text in `L('English','Nederlands')`; keep using `L()` there until the Dutch text is removed, so nothing breaks. Ports and new platforms are English only.
- Short and plain, in the voice of someone at the table: "Your turn — throw", "Drew from deck". No marketing tone, no hype, no emoji. The only exclamation is the game's own "NUTS!".
- A theme may give labels its own voice if its world calls for it (a ticket, a sign, a receipt), as long as the meaning stays plain.

## Check your work

1. Run `python3 tests/browser.py` (or `tests/run.sh`). It saves phone screenshots of every theme to `tests/shots/`.
2. Look at every theme's screenshot at phone size (390×844) and on desktop.
3. For theme work, do the critique pass in `references/theme-design.md` on the screenshots, not on the code.
4. Tell Giel what you changed, which of your defaults you caught and replaced, and anything you weren't sure about. UI work isn't finished until you've looked at the screenshots.
