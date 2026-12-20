--!strict
--[[
	Every case from .claude/skills/nuts-rules/references/test-cases.md, plus a few basics.
	Run with Lune:     lune run tests/rules.spec
	or plain Luau:     luau tests/rules.spec.luau
	(from the roblox/ folder). Exits with an error if any case fails.
]]

local Rules = require("../ReplicatedStorage/Shared/Rules")

local passed, failed = 0, 0

local function check(name: string, ok: boolean, detail: string?)
	if ok then
		passed += 1
	else
		failed += 1
		print("FAIL " .. name .. (if detail then "  -> " .. detail else ""))
	end
end

local function eq(name: string, got: any, want: any)
	check(name, got == want, "got " .. tostring(got) .. ", want " .. tostring(want))
end

-- a total of `before` plus `delta`, with resets, the way scoreRound applies it
local function land(before: number, delta: number): number
	return Rules.applyResets(before + delta)
end

-- deck and card values ---------------------------------------------------
eq("deck has 56 cards", #Rules.newDeck(), 56)
eq("jack is -1", Rules.cardValue("S-J"), -1)
eq("ace is 1", Rules.cardValue("H-A"), 1)
eq("7 is 7", Rules.cardValue("D-7"), 7)
eq("10 is 10", Rules.cardValue("C-10"), 10)
eq("queen is 10", Rules.cardValue("H-Q"), 10)
eq("king is 10", Rules.cardValue("S-K"), 10)
eq("joker is 25", Rules.cardValue("X-1"), 25)

-- test-cases.md -----------------------------------------------------------
-- Hand value with a jack: J, A, 2, 3 -> 5, may call next turn
local jackHand = { "S-J", "H-A", "D-2", "C-3" }
eq("hand value with a jack", Rules.handValue(jackHand), 5)
check("may call with 5", Rules.canCall(jackHand))

-- Hand just too high: 3, 3 -> 6, may not call
local sixHand = { "S-3", "H-3" }
eq("hand just too high", Rules.handValue(sixHand), 6)
check("may not call with 6", not Rules.canCall(sixHand))

-- Joker set: allowed; joker as wildcard: rejected
check("joker set allowed", Rules.isValidThrow({ "X-1", "X-2" }))
check("joker as wildcard rejected", not Rules.isValidThrow({ "X-1", "H-10" }))
check("set of 4 allowed", Rules.isValidThrow({ "S-9", "H-9", "D-9", "C-9" }))
check("set of 5 rejected", not Rules.isValidThrow({ "S-9", "H-9", "D-9", "C-9", "S-9" }))
check("mixed ranks rejected", not Rules.isValidThrow({ "S-9", "H-8" }))

-- Grab two cards: rejected
check("grab two cards rejected", not Rules.isValidGrab(2))
check("grab one card allowed", Rules.isValidGrab(1))

-- Special scores
eq("exactly 100 -> 70", land(95, 5), 70)
eq("100 reached from 99 -> 70", land(99, 1), 70)
check("70 is not eliminated", not Rules.isEliminated(land(99, 1)))
eq("exactly 69 -> 0", land(60, 9), 0)
eq("over 100 lands on 101", land(92, 9), 101)
check("101 is eliminated", Rules.isEliminated(land(92, 9)))

-- Correct call: caller 2; others 7 and 30
do
	local r = Rules.scoreRound("caller", { caller = 2, b = 7, c = 30 }, { caller = 10, b = 10, c = 10 })
	eq("correct: outcome", r.outcome, "correct")
	eq("correct: caller +0", r.deltas.caller, 0)
	eq("correct: b +7", r.deltas.b, 7)
	eq("correct: c +30", r.deltas.c, 30)
	eq("correct: caller deals next", r.nextDealer, "caller")
end

-- Correct call, negative hand from 0 -> -1
do
	local r = Rules.scoreRound("caller", { caller = -1, b = 9 }, { caller = 0, b = 0 })
	eq("correct, negative from 0", r.totals.caller, -1)
end

-- Correct call, negative hand onto 69 -> 0
do
	local r = Rules.scoreRound("caller", { caller = -1, b = 9 }, { caller = 70, b = 0 })
	eq("correct, negative onto 69", r.totals.caller, 0)
end

-- False call, one lower: caller 4 at 40; others 3 and 12
do
	local r = Rules.scoreRound(
		"caller",
		{ caller = 4, low = 3, high = 12 },
		{ caller = 40, low = 20, high = 20 }
	)
	eq("false one lower: outcome", r.outcome, "false")
	eq("false one lower: caller 65", r.totals.caller, 65)
	eq("false one lower: the 3 scores 0", r.deltas.low, 0)
	eq("false one lower: the 3 deals", r.nextDealer, "low")
	eq("false one lower: the 12 adds 12", r.deltas.high, 12)
end

-- False call, tie for lowest: caller 4 at 40; others 3 and 3
do
	local r = Rules.scoreRound("caller", { caller = 4, a = 3, b = 3 }, { caller = 40, a = 20, b = 20 })
	eq("false tie: caller 65", r.totals.caller, 65)
	eq("false tie: a adds 3", r.deltas.a, 3)
	eq("false tie: b adds 3", r.deltas.b, 3)
	eq("false tie: random dealer", r.nextDealer, nil)
	eq("false tie: no round winner", r.winnerId, nil)
end

-- False call onto 69: caller at 44 -> 69 -> 0
do
	local r = Rules.scoreRound("caller", { caller = 5, b = 2 }, { caller = 44, b = 0 })
	eq("false onto 69", r.totals.caller, 0)
end

-- A tie with the caller is a false call
do
	local r = Rules.scoreRound("caller", { caller = 4, b = 4, c = 9 }, { caller = 0, b = 0, c = 0 })
	eq("tie with caller is false", r.outcome, "false")
	eq("tie with caller: b wins the round", r.winnerId, "b")
end

-- Elimination, match winner and sudden death
do
	local r = Rules.scoreRound("caller", { caller = 1, b = 20 }, { caller = 50, b = 90 })
	eq("b goes out at 110", #r.eliminated, 1)
	eq("caller wins the match", r.matchWinner, "caller")
end
do
	local r = Rules.scoreRound("caller", { caller = 5, b = 15 }, { caller = 99, b = 99 })
	-- false call is impossible here (15 > 5), so this is a correct call: caller +0, b +15 -> 114 out
	eq("one out, one left", r.matchWinner, "caller")
end
do
	local r = Rules.scoreRound("caller", { caller = 5, b = 4 }, { caller = 80, b = 98 })
	-- false call: caller 80 + 25 = 105 out; b is lowest alone, scores 0 and stays at 98
	eq("false call knocks the caller out", r.eliminated[1], "caller")
	eq("the other player wins the match", r.matchWinner, "b")
end
do
	local r = Rules.scoreRound("caller", { caller = 5, b = 4, c = 4 }, { caller = 80, b = 98, c = 97 })
	-- false call, b and c tie for lowest: caller 105, b 102, c 101 -> everyone out -> sudden death at 99
	check("everyone out together -> sudden death", r.suddenDeath)
	eq("sudden death sets caller to 99", r.totals.caller, 99)
	eq("sudden death sets b to 99", r.totals.b, 99)
	eq("nobody eliminated in sudden death", #r.eliminated, 0)
end

print(string.format("%d passed, %d failed", passed, failed))
if failed > 0 then
	error("rules tests failed")
end
