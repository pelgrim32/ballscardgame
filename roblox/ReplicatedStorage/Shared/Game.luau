--!strict
--[[
	Nuts game state: one table, from dealing to the end of a match.

	Pure Luau like Rules.luau: no Roblox services, so it is tested outside Studio
	(tests/game.spec.luau). Only the server owns a State and changes it; clients get
	a view from Game.viewFor that hides other players' hands until the reveal.

	Every action returns (true) or (false, reason). The server sends the reason back
	to the player who tried the move.

	Turn: at the start of your turn you either call nuts, or throw (one card or a
	set of the same rank) and then grab exactly one card: the top of the draw pile,
	or any one card of the previous player's throw.
]]

local Rules = require("./Rules")

local Game = {}

export type Card = Rules.Card
export type Phase = "throw" | "grab" | "reveal" | "over"

export type Player = {
	id: string,
	score: number,
	out: boolean,
}

export type State = {
	players: { Player },
	config: Rules.Config,
	round: number,
	dealer: number,
	turn: number,
	phase: Phase,
	hands: { [string]: { Card } },
	deck: { Card },
	discard: { Card },
	lastThrow: { Card },
	pending: { Card },
	turnsTaken: { [string]: number },
	result: Rules.RoundResult?,
	sudden: boolean,
	winner: string?,
	rng: () -> number,
}

export type View = {
	round: number,
	phase: Phase,
	turn: string,
	dealer: string,
	me: string,
	hand: { Card },
	handValue: number,
	canCall: boolean,
	players: { { id: string, score: number, out: boolean, cards: number, hand: { Card }? } },
	deckCount: number,
	lastThrow: { Card },
	pending: { Card },
	result: Rules.RoundResult?,
	sudden: boolean,
	winner: string?,
}

-- A small seeded random generator (the same results in Studio, Lune and Luau),
-- so a match can be replayed from its seed when hunting bugs.
function Game.newRng(seed: number): () -> number
	local state = math.floor(math.abs(seed)) % 2147483647
	if state == 0 then
		state = 1
	end
	return function(): number
		state = (state * 48271) % 2147483647
		return state / 2147483647
	end
end

local function shuffle(list: { Card }, rng: () -> number)
	for i = #list, 2, -1 do
		local j = math.floor(rng() * i) + 1
		list[i], list[j] = list[j], list[i]
	end
end

local function indexOf(list: { any }, value: any): number?
	for i, v in list do
		if v == value then
			return i
		end
	end
	return nil
end

local function nextAlive(state: State, from: number): number
	local n = #state.players
	for k = 1, n do
		local i = (from - 1 + k) % n + 1
		if not state.players[i].out then
			return i
		end
	end
	return from
end

local function alive(state: State): { Player }
	local list = {}
	for _, p in state.players do
		if not p.out then
			table.insert(list, p)
		end
	end
	return list
end

function Game.currentPlayer(state: State): string
	return state.players[state.turn].id
end

