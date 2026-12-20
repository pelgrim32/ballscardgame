# Nuts – core rules and mechanics

Source of truth for how Nuts plays on every platform. Rules and mechanics only; looks, themes and UI live in a separate style guide. Last updated 2026-12-20.

## Setup

A game uses one 56-card deck and seats 2 to 6 players, who each start at 0 points.

| Item | Rule |
| --- | --- |
| Deck | 52 standard cards + 4 jokers = 56 cards |
| Players | 2 to 6 |
| First dealer | A random player |
| Hand size | 5 cards each, dealt by the dealer |
| Rest of the deck | Face down as the draw pile |
| First throw | One card from the draw pile is turned face up, for the first player to grab from |
| First turn | The player after the dealer; play goes clockwise |
| Starting score | 0 for every player |

## Card values

A hand's value is the sum of its cards. Lower is better, and jacks are the only negative card.

| Card | Points |
| --- | --- |
| Jack | −1 |
| Ace | 1 |
| 2 to 10 | Face value |
| Queen, King | 10 |
| Joker | 25 |

## Turn structure

Play goes around the table clockwise. On your turn you either call nuts (see below) or throw and then grab. You always throw before you grab.

- **Throw:** one card, or a set of up to 4 cards of the same rank. Jokers are their own rank, not wildcards: two jokers make a set, a joker and a 10 do not.
- **Grab:** exactly one card, either the top card of the draw pile or any one card from the previous player's throw. Taking more than one card is not allowed.
- **Empty draw pile:** all thrown cards except the latest throw are reshuffled into a new draw pile. The latest throw stays on the table to grab from.

## Calling nuts

If your hand is worth 5 or less after your grab, you may call "nuts" at the start of your next turn instead of throwing. The call ends the round.

1. The caller announces "nuts".
2. Every player reveals their hand and its value.
3. Correct nuts: the caller's hand is lower than every other hand.
4. False nuts: at least one other player ties or beats the caller's hand.
5. The round is scored, then the next round is dealt.

## Scoring

After a round, each player adds points to their total. Then the special scores are checked.

| Outcome | Caller | Other players |
| --- | --- | --- |
| Correct nuts | Scores 0; a negative hand is added (−1 lowers the total by 1) | Add their hand value |
| False nuts, one player lowest | Adds 25, never 25 plus the hand | The lowest player scores 0 and wins the round; the rest add their hand value |
| False nuts, two or more tie for lowest | Adds 25 | Everyone adds their hand value; nobody scores 0 |

Special scores, checked on each player's new total:

1. Exactly 100 → reset to 70.
2. Exactly 69 → reset to 0.
3. 101 or more → eliminated.

Totals can go below 0. A caller with −1 on 0 points ends on −1. A caller with −1 on 70 points lands on 69, which resets to 0.

## Elimination, game end and dealer

Players at 101 or more leave the game. The last player left wins.

| Situation | Next dealer |
| --- | --- |
| First round | A random player |
| Correct nuts | The caller |
| False nuts, one player lowest | That player, as round winner |
| False nuts, tie for lowest | A random player |

If the last players are all eliminated in the same round, they play sudden death: each is set to 99 and play goes on until one player is left.

## Implementation rules

In online games the server decides everything. Clients only send moves and show what the server tells them.

- **Server authority:** shuffling, dealing, move checks, hand values, scoring and eliminations run on the server (Cloudflare Worker on web; server scripts on Roblox). A client never sees other players' hands before the reveal.
- **Separate rules from display:** keep the rules in one module with no UI code, so the same logic can be ported to Luau or reused in an app.
- **Round state:** dealing → turns → nuts called → reveal → scoring → next round or game over. Every move is validated against the current state.
- **Stats:** win/loss stats and achievements count only for signed-in accounts, in online games on Standard rules.
- **Rule variants:** any non-Standard option is a named setting, off by default, and turns stats off for that table.
- **Language:** player-facing text is English.

## Open questions

All rules are decided. Add new questions here as they come up, and answer them before porting.
