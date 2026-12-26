extends Node3D

const CharacterInstanceScript := preload("res://generated/characters/character_instance.gd")

var char_inst: Node3D
var target_pos := Vector3.ZERO
var target_ry := 0.0
var _last_anim := ""
var _sitting := false


func setup(profile: Dictionary) -> void:
	char_inst = Node3D.new()
	char_inst.set_script(CharacterInstanceScript)
	char_inst.gender = profile.get("gender", "male")
	char_inst.outfit_name = profile.get("outfit_name", "Casual")
	char_inst.skin_tone_name = profile.get("skin_tone_name", "Chocolate")
	char_inst.hair_color_name = profile.get("hair_color_name", "Black")
	# Not yet part of the backend's player profile schema, so another
	# player's chosen clothing color never actually reaches here today; this
	# just means it starts working for free once that column exists.
	char_inst.clothing_color_name = profile.get("clothing_color_name", "")
	add_child(char_inst)


func update_state(x: float, y: float, z: float, ry: float, anim: String) -> void:
	target_pos = Vector3(x, y, z)
	target_ry = ry
	if anim == _last_anim:
		return
	_last_anim = anim
	if char_inst == null:
		return
	# "Sit" isn't a real clip; it's the sentinel player.gd sends while
	# seated, since this is the only per-frame state the network layer
	# replicates. Mirror the same bone-posed seat (not just the idle
	# animation) other players see locally.
	if anim == "Sit":
		_sitting = true
		if char_inst.has_method("sit_pose"):
			char_inst.sit_pose()
		return
	if _sitting:
		_sitting = false
		if char_inst.has_method("stand_pose"):
			char_inst.stand_pose()
	if char_inst.has_method("play"):
		char_inst.play(anim)


func _process(delta: float) -> void:
	# Cap the delta used for smoothing: when a frame stalls (e.g. heavy load from
	# running multiple game instances at once), an uncapped lerp factor hits 1.0
	# and the remote player snaps straight to the latest network position instead
	# of gliding there, which reads as teleporting. Capping it means a stall just
	# spreads the catch-up over the next few frames instead of snapping in one.
	var smooth_delta := minf(delta, 0.05)
	# While sitting, snap straight to the seat instead of lerping: the seat
	# position/rotation is exact (computed from the chair's own geometry),
	# so gliding into it just looks like sliding across the floor first.
	if _sitting:
		global_position = target_pos
		rotation.y = target_ry
		return
	global_position = global_position.lerp(target_pos, clamp(smooth_delta * 10.0, 0.0, 1.0))
	rotation.y = lerp_angle(rotation.y, target_ry, clamp(smooth_delta * 10.0, 0.0, 1.0))
