--!strict
--[[
	Phase 1: one Nuts table, run entirely by the server.

	Clients send requests through ReplicatedStorage.Remotes.TableAction:
	  "join" | "start" | "throw" {cards} | "grab" "deck" | "grab" "throw" card | "call" | "next"
	The server checks every request (is it your seat and your turn, are the cards yours,
	is the move legal, not too many requests), applies it with Game, and sends every
	seated player their own view through Remotes.TableState. Other hands stay hidden
	until the reveal. Empty seats are filled with bots up to 4 players.

	Phase 3 replaces this single table with several tables in the lounge.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Game = require(Shared:WaitForChild("Game")) :: any
local Bot = require(Shared:WaitForChild("Bot")) :: any

local MAX_SEATS = 6
local FILL_TO = 4
local BOT_DELAY = 0.8 -- seconds between bot moves, so players can follow them
local NEXT_ROUND_DELAY = 8 -- the next round deals itself after the reveal
local MIN_GAP = 0.15 -- seconds between requests from one player

local remotes = Instance.new("Folder")
remotes.Name = "Remotes"
local actionEvent = Instance.new("RemoteEvent")
actionEvent.Name = "TableAction"
actionEvent.Parent = remotes
local stateEvent = Instance.new("RemoteEvent")
stateEvent.Name = "TableState"
stateEvent.Parent = remotes
remotes.Parent = ReplicatedStorage

local seats: { string } = {} -- player ids in seat order: "u<UserId>" for people, "bot<n>" for bots
local bots: { [string]: string } = {} -- id -> bot level
local state: any = nil
local lastRequest: { [Player]: number } = {}
local botsRunning = false

local function idOf(player: Player): string
	return "u" .. tostring(player.UserId)
end

local function playerOf(id: string): Player?
	for _, p in Players:GetPlayers() do
		if idOf(p) == id then
			return p
		end
	end
	return nil
end

local function names(): { [string]: string }
	local out = {}
	for _, id in seats do
		local p = playerOf(id)
		out[id] = if p then p.DisplayName elseif bots[id] then "Bot " .. string.sub(id, 4) else id
	end
	return out
end

-- send every seated person their own view; `errorFor` gets `message` as an error line
local function broadcast(errorFor: Player?, message: string?)
	local n = names()
	for _, id in seats do
		local p = playerOf(id)
		if p then
			stateEvent:FireClient(p, {
				seats = seats,
				names = n,
				view = if state then Game.viewFor(state, id) else nil,
				error = if p == errorFor then message else nil,
			})
		end
	end
	-- someone who hasn't joined gets the seat list, so they can see the table
	if errorFor and not table.find(seats, idOf(errorFor)) then
		stateEvent:FireClient(errorFor, { seats = seats, names = n, error = message })
	end
end

local runBots: () -> () -- defined below; deals and bots call each other

local scheduledRound = 0
local function scheduleNextRound()
	if not state or state.phase ~= "reveal" then
		return
	end
	local round = state.round
	if scheduledRound == round then
		return
	end
	scheduledRound = round
	task.delay(NEXT_ROUND_DELAY, function()
		if state and state.phase == "reveal" and state.round == round then
			Game.startRound(state)
			broadcast()
			runBots() -- a bot may start the new round
		end
	end)
end

function runBots()
	if botsRunning then
		return
	end
	botsRunning = true
	task.spawn(function()
		while state and (state.phase == "throw" or state.phase == "grab") do
			local id = Game.currentPlayer(state)
			local level = bots[id]
			if not level then
				break
			end
			task.wait(BOT_DELAY)
			if
				not state
				or Game.currentPlayer(state) ~= id
				or not (state.phase == "throw" or state.phase == "grab")
			then
				continue
			end
			local ok, err = Bot.play(state, id, level)
			if not ok then
				warn("[Nuts] bot " .. id .. " made an illegal move: " .. tostring(err))
				break
			end
			broadcast()
		end
		botsRunning = false
		scheduleNextRound()
	end)
end

local function startMatch(): (boolean, string?)
	-- people stay seated; bots from the last match leave, new ones fill up to FILL_TO
	local people = {}
	for _, id in seats do
		if not bots[id] and playerOf(id) then
			table.insert(people, id)
		end
	end
	seats = people
	bots = {}
	local n = 0
	while #seats < FILL_TO do
		n += 1
		local id = "bot" .. n
		table.insert(seats, id)
		bots[id] = if n % 3 == 1 then "normal" elseif n % 3 == 2 then "easy" else "hard"
	end
	state = Game.new(seats, os.time())
	return Game.startRound(state)
end

-- copy a list of card strings from a client, refusing anything odd
local function cardList(arg: any): { string }?
	if typeof(arg) ~= "table" then
		return nil
	end
	local out = {}
	for i = 1, 4 do
		local c = arg[i]
		if c == nil then
			break
		end
		if typeof(c) ~= "string" or #c > 5 then
			return nil
		end
		out[i] = c
	end
	if #out == 0 or arg[5] ~= nil then
		return nil
	end
	return out
end

actionEvent.OnServerEvent:Connect(function(player: Player, action: any, arg: any, arg2: any)
	local now = os.clock()
	if lastRequest[player] and now - lastRequest[player] < MIN_GAP then
		return
	end
	lastRequest[player] = now
	if typeof(action) ~= "string" then
		return
	end

	local id = idOf(player)
	local seated = table.find(seats, id) ~= nil
	local running = state ~= nil and state.phase ~= "over"
	local ok, err = true, nil

	if action == "join" then
		if seated then
			ok = true
		elseif running then
			ok, err = false, "A match is running. You can join the next one."
		elseif #seats >= MAX_SEATS then
			ok, err = false, "The table is full."
		else
			table.insert(seats, id)
		end
	elseif action == "start" then
		if not seated then
			ok, err = false, "Join the table first."
		elseif running then
			ok, err = false, "A match is already running."
		else
			ok, err = startMatch()
		end
	elseif not seated or not state then
		ok, err = false, "You're not playing at this table."
	elseif action == "throw" then
		local cards = cardList(arg)
		if not cards then
			ok, err = false, "Pick 1 to 4 cards to throw."
		else
			ok, err = Game.throw(state, id, cards)
		end
	elseif action == "grab" then
		if arg == "deck" then
			ok, err = Game.grab(state, id, "deck", nil)
		elseif arg == "throw" and typeof(arg2) == "string" and #arg2 <= 5 then
			ok, err = Game.grab(state, id, "throw", arg2)
		else
			ok, err = false, "Grab from the draw pile or the last throw."
		end
	elseif action == "call" then
		ok, err = Game.call(state, id)
	elseif action == "next" then
		ok, err = Game.startRound(state)
	else
		return
	end

	broadcast(if ok then nil else player, err)
	if ok then
		runBots()
		scheduleNextRound()
	end
end)

-- someone leaving mid-match: a bot takes over their seat so the others can finish
Players.PlayerRemoving:Connect(function(player: Player)
	lastRequest[player] = nil
	local id = idOf(player)
	if not table.find(seats, id) then
		return
	end
	if state and state.phase ~= "over" then
		bots[id] = "normal"
		broadcast()
		runBots()
	else
		table.remove(seats, table.find(seats, id) :: number)
		broadcast()
	end
end)

print("[Nuts] table server ready")
