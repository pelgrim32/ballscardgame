# Nuts – required test cases

Every version of the game (web, server, Roblox, Steam, app) must pass all of these. Turn them into automated tests in each codebase and run them after any change to game logic.

| Case | Total before | Event | Expected result |
| --- | --- | --- | --- |
| Hand value with a jack | – | Hand J, A, 2, 3 | Value 5, may call next turn |
| Hand just too high | – | Hand 3, 3 | Value 6, may not call |
| Joker set | – | Throw joker + joker | Allowed |
| Joker as wildcard | – | Throw joker + 10 | Rejected |
| Grab two cards | – | Take 2 cards from a thrown pair | Rejected |
| Exactly 100 | 95 | Adds 5 | 70 |
| 100 reached from 99 | 99 | Adds 1 | 70, not eliminated |
| Exactly 69 | 60 | Adds 9 | 0 |
| Over 100 | 92 | Adds 9 | 101, eliminated |
| Correct nuts | Any | Caller 2; others 7 and 30 | Caller +0, others +7 and +30, caller deals next |
| Correct nuts, negative hand from 0 | 0 | Caller −1 | −1 |
| Correct nuts, negative hand onto 69 | 70 | Caller −1 | 69 → 0 |
| False nuts, one lower | Caller 40 | Caller 4; others 3 and 12 | Caller 65; the 3 scores 0 and deals; the 12 adds 12 |
| False nuts, tie for lowest | Caller 40 | Caller 4; others 3 and 3 | Caller 65; both add 3; random dealer |
| False nuts onto 69 | Caller 44 | False nuts | 44 + 25 = 69 → 0 |
