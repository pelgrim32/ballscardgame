--!strict
--[[
	Nuts rules: pure functions, no Roblox services.

	The single source of truth for the rules is
	.claude/skills/nuts-rules/references/rules.md
	and every case in references/test-cases.md must pass (see tests/rules.spec.luau).

	This module has no requires and touches no Roblox API, so it runs unchanged in
	Roblox (server and client), in Lune and in the plain Luau CLI. The server is
	the only place that decides game state; the client may use it for previews.

	Cards are strings, the same format as the web game:
	  "<suit>-<rank>"  suit = S, H, D or C; rank = A, 2..10, J, Q, K   e.g. "H-10", "S-J"
	  "X-<n>"          a joker, n = 1..4                               e.g. "X-3"
]]

local Rules = {}

export type Card = string
export type Totals = { [string]: number }
export type HandValues = { [string]: number }

export type Config = {
	handSize: number,
	callMax: number,
	falsePenalty: number,
	elimAt: number,
	maxSet: number,
	jokerValue: number,
	jackValue: number,
	resets: { [number]: number },
}

export type RoundResult = {
	outcome: "correct" | "false",
	callerId: string,
	-- the player who wins the round (scores 0); nil when the lowest hands tie on a false call
	winnerId: string?,
	-- points added this round, before resets
	deltas: { [string]: number },
	-- totals after resets and the sudden-death rule
	totals: Totals,
	-- players knocked out this round (101 or more)
	eliminated: { string },
	-- who deals next: a player id, or nil when a random player deals
	nextDealer: string?,
	-- true when everyone left went out together and plays on from 99
	suddenDeath: boolean,
	-- the one player left, if the match is over
	matchWinner: string?,
}

Rules.STANDARD = table.freeze({
	handSize = 5,
	callMax = 5,
	falsePenalty = 25,
	elimAt = 101,
	maxSet = 4,
	jokerValue = 25,
	jackValue = -1,
	-- exactly 100 resets to 70, exactly 69 resets to 0
	resets = table.freeze({ [100] = 70, [69] = 0 }),
}) :: Config

Rules.SUDDEN_DEATH_SCORE = 99

local SUITS = { "S", "H", "D", "C" }
local RANKS = { "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K" }

-- The 56-card deck: 52 cards and 4 jokers, in a fixed order (shuffle it on the server).
function Rules.newDeck(): { Card }
	local deck = {}
	for _, suit in SUITS do
		for _, rank in RANKS do
			table.insert(deck, suit .. "-" .. rank)
		end
	end
	for i = 1, 4 do
		table.insert(deck, "X-" .. i)
	end
	return deck
end

-- "H-10" -> "10", "X-2" -> "X"
function Rules.rank(card: Card): string
	if string.sub(card, 1, 1) == "X" then
		return "X"
	end
	return string.sub(card, 3)
end

function Rules.cardValue(card: Card, config: Config?): number
	local cfg = config or Rules.STANDARD
	local r = Rules.rank(card)
	if r == "X" then
		return cfg.jokerValue
	elseif r == "J" then
		return cfg.jackValue
	elseif r == "A" then
		return 1
	elseif r == "Q" or r == "K" then
		return 10
	end
	local n = tonumber(r)
	assert(n and n >= 2 and n <= 10, "unknown card: " .. card)
	return n
end

function Rules.handValue(hand: { Card }, config: Config?): number
	local total = 0
	for _, card in hand do
		total += Rules.cardValue(card, config)
	end
	return total
end

-- The hand is low enough to call. The game state must also check that the
-- player held this hand since their last grab (the call is made at the start
-- of their next turn, instead of throwing).
function Rules.canCall(hand: { Card }, config: Config?): boolean
	local cfg = config or Rules.STANDARD
	return Rules.handValue(hand, cfg) <= cfg.callMax
end

