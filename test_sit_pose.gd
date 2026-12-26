extends Node3D

# Standalone harness for tuning CharacterInstance.sit_pose() without going
# through the full multiplayer flow (sign-in, map load, chair detection).
# Delete this scene + script once the sit pose is finalized.

const CharacterInstanceScript := preload("res://generated/characters/character_instance.gd")
const CHAIR_PATH := "res://assets/Models/chairModernFrameCushion.glb"
const CHAIR_SCALE := 4.0  # matches how this chair is scaled in main_map/room

const CHAIR_POS := Vector3(0, 0, 0)
const CHAIR_YAW := 0.0
const STAND_POS := Vector3(1.5, 0, 0)

var character: Node3D
var chair: Node3D
var cam: Camera3D
var info_label: Label
var side_view := false
var front_view := false


func _ready() -> void:
	_build_world()
	_build_chair()
	_build_character()
	_build_camera()
	_build_ui()


func _build_world() -> void:
	var env := WorldEnvironment.new()
	var e := Environment.new()
	e.background_mode = Environment.BG_COLOR
	e.background_color = Color(0.55, 0.65, 0.75)
	e.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	e.ambient_light_color = Color(0.6, 0.6, 0.65)
	e.ambient_light_energy = 1.0
	env.environment = e
	add_child(env)

	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, -30, 0)
	sun.light_energy = 1.2
	sun.shadow_enabled = true
	add_child(sun)

	var ground := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(10, 10)
	ground.mesh = plane
	add_child(ground)


func _build_chair() -> void:
	var scene: PackedScene = load(CHAIR_PATH)
	chair = scene.instantiate()
	chair.position = CHAIR_POS
	chair.rotation.y = CHAIR_YAW
	chair.scale = Vector3.ONE * CHAIR_SCALE
	add_child(chair)


func _build_character() -> void:
	character = Node3D.new()
	character.set_script(CharacterInstanceScript)
	character.gender = "female"
	character.outfit_name = "Casual"
	character.skin_tone_name = "Chocolate"
	character.hair_color_name = "Black"
	character.position = STAND_POS
	add_child(character)
	character.stand_pose()


func _build_camera() -> void:
	cam = Camera3D.new()
	add_child(cam)
	cam.current = true
	_frame_camera()


# Anchored on the CHAIR (which never moves), not the character -- a camera
# that recenters on the character hides any actual left/right or up/down
# shift in her seat position, since she always ends up dead-center in frame
# either way. Anchoring on a fixed point makes her position relative to the
# chair (centered, off to one side, etc.) directly visible on screen.
func _frame_camera() -> void:
	var focus: Vector3 = chair.global_position + Vector3(0, 0.9, 0)
	var fwd := Vector3(sin(chair.global_rotation.y), 0, cos(chair.global_rotation.y))
	var lateral := Vector3(fwd.z, 0, -fwd.x)
	var offset: Vector3
	if front_view:
		offset = fwd * 3.0 + Vector3(0, 0.1, 0)
	elif side_view:
		offset = lateral * 2.6 + Vector3(0, 0.3, 0)
	else:
		offset = (lateral * 1.6 + fwd * 2.2) + Vector3(0, 0.6, 0)
	cam.global_position = focus + offset
	cam.look_at(focus, Vector3.UP)


func _build_ui() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)

	var vbox := VBoxContainer.new()
	vbox.position = Vector2(20, 20)
	layer.add_child(vbox)

	var sit_btn := Button.new()
	sit_btn.text = "Sit"
	sit_btn.pressed.connect(_do_sit)
	vbox.add_child(sit_btn)

	var stand_btn := Button.new()
	stand_btn.text = "Stand"
	stand_btn.pressed.connect(_do_stand)
	vbox.add_child(stand_btn)

	var gender_btn := Button.new()
	gender_btn.text = "Toggle Gender"
	gender_btn.pressed.connect(_toggle_gender)
	vbox.add_child(gender_btn)

	var outfit_btn := Button.new()
	outfit_btn.text = "Toggle Outfit"
	outfit_btn.pressed.connect(_toggle_outfit)
	vbox.add_child(outfit_btn)

	var view_btn := Button.new()
	view_btn.text = "Toggle Side View"
	view_btn.pressed.connect(_toggle_view)
	vbox.add_child(view_btn)

	var front_btn := Button.new()
	front_btn.text = "Front View (centering check)"
	front_btn.pressed.connect(_toggle_front_view)
	vbox.add_child(front_btn)

	var bones_btn := Button.new()
	bones_btn.text = "Print Bones"
	bones_btn.pressed.connect(_print_bones)
	vbox.add_child(bones_btn)

	var aabb_btn := Button.new()
	aabb_btn.text = "Print Chair AABB"
	aabb_btn.pressed.connect(func(): print(_world_aabb(chair, chair.get_parent().global_transform, AABB())))
	vbox.add_child(aabb_btn)

	var anims_btn := Button.new()
	anims_btn.text = "Print Animations"
	anims_btn.pressed.connect(_print_animations)
	vbox.add_child(anims_btn)

	info_label = Label.new()
	vbox.add_child(info_label)
	_update_info()


