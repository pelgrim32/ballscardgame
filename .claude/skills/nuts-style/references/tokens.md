# Nuts theme tokens

Taken from `index.html` (version 1.15.0, December 2026). This is how the themes look **now**, not how they must stay: themes can be reworked and new ones added (see `theme-design.md`). Whenever the CSS changes, update this file in the same commit. A new theme gets its own section here, with its source world, structural rule and tokens.

Mood lines are drafts for Giel to confirm or rewrite.

## Pixelated (`skin-pixel`, the default)

**Mood (draft):** arcade card table, chunky, late-night.

| Token | Value | Used for |
| --- | --- | --- |
| `--bg` / `--bg-deep` | `#1f4a45` / `#102624` | Table felt |
| `--swirl-a` / `--swirl-b` | `#2c6a5e` / `#6e2b35` | Swirling background |
| `--panel` / `--panel-hi` / `--panel-lo` | `#2c3a3f` / `#3d5058` / `#172025` | Panels; raised; shadows and insets |
| `--line` | `#55707a` | Borders |
| `--ink` / `--ink-dim` | `#ffffff` / `#b7c9cc` | Text; secondary text |
| `--red` / `--red-lo` | `#fe5f55` / `#a8322b` | Nuts call button (`.balls`) and its shadow |
| `--blue` / `--blue-lo` | `#009dff` / `#00609c` | Second button (`.btn.alt`) |
| `--orange` / `--orange-lo` | `#fda200` / `#a86b00` | Main button (`.btn`) |
| `--green` | `#4bc292` | Good or positive |
| `--gold` / `--turn` | `#f5c34b` | Focus ring, highlights, whose turn |
| `--card` / `--card-edge` | `#f3efe4` / `#c9c0ad` | Card face and border |
| `--card-red` / `--card-dark` | `#e5484d` / `#33395c` | Red and dark suits |

- **Font:** `BalatroPx` (embedded; by localthunk, SIL Open Font License, see `FONT-LICENSE.txt`), falling back to Pixelify Sans. Font smoothing is off.
- **Panels:** 3px `--line` border, 10px radius (12px for `.sheet`), hard shadow `0 5px 0 var(--panel-lo)`, no blur.
- **Buttons:** 8px radius, uppercase, letter spacing .05em, text shadow `2px 2px 0 rgba(0,0,0,.25)`, hard shadow `0 5px 0 <colour>-lo`. When pressed they drop 4px and the shadow shrinks to 1px.
- **Pills (top bar):** 2px border, 8px radius, shadow `0 3px 0 var(--panel-lo)`.
- **Cards:** ratio 1 : 1.4, radius 10% of the width, 2px `--card-edge` border, shadow `0 5px 0 rgba(0,0,0,.4)`. Suits and court cards are crisp pixel sprites (`shape-rendering:crispEdges`). Back: red lattice (`#b8383d` / `#9a2a30`) with a gold diamond.
- **Background:** a blurred, slowly rotating swirl of felt colours, plus a dark vignette and faint scanlines.
- **Logo:** pixel font, offset shadows in red and `--panel-lo`, tilted.

## Classic (`skin-classic` + `ui-felt`)

**Mood (draft):** old card room, wood and brass, lamp light on green baize.

| Token | Value | Used for |
| --- | --- | --- |
| `--baize` / `--baize-lo` | `#1d5236` / `#0c2a1a` | Table cloth |
| `--wood` / `--wood-lo` | `#4a2c18` / `#2a170b` | Frame around the screen, dark text on brass |
| `--brass` / `--brass-lo` | `#d4a64e` / `#8a6326` | Buttons, borders, highlights |
| `--cream` | `#f6e9cc` | Text |
| `--wine` / `--wine-lo` | `#7d1f2b` / `#4a0f17` | Nuts call button (`.balls`) |
| `--slate` | `#2b302d` | Dark surfaces |
| `--turn` | `#f0c56a` | Whose turn |