-- A throw is one card, or 2 to 4 cards of the same rank. Jokers are their own
-- rank (two jokers is a set; a joker and a 10 is not).
function Rules.isValidThrow(cards: { Card }, config: Config?): boolean
	local cfg = config or Rules.STANDARD
	if #cards < 1 or #cards > cfg.maxSet then
		return false
	end
	local first = Rules.rank(cards[1])
	for i = 2, #cards do
		if Rules.rank(cards[i]) ~= first then
			return false
		end
	end
	return true
end

-- A grab is exactly one card: from the draw pile, or any one card of the
-- previous player's throw.
function Rules.isValidGrab(count: number): boolean
	return count == 1
end

-- Apply the special scores to a total: exactly 100 -> 70, exactly 69 -> 0.
function Rules.applyResets(total: number, config: Config?): number
	local cfg = config or Rules.STANDARD
	local reset = cfg.resets[total]
	if reset ~= nil then
		return reset
	end
	return total
end

function Rules.isEliminated(total: number, config: Config?): boolean
	local cfg = config or Rules.STANDARD
	return total >= cfg.elimAt
end

--[[
	Score a round that ended with a call.

	callerId  the player who called nuts
	hands     hand value of every player still in the game (caller included)
	totals    match totals before this round, for the same players
]]
function Rules.scoreRound(callerId: string, hands: HandValues, totals: Totals, config: Config?): RoundResult
	local cfg = config or Rules.STANDARD
	local callerHand = hands[callerId]
	assert(callerHand ~= nil, "caller has no hand value")

	-- lowest hand among the other players, and how many have it
	local lowest: number? = nil
	local lowestIds: { string } = {}
	for id, value in hands do
		if id ~= callerId then
			if lowest == nil or value < lowest then
				lowest = value
				lowestIds = { id }
			elseif value == lowest then
				table.insert(lowestIds, id)
			end
		end
	end

	local deltas: { [string]: number } = {}
	local outcome: "correct" | "false"
	local winnerId: string? = nil
	local nextDealer: string? = nil

	if lowest == nil or callerHand < lowest then
		-- correct: the caller is lower than every other hand
		outcome = "correct"
		winnerId = callerId
		nextDealer = callerId
		deltas[callerId] = if callerHand < 0 then callerHand else 0
		for id, value in hands do
			if id ~= callerId then
				deltas[id] = value
			end
		end
	else
		-- false: at least one other player ties or beats the caller
		outcome = "false"
		deltas[callerId] = cfg.falsePenalty
		local single = #lowestIds == 1
		if single then
			winnerId = lowestIds[1]
			nextDealer = winnerId
		end
		for id, value in hands do
			if id ~= callerId then
				deltas[id] = if single and id == winnerId then 0 else value
			end
		end
	end

	-- new totals, resets, eliminations
	local newTotals: Totals = {}
	local eliminated: { string } = {}
	local stillIn: { string } = {}
	for id, before in totals do
		local delta = deltas[id] or 0
		local after = Rules.applyResets(before + delta, cfg)
		newTotals[id] = after
		if Rules.isEliminated(after, cfg) then
			table.insert(eliminated, id)
		else
			table.insert(stillIn, id)
		end
	end
	table.sort(eliminated)

	-- everyone left went out in the same round: sudden death from 99
	local suddenDeath = false
	if #stillIn == 0 and #eliminated > 0 then
		suddenDeath = true
		for _, id in eliminated do
			newTotals[id] = Rules.SUDDEN_DEATH_SCORE
		end
		eliminated = {}
	end

	local matchWinner: string? = nil
	if not suddenDeath and #stillIn == 1 then
		matchWinner = stillIn[1]
	end

	return {
		outcome = outcome,
		callerId = callerId,
		winnerId = winnerId,
		deltas = deltas,
		totals = newTotals,
		eliminated = eliminated,
		nextDealer = nextDealer,
		suddenDeath = suddenDeath,
		matchWinner = matchWinner,
	}
end

return table.freeze(Rules)