-- A new match. Seats are in the order given; the first dealer is random.
function Game.new(playerIds: { string }, seed: number, config: Rules.Config?): State
	assert(#playerIds >= 2 and #playerIds <= 6, "Nuts is for 2 to 6 players")
	local rng = Game.newRng(seed)
	local players = {}
	for _, id in playerIds do
		table.insert(players, { id = id, score = 0, out = false })
	end
	return {
		players = players,
		config = config or Rules.STANDARD,
		round = 0,
		dealer = math.floor(rng() * #players) + 1,
		turn = 1,
		phase = "reveal",
		hands = {},
		deck = {},
		discard = {},
		lastThrow = {},
		pending = {},
		turnsTaken = {},
		result = nil,
		sudden = false,
		winner = nil,
		rng = rng,
	}
end

-- Deal a round: shuffle, 5 cards each starting after the dealer, one card face up
-- for the first player to grab from, and the player after the dealer starts.
function Game.startRound(state: State): (boolean, string?)
	if state.phase ~= "reveal" then
		return false, "The round is still going."
	end
	state.round += 1
	state.deck = Rules.newDeck()
	shuffle(state.deck, state.rng)
	state.hands = {}
	for _, p in alive(state) do
		state.hands[p.id] = {}
	end
	local seat = state.dealer
	for _ = 1, state.config.handSize * #alive(state) do
		seat = nextAlive(state, seat)
		table.insert(state.hands[state.players[seat].id], table.remove(state.deck) :: Card)
	end
	state.lastThrow = { table.remove(state.deck) :: Card }
	state.discard = {}
	state.pending = {}
	state.turnsTaken = {}
	state.result = nil
	state.turn = nextAlive(state, state.dealer)
	state.phase = "throw"
	return true, nil
end

function Game.canCall(state: State, id: string): boolean
	if state.phase ~= "throw" or Game.currentPlayer(state) ~= id then
		return false
	end
	if (state.turnsTaken[id] or 0) < 1 then
		return false
	end
	return Rules.canCall(state.hands[id], state.config)
end

function Game.throw(state: State, id: string, cards: { Card }): (boolean, string?)
	if state.phase ~= "throw" and state.phase ~= "grab" then
		return false, "The round is over."
	elseif Game.currentPlayer(state) ~= id then
		return false, "It's not your turn."
	elseif state.phase ~= "throw" then
		return false, "You've thrown already. Grab a card now."
	end
	local hand = state.hands[id]
	local seen: { [Card]: boolean } = {}
	for _, c in cards do
		if seen[c] or not indexOf(hand, c) then
			return false, "You can only throw cards from your hand."
		end
		seen[c] = true
	end
	if not Rules.isValidThrow(cards, state.config) then
		return false, "Throw one card, or up to 4 cards of the same rank."
	end
	for _, c in cards do
		table.remove(hand, indexOf(hand, c) :: number)
	end
	state.pending = table.clone(cards)
	state.phase = "grab"
	return true, nil
end

-- source "deck": the top of the draw pile. source "throw": `card` from the previous player's throw.
function Game.grab(state: State, id: string, source: string, card: Card?): (boolean, string?)
	if state.phase ~= "throw" and state.phase ~= "grab" then
		return false, "The round is over."
	elseif Game.currentPlayer(state) ~= id then
		return false, "It's not your turn."
	elseif state.phase ~= "grab" then
		return false, "Throw first, then grab a card."
	end
	local hand = state.hands[id]
	if source == "throw" then
		local at = if card then indexOf(state.lastThrow, card) else nil
		if not at then
			return false, "That card isn't in the last throw."
		end
		table.insert(hand, table.remove(state.lastThrow, at :: number) :: Card)
	elseif source == "deck" then
		if #state.deck == 0 then
			-- reshuffle every thrown card except the latest throw into a new draw pile
			state.deck = state.discard
			state.discard = {}
			shuffle(state.deck, state.rng)
		end
		if #state.deck == 0 then
			return false, "The draw pile is empty; grab from the last throw."
		end
		table.insert(hand, table.remove(state.deck) :: Card)
	else
		return false, "Grab from the draw pile or the last throw."
	end
	for _, c in state.lastThrow do
		table.insert(state.discard, c)
	end
	state.lastThrow = state.pending
	state.pending = {}
	state.turnsTaken[id] = (state.turnsTaken[id] or 0) + 1
	state.turn = nextAlive(state, state.turn)
	state.phase = "throw"
	return true, nil
end

function Game.call(state: State, id: string): (boolean, string?)
	if not Game.canCall(state, id) then
		return false, "Call at the start of your turn, with 5 or less, after holding your hand for a turn."
	end
	local values: Rules.HandValues = {}
	local totals: Rules.Totals = {}
	for _, p in alive(state) do
		values[p.id] = Rules.handValue(state.hands[p.id], state.config)
		totals[p.id] = p.score
	end
	local res = Rules.scoreRound(id, values, totals, state.config)
	for _, p in alive(state) do
		p.score = res.totals[p.id]
		if table.find(res.eliminated, p.id) then
			p.out = true
		end
	end
	if res.suddenDeath then
		state.sudden = true
	end
	-- next dealer: the round winner if still in, otherwise a random player still in
	local dealerIndex: number? = nil
	if res.nextDealer then
		for i, p in state.players do
			if p.id == res.nextDealer and not p.out then
				dealerIndex = i
			end
		end
	end
	if not dealerIndex then
		local stillIn: { number } = {}
		for i, p in state.players do
			if not p.out then
				table.insert(stillIn, i)
			end
		end
		dealerIndex = stillIn[math.floor(state.rng() * #stillIn) + 1]
	end
	state.dealer = dealerIndex :: number
	state.result = res
	if res.matchWinner then
		state.winner = res.matchWinner
		state.phase = "over"
	else
		state.phase = "reveal"
	end
	return true, nil
end

-- What one player may see. Other hands stay hidden until the reveal.
function Game.viewFor(state: State, id: string): View
	local showAll = state.phase == "reveal" or state.phase == "over"
	local players = {}
	for _, p in state.players do
		local hand = state.hands[p.id]
		table.insert(players, {
			id = p.id,
			score = p.score,
			out = p.out,
			cards = if hand then #hand else 0,
			hand = if showAll and hand then table.clone(hand) else nil,
		})
	end
	local mine = state.hands[id] or {}
	return {
		round = state.round,
		phase = state.phase,
		turn = Game.currentPlayer(state),
		dealer = state.players[state.dealer].id,
		me = id,
		hand = table.clone(mine),
		handValue = Rules.handValue(mine, state.config),
		canCall = Game.canCall(state, id),
		players = players,
		deckCount = #state.deck,
		lastThrow = table.clone(state.lastThrow),
		pending = table.clone(state.pending),
		result = state.result,
		sudden = state.sudden,
		winner = state.winner,
	}
end

-- Every card is somewhere exactly once: used by the tests after every move.
function Game.cardCount(state: State): number
	local n = #state.deck + #state.discard + #state.lastThrow + #state.pending
	for _, hand in state.hands do
		n += #hand
	end
	return n
end

return table.freeze(Game)
