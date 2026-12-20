--!strict
--[[
	TEMPORARY test client for phase 1, until the real table UI (phase 2) replaces it.
	It prints your view of the table to the Output window and lets you play with the keyboard:

	  J  join the table          N  start a match / deal the next round
	  1-6  pick or unpick a card in your hand (shown in the Output)
	  T  throw the picked cards  D  grab from the draw pile
	  G  grab the lowest card of the last throw
	  C  call nuts
	  X  cheat test: send requests the server must refuse (use it on your own turn)

	Delete this file when phase 2 adds the real UI.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserInputService = game:GetService("UserInputService")

local Rules = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Rules")) :: any
local remotes = ReplicatedStorage:WaitForChild("Remotes")
local action = remotes:WaitForChild("TableAction") :: RemoteEvent
local stateEvent = remotes:WaitForChild("TableState") :: RemoteEvent

local view: any = nil
local names: { [string]: string } = {}
local picked: { [number]: boolean } = {}

local function show()
	if not view then
		return
	end
	local hand = {}
	for i, c in view.hand do
		table.insert(hand, (if picked[i] then "[" .. c .. "]" else c))
	end
	local scores = {}
	for _, p in view.players do
		table.insert(
			scores,
			string.format("%s %d%s", names[p.id] or p.id, p.score, if p.out then " (out)" else "")
		)
	end
	print(
		string.format(
			"[Nuts] round %d · %s · turn: %s%s",
			view.round,
			view.phase,
			names[view.turn] or view.turn,
			if view.turn == view.me then " (you)" else ""
		)
	)
	print(
		string.format(
			"[Nuts] hand: %s  (value %d)%s",
			table.concat(hand, " "),
			view.handValue,
			if view.canCall then "  · you may call (C)" else ""
		)
	)
	print(
		string.format(
			"[Nuts] last throw: %s · draw pile: %d · scores: %s",
			table.concat(view.lastThrow, " "),
			view.deckCount,
			table.concat(scores, ", ")
		)
	)
	if view.result and (view.phase == "reveal" or view.phase == "over") then
		local r = view.result
		print(
			string.format(
				"[Nuts] %s called: %s nuts%s",
				names[r.callerId] or r.callerId,
				r.outcome,
				if r.suddenDeath then " · SUDDEN DEATH at 99" else ""
			)
		)
	end
	if view.winner then
		print("[Nuts] " .. (names[view.winner] or view.winner) .. " wins the match. Press N for a new one.")
	end
end

stateEvent.OnClientEvent:Connect(function(msg: any)
	if msg.names then
		names = msg.names
	end
	if msg.view then
		if not view or view.round ~= msg.view.round or #msg.view.hand ~= #view.hand then
			picked = {}
		end
		view = msg.view
	end
	if msg.error then
		warn("[Nuts] " .. msg.error)
	end
	show()
end)

local keys: { [Enum.KeyCode]: number } = {
	[Enum.KeyCode.One] = 1,
	[Enum.KeyCode.Two] = 2,
	[Enum.KeyCode.Three] = 3,
	[Enum.KeyCode.Four] = 4,
	[Enum.KeyCode.Five] = 5,
	[Enum.KeyCode.Six] = 6,
}

-- X: send requests a cheating client might send, one by one, slower than the rate limit.
-- Every line should be followed by a refusal from the server and the hand must not change.
local function cheatTest()
	if not view or view.phase ~= "throw" or view.turn ~= view.me then
		warn("[cheat test] start it on your own turn, before you throw")
		return
	end
	local hand = table.clone(view.hand)
	local notMine = nil
	for _, c in Rules.newDeck() do
		if not table.find(hand, c) then
			notMine = c
			break
		end
	end
	local otherRank = nil
	for _, c in hand do
		if Rules.rank(c) ~= Rules.rank(hand[1]) then
			otherRank = c
			break
		end
	end
	local tries: { { any } } = {
		{ "throw a card you don't have", "throw", { notMine } },
		{ "throw junk instead of cards", "throw", "nope" },
		{ "throw five cards", "throw", { hand[1], hand[2], hand[3], hand[4], hand[5] } },
		{ "throw the same card twice", "throw", { hand[1], hand[1] } },
		{ "throw two different ranks", "throw", { hand[1], otherRank } },
		{ "grab before throwing", "grab", "deck" },
		{ "call before your first grab", "call" },
		{ "deal a new round mid-round", "next" },
		{ "start a new match mid-match", "start" },
		{ "an unknown action", "win" },
	}
	task.spawn(function()
		for i, t in tries do
			print(("[cheat test] %d. %s"):format(i, t[1]))
			action:FireServer(t[2], t[3], t[4])
			task.wait(0.4)
		end
		print("[cheat test] 11. spam: 20 grabs at once (at most one answer expected)")
		for _ = 1, 20 do
			action:FireServer("grab", "deck")
		end
		task.wait(0.4)
		local same = #view.hand == #hand
		for i, c in hand do
			same = same and view.hand[i] == c
		end
		print(
			"[cheat test] hand unchanged: "
				.. tostring(same)
				.. ", still your turn: "
				.. tostring(view.turn == view.me)
		)
		print("[cheat test] 12. out of turn: throw, draw, then throw again at once")
		action:FireServer("throw", { view.hand[1] })
		task.wait(0.3)
		action:FireServer("grab", "deck")
		task.wait(0.2)
		action:FireServer("throw", { view.hand[1] })
		task.wait(0.4)
		print("[cheat test] done")
	end)
end

UserInputService.InputBegan:Connect(function(input: InputObject, processed: boolean)
	if processed then
		return
	end
	local k = input.KeyCode
	if k == Enum.KeyCode.J then
		action:FireServer("join")
	elseif k == Enum.KeyCode.N then
		action:FireServer(if view and view.phase == "reveal" then "next" else "start")
	elseif keys[k] and view and view.hand[keys[k]] then
		picked[keys[k]] = not picked[keys[k]] or nil
		show()
	elseif k == Enum.KeyCode.T and view then
		local cards = {}
		for i, c in view.hand do
			if picked[i] then
				table.insert(cards, c)
			end
		end
		action:FireServer("throw", cards)
	elseif k == Enum.KeyCode.D then
		action:FireServer("grab", "deck")
	elseif k == Enum.KeyCode.G and view and #view.lastThrow > 0 then
		local lowest = view.lastThrow[1]
		for _, c in view.lastThrow do
			if Rules.cardValue(c) < Rules.cardValue(lowest) then
				lowest = c
			end
		end
		action:FireServer("grab", "throw", lowest)
	elseif k == Enum.KeyCode.C then
		action:FireServer("call")
	elseif k == Enum.KeyCode.X then
		cheatTest()
	end
end)

print("[Nuts] test client ready for " .. Players.LocalPlayer.DisplayName .. ": press J to join, N to start")
