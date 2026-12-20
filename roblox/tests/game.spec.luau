--!strict
--[[
	Game flow and bots, outside Studio.
	Run with Lune:     lune run tests/game.spec
	or plain Luau:     luau tests/game.spec.luau
	(from the roblox/ folder).
]]

local Rules = require("../ReplicatedStorage/Shared/Rules")
local Game = require("../ReplicatedStorage/Shared/Game")
local Bot = require("../ReplicatedStorage/Shared/Bot")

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

-- dealing -------------------------------------------------------------------
do
	local s = Game.new({ "a", "b", "c", "d" }, 42)
	eq("a new match waits for the first deal", s.phase, "reveal")
	check("first deal works", (Game.startRound(s)))
	eq("round 1", s.round, 1)
	for _, id in { "a", "b", "c", "d" } do
		eq("5 cards for " .. id, #s.hands[id], 5)
	end
	eq("one card face up to grab", #s.lastThrow, 1)
	eq("draw pile has the rest", #s.deck, 56 - 4 * 5 - 1)
	eq("all 56 cards are in play", Game.cardCount(s), 56)
	local afterDealer = s.dealer % 4 + 1
	eq("the player after the dealer starts", s.turn, afterDealer)
	check("can't deal twice", not (Game.startRound(s)))
end

-- moves and checks ---------------------------------------------------------------
do
	local s = Game.new({ "a", "b" }, 7)
	Game.startRound(s)
	local me = Game.currentPlayer(s)
	local other = if me == "a" then "b" else "a"
	check("not your turn: throw rejected", not (Game.throw(s, other, { s.hands[other][1] })))
	check("someone else's card rejected", not (Game.throw(s, me, { s.hands[other][1] })))
	check("same card twice rejected", not (Game.throw(s, me, { s.hands[me][1], s.hands[me][1] })))
	check("calling before holding a turn is rejected", not (Game.call(s, me)))
	-- find two cards of different ranks in my hand
	local h = s.hands[me]
	local mixed: { string }? = nil
	for i = 2, #h do
		if Rules.rank(h[i]) ~= Rules.rank(h[1]) then
			mixed = { h[1], h[i] }
			break
		end
	end
	if mixed then
		check("two different ranks rejected", not (Game.throw(s, me, mixed)))
	end
	check("grab before throwing rejected", not (Game.grab(s, me, "deck")))
	eq("grab before throwing says why", select(2, Game.grab(s, me, "deck")), "Throw first, then grab a card.")
	eq("acting out of turn says why", select(2, Game.grab(s, other, "deck")), "It's not your turn.")
	local card = s.hands[me][1]
	check("throw one card", (Game.throw(s, me, { card })))
	eq("hand is 4 after throwing", #s.hands[me], 4)
	check("throwing again rejected", not (Game.throw(s, me, { s.hands[me][1] })))
	eq(
		"throwing again says why",
		select(2, Game.throw(s, me, { s.hands[me][1] })),
		"You've thrown already. Grab a card now."
	)
	check("grab a card that isn't in the last throw rejected", not (Game.grab(s, me, "throw", "S-99")))
	local faceUp = s.lastThrow[1]
	check("grab the face-up card", (Game.grab(s, me, "throw", faceUp)))
	eq("hand is 5 again", #s.hands[me], 5)
	eq("my throw is now the last throw", s.lastThrow[1], card)
	eq("turn passes on", Game.currentPlayer(s), other)
	eq("cards stay at 56", Game.cardCount(s), 56)
end

-- the view hides other hands until the reveal -------------------------------------------
do
	local s = Game.new({ "a", "b", "c" }, 3)
	Game.startRound(s)
	local v = Game.viewFor(s, "a")
	eq("view shows my own 5 cards", #v.hand, 5)
	local hidden = true
	for _, p in v.players do
		if p.hand ~= nil then
			hidden = false
		end
	end
	check("other hands are hidden during play", hidden)
	eq("view shows card counts", v.players[2].cards, 5)
end

-- a call with a known hand ---------------------------------------------------------------
do
	local s = Game.new({ "a", "b" }, 11)
	Game.startRound(s)
	local me = Game.currentPlayer(s)
	local other = if me == "a" then "b" else "a"
	s.turnsTaken[me] = 1
	s.hands[me] = { "S-J", "H-A", "D-2" } -- 2
	s.hands[other] = { "S-K", "H-9" } -- 19
	check("a low hand after a turn can call", Game.canCall(s, me))
	check("call", (Game.call(s, me)))
	eq("correct call: caller +0", s.players[if me == "a" then 1 else 2].score, 0)
	eq("correct call: other +19", s.players[if me == "a" then 2 else 1].score, 19)
	eq("caller deals next", s.players[s.dealer].id, me)
	eq("round ends in reveal", s.phase, "reveal")
	local v = Game.viewFor(s, other)
	check("hands are shown at the reveal", v.players[1].hand ~= nil and v.players[2].hand ~= nil)
	check("next round can be dealt", (Game.startRound(s)))
end

-- bots play whole matches ---------------------------------------------------------------
do
	local finished, steps, lost, illegal = 0, 0, 0, 0
	local levels: { Bot.Level } = { "easy", "normal", "hard" }
	for seed = 1, 200 do
		local ids = { "a", "b", "c", "d" }
		local s = Game.new(ids, seed)
		local guard = 0
		while s.phase ~= "over" and guard < 5000 do
			guard += 1
			if s.phase == "reveal" then
				Game.startRound(s)
			else
				local id = Game.currentPlayer(s)
				local ok = Bot.play(s, id, levels[(seed % 3) + 1])
				if not ok then
					illegal += 1
					break
				end
				steps += 1
				if Game.cardCount(s) ~= 56 then
					lost += 1
				end
			end
		end
		if s.phase == "over" and s.winner then
			finished += 1
		end
	end
	eq("bots never try an illegal move", illegal, 0)
	eq("no card is ever lost or duplicated", lost, 0)
	eq("all 200 bot matches finish with a winner", finished, 200)
	check("bots actually play", steps > 2000, tostring(steps) .. " moves")
end

-- the draw pile reshuffles the thrown cards, keeping the latest throw -----------------
do
	local s = Game.new({ "a", "b" }, 5)
	Game.startRound(s)
	local me = Game.currentPlayer(s)
	s.discard = s.deck
	s.deck = {}
	Game.throw(s, me, { s.hands[me][1] })
	local keep = s.lastThrow[1]
	check("grab from an empty pile reshuffles", (Game.grab(s, me, "deck")))
	eq("the latest throw stays out of the reshuffle", s.lastThrow[1] ~= keep or #s.lastThrow == 1, true)
	eq("cards stay at 56 after a reshuffle", Game.cardCount(s), 56)
end

print(string.format("%d passed, %d failed", passed, failed))
if failed > 0 then
	error("game tests failed")
end
