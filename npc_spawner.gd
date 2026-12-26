extends Node3D
# A marker, not a live object: place one of these anywhere in main_map.tscn
# (or room.tscn) to say "spawn one NPC standing here." main.gd auto-detects
# every node using this script and spawns an NPC at its position, the same
# auto-detect-by-script approach _collect_sittable/_find_nodes_of_type use
# for chairs and cameras -- this node does nothing on its own at runtime.

@export var npc_name := ""  # leave blank to get a random, session-unique name
@export var gender := ""    # "male", "female", or blank to pick randomly