- **Fonts:** Alfa Slab One (logo, headings, buttons, codes), Lora (body text, pills, inputs), Cabin Sketch (scores, like chalk), Libre Baskerville (card indices).
- **Background:** baize radial gradient with warm lamp light from above, a wooden frame around the screen (striped wood grain) with a brass inner line and inner shadow.
- **Panels:** brown gradient `#43281a` → `#2c190e`, 2px `--brass-lo` border, soft shadow `0 6px 14px rgba(0,0,0,.45)`.
- **Buttons:** brass gradient `#f0cf7c` → `--brass` → `#b98a37` with dark `#2a170b` text, 8px radius, shadow `0 4px 0 var(--brass-lo)`. Ghost buttons: transparent with a brass outline. Nuts call button (`.balls`): wine gradient with a brass ring.
- **Cards:** face `#fffdf7`, 1px `#cfc8b8` border, radius 9%, soft shadow `0 3px 8px rgba(0,0,0,.35)`, serif indices.
- **Logo:** cream neon sign that flickers now and then.
- **Leftovers from the old Felt look** (`ui-felt` rules that still win over Classic): speech bubbles (Nunito, black pill, `#ffcf2e` border), the round countdown (Lilita One, yellow and red stacked shadow), rank pills, info buttons. These don't match the rest of Classic; ask Giel before you copy them into new UI.

## Sketch (`skin-sketch`)

**Mood (draft):** a game scored in a school notebook with a felt-tip pen.

| Token | Value | Used for |
| --- | --- | --- |
| `--bg` / paper | `#f7f2e4` | Notebook paper |
| `--panel` / `--panel-hi` / `--panel-lo` | `#fffdf6` / `#efe8d6` / `#ece4cf` | Paper cards and insets |
| `--line` / `--ink` | `#22305c` | Navy pen: borders, text, shadows |
| `--ink-dim` | `#5d6683` | Secondary text |
| `--red` | `#e0453a` | Red ink, margin line |
| `--blue` | `#2f6fd6` | Blue ink |
| `--orange` | `#f6c453` | Highlighter yellow (buttons) |
| `--gold` / `--turn` | `#e8a31c` / `#f2b33d` | Highlights, whose turn |

- **Fonts:** Patrick Hand (body), Permanent Marker (logo, headings, buttons, codes).
- **Background:** paper with blue ruled lines every 28px and a red margin line at the left.
- **Shapes:** wobbly hand-drawn corners (`--wob: 255px 15px 225px 15px/15px 225px 15px 255px`), 2px navy borders (2.5px on buttons), hard offset shadow `3px 3px 0` navy, no blur.
- **Buttons:** highlighter yellow `#f6c453`, navy text, no uppercase.
- **Cards:** white, 2px navy border, uneven corners `14px 5px 16px 6px/6px 16px 5px 14px`, shadow `3px 3px 0` navy.
- **Logo:** Permanent Marker, tilted −4°, yellow offset shadow, no animation.
- Light colour scheme (the only light theme).

## Table colours (all themes)

Laid over the theme's background as a hue blend (Night uses multiply).

| Table | Colour | Notes |
| --- | --- | --- |
| Standard | theme default | |
| Ocean | `#1f63b0` | |
| Wine | `#9c1f3a` | |
| Plum | `#6b2fa3` | |
| Night | `#3a4152` | multiply, darker |
| Winter | `#5d9bd1` | plus still snowflakes; free December–February |

## Motion inventory

**One-off animations (fine to reuse):** `deal` (cards arriving; `steps(5)` in Pixelated), `stamp`, `boom`, `bump`, `cdpop` (countdown), `landring`, `rowin` (result rows), `strike`, `bub` / `chatbub` (bubbles), `fuse` (turn timer).

**Loops that already exist** (keep them, add none):
- `swirl`: Pixelated background, 60 s rotation
- `bob`: Pixelated logo
- `neon`: Classic logo flicker
- `sway`: cards in your hand, 3.2 s
- `glow`: cards you can pick
- `shake`: Nuts call button (`.balls`) when you can call

All animation is switched off under `prefers-reduced-motion`.
