extends Node3D

const DIRS := {
	"male": "res://generated/reference/quaternius_modular_men/glb_parts/",
	"female": "res://generated/reference/quaternius_modular_women/glb_parts/",
}
const SUFFIX := {"male": "", "female": "_F"}

const OUTFIT_NAMES := {
	"male": ["Casual", "Casual2", "Worker", "Suit", "Beach"],
	"female": ["Casual", "Formal", "Worker", "Punk", "Soldier"],
}

const PARTS := ["Head", "Body", "Legs", "Feet"]

const SKIN_TONES := [
	["Caramel", Color(0.75, 0.55, 0.40)],
	["Honey Brown", Color(0.65, 0.46, 0.32)],
	["Chestnut", Color(0.55, 0.37, 0.25)],
	["Chocolate", Color(0.42, 0.27, 0.18)],
	["Dark Chocolate", Color(0.30, 0.19, 0.13)],
	["Ebony", Color(0.18, 0.12, 0.09)],
]

const HAIR_COLORS := [
	["Black", Color(0.05, 0.05, 0.07)],
	["Brown", Color(0.35, 0.2, 0.12)],
	["Blonde", Color(0.85, 0.72, 0.35)],
	["Pink", Color(0.9, 0.5, 0.7)],
	["Blue", Color(0.25, 0.45, 0.85)],
	["Red", Color(0.7, 0.15, 0.15)],
	["Silver", Color(0.8, 0.8, 0.85)],
]

var gender := "male"
var part_choice := {"Head": 0, "Body": 0, "Legs": 0, "Feet": 0}
var skin_tone_index := 0
var hair_color_index := 0

var character_root: Node3D
var part_insts := {}

var cam_rig: Node3D
var cam: Camera3D

var _dragging := false
var _rig_yaw := 0.0
var _rig_pitch := -10.0
var _zoom := 2.6

var gender_button: Button
var part_labels := {}


func _ready() -> void:
	character_root = Node3D.new()
	character_root.name = "CharacterRoot"
	add_child(character_root)

	_build_environment()
	_build_camera_rig()
	_build_ui()
	_rebuild_character()


func _build_environment() -> void:
	var ground := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(6, 6)
	ground.mesh = plane
	ground.position = Vector3(0, -0.02, 0)
	var ground_mat := StandardMaterial3D.new()
	ground_mat.albedo_color = Color(0.3, 0.35, 0.3)
	ground.material_override = ground_mat
	add_child(ground)

	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, -30, 0)
	sun.light_energy = 1.2
	add_child(sun)

	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.55, 0.65, 0.75)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.6, 0.6, 0.65)
	env.ambient_light_energy = 0.8
	var world_env := WorldEnvironment.new()
	world_env.environment = env
	add_child(world_env)


func _build_camera_rig() -> void:
	cam_rig = Node3D.new()
	cam_rig.name = "CamRig"
	cam_rig.position = Vector3(0, 1.1, 0)
	add_child(cam_rig)

	cam = Camera3D.new()
	cam.current = true
	cam.fov = 45
	cam_rig.add_child(cam)
	_update_camera()


func _update_camera() -> void:
	cam_rig.rotation_degrees = Vector3(_rig_pitch, _rig_yaw, 0)
	cam.position = Vector3(0, 0, _zoom)
	cam.look_at(cam_rig.global_position, Vector3.UP)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT:
			_dragging = mb.pressed
		elif mb.button_index == MOUSE_BUTTON_WHEEL_UP:
			_zoom = clamp(_zoom - 0.2, 1.0, 5.0)
			_update_camera()
		elif mb.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_zoom = clamp(_zoom + 0.2, 1.0, 5.0)
			_update_camera()
	elif event is InputEventMouseMotion and _dragging:
		var mm := event as InputEventMouseMotion
		_rig_yaw -= mm.relative.x * 0.3
		_rig_pitch = clamp(_rig_pitch - mm.relative.y * 0.3, -60.0, 60.0)
		_update_camera()


func _rebuild_character() -> void:
	for c in character_root.get_children():
		c.queue_free()
	part_insts.clear()

	var dir: String = DIRS[gender]
	var suffix: String = SUFFIX[gender]
	var names: Array = OUTFIT_NAMES[gender]

	for part in PARTS:
		var outfit_name: String = names[part_choice[part]]
		var path := "%s%s_%s%s.glb" % [dir, outfit_name, part, suffix]
		var inst := (load(path) as PackedScene).instantiate()
		character_root.add_child(inst)
		part_insts[part] = inst
		if part_labels.has(part):
			part_labels[part].text = "%s: %s" % [part, outfit_name]

	_apply_skin_tone()
	_apply_hair_color()


func _tint_surfaces_under(root: Node, keyword: String, color: Color) -> void:
	if root == null:
		return
	if root is MeshInstance3D:
		var mi: MeshInstance3D = root as MeshInstance3D
		if mi.mesh:
			for i in range(mi.mesh.get_surface_count()):
				var mat: Material = mi.mesh.surface_get_material(i)
				if mat and keyword.to_lower() in mat.resource_name.to_lower():
					var dup: Material = mat.duplicate()
					dup.albedo_color = color
					mi.set_surface_override_material(i, dup)
	for c in root.get_children():
		_tint_surfaces_under(c, keyword, color)


