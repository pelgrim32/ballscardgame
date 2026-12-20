--!strict
-- Server entry point. For now it only proves that Script Sync (or Rojo) works:
-- when you press Play in Studio, the Output window shows the line below.
-- The game server (tables, turns, scoring) is built here in phase 1 of the plan.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Rules = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Rules"))

print(
	string.format(
		"[Nuts] server ready: %d-card deck, call at %d or less",
		#Rules.newDeck(),
		Rules.STANDARD.callMax
	)
)
