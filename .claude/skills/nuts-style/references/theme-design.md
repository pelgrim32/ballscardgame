# Designing a Nuts theme

A theme is not a colour swap. It is a small world the game takes place in, and every visual choice should be traceable to that world. The goal is a look nobody would expect from an AI, which means working against your own first instincts.

## 1. Know your defaults

These are the choices you reach for when nothing stops you. They aren't wrong in themselves, but they are what makes a UI read as "made by Claude" or "made from a template". **None of them may be a starting point.** Use one only if the theme's world clearly calls for it, and say in writing why.

**Colour**
- A dark navy, slate or near-black background with one saturated accent (indigo, violet, teal, electric blue).
- Purple-to-blue or orange-to-pink gradients; gradient text.
- The "tasteful" fallback: beige, terracotta, sage and cream.
- Gold for anything premium; neon for anything "fun".

**Type**
- Inter, a system font, or any clean geometric sans.
- The safe pairing: a sans for body text and a serif for headings.
- Small all-caps labels with wide letter spacing.

**Shape and layout**
- 12–16 px rounded corners on everything; pill-shaped buttons.
- Cards with a 1 px border and a soft drop shadow; frosted-glass panels.
- Even padding, perfect symmetry, everything centred in neat stacks.
- Every theme having the same layout with different colours (a "skin" instead of a world).

**Effects and content**
- Glows, blur, subtle noise, shimmer, floating particles, bobbing or breathing idle motion.
- Confetti, sparkles, trophies, emoji as icons.
- Copy like "Let's go!", "Awesome!", "Oops!", "You did it!".

**Process**
- Running with the first idea.
- Averaging several references into a safe middle.
- Making everything "clean" and "polished" by removing every rough edge.
- Picking a genre ("retro", "casino", "cosy", "cyberpunk") instead of a specific place.

Note: the current themes already lean on some genre defaults. Classic (wood, brass, green baize, a neon sign) is the expected "card room" look, and Pixelated borrows Balatro's font, colours and swirl. Treat them as material to rework, not as the standard to match.

## 2. Pick a specific source world

Start from one concrete place, object or moment, not a genre or another game. Specific beats atmospheric. For example:
- the laminated menu and paper placemats of a roadside diner
- an airport departure board with split-flap letters
- a carpenter's workbench: pencil marks, a steel ruler, offcuts
- a risograph-printed zine in two inks
- a school chemistry lab: worksheets, labels, a periodic table
- a pharmacy receipt and the paper bag it comes in
- a 1980s weather map on TV
- a fishing boat's logbook and tide tables

Write 8–10 concrete observations about the world: its materials, how things in it are labelled and numbered, how it wears and gets dirty, its light, its sounds, what is handmade and what is printed. Everything later comes from this list.

## 3. Diverge before you choose

1. **Write the obvious version first**, in three lines: what you would do for this world without thinking. Then set it aside. It's your baseline, not a candidate.
2. **Make three directions that are far apart.** Each must differ from the others on at least three of these axes: material (paper, metal, plastic, light, fabric…), era, colour logic (two inks, sun-faded, fluorescent, monochrome plus one…), type class (stencil, typewriter, signage, handwriting, dot-matrix, engraved…), density (sparse versus crowded), and how cards physically exist in that world (tickets, tiles, slips, chips, labels…).
3. **Give each direction one structural rule** that changes how the UI is *built*, not just coloured. For example: "everything is a printed slip that tears off", "only two inks on paper, printed 1 px out of register", "all numbers are split-flap characters", "every panel is a sheet clipped to a board". The rule has to show up in at least three places: how scores appear, how buttons look and press, and how the NUTS! call moment happens.
4. **Pick the direction furthest from your baseline** that still passes the readability rules. If you're torn, show Giel all three.

## 4. Turn the world into tokens

- **Colours:** every colour is named after something in the world ("receipt paper", "stamp ink", "tide-table blue") and sampled from it, not picked from a palette generator. Aim for 6–10 colours.
- **Type:** at most two typefaces, both with a free licence (SIL OFL or similar), chosen because they match real lettering from the world. Record the licence in the repo.
- **Shapes:** corner radius, borders and shadows come from the material. Paper has no glow; metal has no soft blur; a stamp has rough edges.
- **Imperfection:** if the world is handmade or printed, add imperfection (uneven edges, ink spread, misregistration), but make it fixed per element (seeded by the element's id), never random every frame, and never strong enough to hurt reading.
- **Motion:** comes from how things move in the world: a stamp thuds, a split-flap clatters, paper slides. Short, and only when something happens.
- **The call moment:** design how NUTS! looks in this world (a stamp, a bell, a flipped sign…). It's the theme's signature.

Add the theme to `references/tokens.md` with: the source world, the observations, the structural rule, the tokens, and 2–3 reference images in `references/inspiration/`.

## 5. Critique pass (on screenshots, not code)

Answer each in writing and fix what fails:

1. **List every choice that appears in the defaults list above.** Replace it, or justify it from the source world.
2. **The blind test:** with the theme's name hidden, could someone tell which world it comes from? If not, push the world harder.
3. **The template test:** would this look at home in a generic app template or a stock UI kit? If yes, it isn't done.
4. **The recolour test:** is it just an existing theme with new colours? If yes, the structural rule isn't doing its job.
5. **Swap two things.** Find the two safest choices left and replace them with something more specific to the world. Check that it still reads well.
6. **Readability:** rank and suit readable at hand size on a 390 px phone, text contrast at least 4.5:1, suits distinguishable, four-colour suits still working, whose turn it is always obvious.

## 6. Present it

Before building, show Giel each direction as:
- the source world in one sentence
- the structural rule
- 5 colour swatches with their names, and the typefaces
- how the NUTS! call looks
- one mock of the table screen at phone size

Build only the direction he chooses, on beta, and run the tests before he publishes.
