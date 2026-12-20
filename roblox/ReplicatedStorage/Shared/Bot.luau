--!strict
--[[
	Simple Nuts bots that fill empty seats. Pure Luau, tested in tests/game.spec.luau.

	They only use what a player at the table could see: their own hand and the
	previous player's throw. Levels differ in how low a hand has to be before they call.
	(The web game's bots also count cards; port that later if these feel too easy.)
]]

local Rules = require("./Rules")
local Game = require("./Game")

local Bot = {}

export type Level = "easy" | "normal" | "hard"
export type Move =
	{ kind: "call" }
	| { kind: "throw", cards: { Rules.Card } }
	| { kind: "grab", source: string, card: Rules.Card? }

-- call when the hand is at or below this value
local CALL_AT: { [Level]: number } = { easy = 5, normal = 4, hard = 3 }

-- the next move for the bot whose turn it is
function Bot.move(state: Game.State, id: string, level: Level?): Move
	local lvl: Level = level or "normal"
	local hand = state.hands[id]
	local cfg = state.config

	if state.phase == "throw" then
		local value = Rules.handValue(hand, cfg)
		-- the longer a round lasts, the more willing a bot is to call (up to the 5 limit)
		local patience = math.floor((state.turnsTaken[id] or 0) / 4)
		local callAt = math.min(cfg.callMax, CALL_AT[lvl] + patience)
		if Game.canCall(state, id) and (value <= callAt or value <= 1) then
			return { kind = "call" }
		end
		-- throw the rank that sheds the most points (a set beats a single card of the same value)
		local byRank: { [string]: { Rules.Card } } = {}
		for _, c in hand do
			local r = Rules.rank(c)
			byRank[r] = byRank[r] or {}
			table.insert(byRank[r], c)
		end
		local best: { Rules.Card }? = nil
		local bestPoints = -math.huge
		for _, cards in byRank do
			local set = table.move(cards, 1, math.min(#cards, cfg.maxSet), 1, {})
			local points = Rules.handValue(set, cfg)
			-- never throw jacks while other cards are worth more: they are -1
			if points > bestPoints or (points == bestPoints and best and #set > #best) then
				best, bestPoints = set, points
			end
		end
		return { kind = "throw", cards = best :: { Rules.Card } }
	end

	-- grab: take the lowest card of the last throw if it beats the worst card we keep
	local lowest: Rules.Card? = nil
	for _, c in state.lastThrow do
		if not lowest or Rules.cardValue(c, cfg) < Rules.cardValue(lowest, cfg) then
			lowest = c
		end
	end
	local worst = -math.huge
	for _, c in hand do
		worst = math.max(worst, Rules.cardValue(c, cfg))
	end
	if lowest and Rules.cardValue(lowest, cfg) <= 3 and Rules.cardValue(lowest, cfg) < worst then
		return { kind = "grab", source = "throw", card = lowest }
	end
	return { kind = "grab", source = "deck" }
end

-- play one bot move on the state; returns what Game returned
function Bot.play(state: Game.State, id: string, level: Level?): (boolean, string?)
	local m = Bot.move(state, id, level)
	if m.kind == "call" then
		return Game.call(state, id)
	elseif m.kind == "throw" then
		return Game.throw(state, id, (m :: any).cards)
	else
		return Game.grab(state, id, (m :: any).source, (m :: any).card)
	end
end

return table.freeze(Bot)