# Mirrors main.gd's _world_aabb / _estimate_seat so the test rig sits the
# character the same way the real game does, scale included.
func _world_aabb(node: Node, xform: Transform3D, box: AABB) -> AABB:
	var has_box := box.size != Vector3.ZERO or box.position != Vector3.ZERO
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		if mi.mesh:
			var lb: AABB = mi.mesh.get_aabb()
			var t: Transform3D = xform * mi.transform
			var corners: Array[Vector3] = [
				Vector3(0, 0, 0), Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(0, 0, 1),
				Vector3(1, 1, 0), Vector3(1, 0, 1), Vector3(0, 1, 1), Vector3(1, 1, 1),
			]
			for c in corners:
				var p: Vector3 = t * (lb.position + lb.size * c)
				if has_box:
					box = box.expand(p)
				else:
					box = AABB(p, Vector3.ZERO)
					has_box = true
	var child_xform := xform
	if node is Node3D:
		child_xform = xform * (node as Node3D).transform
	for child in node.get_children():
		box = _world_aabb(child, child_xform, box)
	return box


const SEAT_UP_OFFSET := 0.2

func _estimate_seat() -> Dictionary:
	var box := _world_aabb(chair, chair.get_parent().global_transform, AABB())
	var seat_frac := 0.46
	var depth := minf(box.size.x, box.size.z)
	var fwd := Vector3(sin(chair.global_rotation.y), 0, cos(chair.global_rotation.y))
	var yaw := chair.global_rotation.y
	# box.position.x/.z + half the box size is already the chair footprint's
	# own horizontal center -- no left/right nudge needed to be centered on it.
	var seat_pos := Vector3(
		box.position.x + box.size.x * 0.5,
		box.position.y + box.size.y * seat_frac,
		box.position.z + box.size.z * 0.5,
	) + fwd * depth * -0.05 + Vector3.UP * SEAT_UP_OFFSET
	return {"position": seat_pos, "yaw": yaw}


func _do_sit() -> void:
	var seat := _estimate_seat()
	var drop: float = character.sit_hip_drop()
	var seat_pos: Vector3 = seat["position"]
	character.position = Vector3(seat_pos.x, seat_pos.y - drop, seat_pos.z)
	character.rotation.y = seat["yaw"]
	character.sit_pose()
	print("Seated (centered x/z, up offset=", SEAT_UP_OFFSET, ") at: ", character.global_position)
	_frame_camera()


func _do_stand() -> void:
	character.position = STAND_POS
	character.rotation.y = 0.0
	character.stand_pose()
	_frame_camera()


func _toggle_gender() -> void:
	character.gender = "male" if character.gender == "female" else "female"
	character.build()
	_update_info()


func _toggle_outfit() -> void:
	character.outfit_name = "Casual2" if character.outfit_name == "Casual" else "Casual"
	character.build()
	_update_info()


func _toggle_view() -> void:
	side_view = not side_view
	front_view = false
	_frame_camera()


func _toggle_front_view() -> void:
	front_view = not front_view
	_frame_camera()


func _print_bones() -> void:
	var skel: Skeleton3D = character.skeleton
	if skel == null:
		print("No skeleton found")
		return
	print("Bone count: ", skel.get_bone_count())
	for i in range(skel.get_bone_count()):
		print(i, ": ", skel.get_bone_name(i), "  parent=", skel.get_bone_parent(i))
	print("find UpperLeg.L = ", skel.find_bone("UpperLeg.L"))
	print("find LowerLeg.L = ", skel.find_bone("LowerLeg.L"))
	print("find LowerLeg.L_end = ", skel.find_bone("LowerLeg.L_end"))
	print("find Foot.L = ", skel.find_bone("Foot.L"))


func _print_animations() -> void:
	var ap: AnimationPlayer = character.anim_player
	if ap == null:
		print("No anim player found")
		return
	print("Current animation: ", ap.current_animation)
	print("Autoplay: ", ap.autoplay)
	for n in ap.get_animation_list():
		print(" - ", n)


func _update_info() -> void:
	info_label.text = "Gender: %s | Outfit: %s" % [character.gender, character.outfit_name]
