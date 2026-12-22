extends Node3D

const CharacterInstanceScript := preload("res://generated/characters/character_instance.gd")

var char_inst: Node3D
var target_pos := Vector3.ZERO
var target_ry := 0.0
var _last_anim := ""


func setup(profile: Dictionary) -> void:
	char_inst = Node3D.new()
	char_inst.set_script(CharacterInstanceScript)
	char_inst.gender = profile.get("gender", "male")
	char_inst.outfit_name = profile.get("outfit_name", "Casual")
	char_inst.skin_tone_name = profile.get("skin_tone_name", "Chocolate")
	char_inst.hair_color_name = profile.get("hair_color_name", "Black")
	add_child(char_inst)


func update_state(x: float, y: float, z: float, ry: float, anim: String) -> void:
	target_pos = Vector3(x, y, z)
	target_ry = ry
	if anim != _last_anim:
		_last_anim = anim
		if char_inst and char_inst.has_method("play"):
			char_inst.play(anim)


func _process(delta: float) -> void:
	# Cap the delta used for smoothing: when a frame stalls (e.g. heavy load from
	# running multiple game instances at once), an uncapped lerp factor hits 1.0
	# and the remote player snaps straight to the latest network position instead
	# of gliding there, which reads as teleporting. Capping it means a stall just
	# spreads the catch-up over the next few frames instead of snapping in one.
	var smooth_delta := minf(delta, 0.05)
	global_position = global_position.lerp(target_pos, clamp(smooth_delta * 10.0, 0.0, 1.0))
	rotation.y = lerp_angle(rotation.y, target_ry, clamp(smooth_delta * 10.0, 0.0, 1.0))