func _apply_skin_tone() -> void:
	var color: Color = SKIN_TONES[skin_tone_index][1]
	_tint_surfaces_under(character_root, "skin", color)


func _apply_hair_color() -> void:
	var color: Color = HAIR_COLORS[hair_color_index][1]
	if part_insts.has("Head"):
		_tint_surfaces_under(part_insts["Head"], "hair", color)


func _build_ui() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)

	var panel := PanelContainer.new()
	panel.position = Vector2(16, 16)
	layer.add_child(panel)

	var outer := VBoxContainer.new()
	outer.custom_minimum_size = Vector2(280, 0)
	panel.add_child(outer)

	var title := Label.new()
	title.text = "Character Creator"
	outer.add_child(title)

	var tabs := TabContainer.new()
	tabs.custom_minimum_size = Vector2(280, 300)
	outer.add_child(tabs)

	tabs.add_child(_build_body_tab())
	tabs.add_child(_build_parts_tab())
	tabs.add_child(_build_hair_tab())

	var hint := Label.new()
	hint.text = "Drag to orbit, scroll to zoom"
	hint.modulate = Color(1, 1, 1, 0.7)
	outer.add_child(hint)


func _build_body_tab() -> Control:
	var vbox := VBoxContainer.new()
	vbox.name = "Body"

	gender_button = Button.new()
	gender_button.text = "Gender: Male"
	gender_button.pressed.connect(_on_gender_pressed)
	vbox.add_child(gender_button)

	var skin_label := Label.new()
	skin_label.text = "Skin Tone"
	vbox.add_child(skin_label)

	var skin_grid := GridContainer.new()
	skin_grid.columns = 3
	vbox.add_child(skin_grid)
	for i in range(SKIN_TONES.size()):
		var sw: ColorRect = ColorRect.new()
		sw.color = SKIN_TONES[i][1]
		sw.custom_minimum_size = Vector2(40, 28)
		var btn := Button.new()
		btn.text = SKIN_TONES[i][0]
		btn.pressed.connect(_on_skin_tone_selected.bind(i))
		var cell := VBoxContainer.new()
		cell.add_child(sw)
		cell.add_child(btn)
		skin_grid.add_child(cell)

	return vbox


func _build_parts_tab() -> Control:
	var vbox := VBoxContainer.new()
	vbox.name = "Parts"

	var note := Label.new()
	note.text = "Mix outfits per body part:"
	vbox.add_child(note)

	for part in PARTS:
		var row := HBoxContainer.new()
		vbox.add_child(row)

		var prev_btn := Button.new()
		prev_btn.text = "<"
		prev_btn.pressed.connect(_on_part_prev.bind(part))
		row.add_child(prev_btn)

		var label := Label.new()
		label.text = "%s: %s" % [part, OUTFIT_NAMES[gender][part_choice[part]]]
		label.custom_minimum_size = Vector2(160, 0)
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		row.add_child(label)
		part_labels[part] = label

		var next_btn := Button.new()
		next_btn.text = ">"
		next_btn.pressed.connect(_on_part_next.bind(part))
		row.add_child(next_btn)

	return vbox


func _build_hair_tab() -> Control:
	var vbox := VBoxContainer.new()
	vbox.name = "Hair"

	var color_label := Label.new()
	color_label.text = "Hair Color"
	vbox.add_child(color_label)

	var color_grid := GridContainer.new()
	color_grid.columns = 4
	vbox.add_child(color_grid)
	for i in range(HAIR_COLORS.size()):
		var sw: ColorRect = ColorRect.new()
		sw.color = HAIR_COLORS[i][1]
		sw.custom_minimum_size = Vector2(28, 28)
		var btn := Button.new()
		btn.custom_minimum_size = Vector2(28, 28)
		btn.flat = true
		btn.pressed.connect(_on_hair_color_selected.bind(i))
		var stack := Control.new()
		stack.custom_minimum_size = Vector2(28, 28)
		stack.add_child(sw)
		stack.add_child(btn)
		color_grid.add_child(stack)

	return vbox


func _on_gender_pressed() -> void:
	gender = "male" if gender == "female" else "female"
	gender_button.text = "Gender: " + gender.capitalize()
	for part in PARTS:
		part_choice[part] = 0
	_rebuild_character()


func _on_part_prev(part: String) -> void:
	var count: int = OUTFIT_NAMES[gender].size()
	part_choice[part] = (part_choice[part] - 1 + count) % count
	_rebuild_character()


func _on_part_next(part: String) -> void:
	var count: int = OUTFIT_NAMES[gender].size()
	part_choice[part] = (part_choice[part] + 1) % count
	_rebuild_character()


func _on_skin_tone_selected(index: int) -> void:
	skin_tone_index = index
	_apply_skin_tone()


func _on_hair_color_selected(index: int) -> void:
	hair_color_index = index
	_apply_hair_color()
