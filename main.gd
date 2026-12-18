extends Node3D
# Everything in this scene is built here, in code, rather than hand-placed
# in the editor — the ground, lighting, camera, and touch UI included.

const GROUND_SIZE := Vector2(500, 500)
const GROUND_COLOR := Color(0.494, 0.827, 0.129) # green floor

const CAMERA_SPEED := 12.0
const CAMERA_SPEED_FAST := 30.0
const MOUSE_SENSITIVITY := 0.003
const TOUCH_LOOK_SENSITIVITY := 0.004
const PITCH_LIMIT := deg_to_rad(89)

const JOYSTICK_RADIUS := 80.0
const JOYSTICK_KNOB_RADIUS := 32.0
const MOUSE_POINTER_INDEX := -100 # stand-in "touch index" for a left-click drag

var camera: Camera3D
var yaw := 0.0
var pitch := deg_to_rad(-25)

var joystick_base: Panel
var joystick_knob: Panel
var joystick_touch_index := -1
var joystick_origin := Vector2.ZERO
var joystick_vector := Vector2.ZERO # x: right, y: screen-down, each -1..1

var look_touch_index := -1
var look_last_pos := Vector2.ZERO


func _ready() -> void:
	_build_environment()
	_build_ground()
	_build_light()
	_build_camera()
	_build_touch_ui()
	if not DisplayServer.is_touchscreen_available():
		Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)


func _build_environment() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY

	var world_env := WorldEnvironment.new()
	world_env.name = "WorldEnvironment"
	world_env.environment = env
	add_child(world_env)


func _build_ground() -> void:
	var ground := StaticBody3D.new()
	ground.name = "Ground"
	add_child(ground)

	var mesh_instance := MeshInstance3D.new()
	mesh_instance.name = "GroundMesh"
	var plane_mesh := PlaneMesh.new()
	plane_mesh.size = GROUND_SIZE
	mesh_instance.mesh = plane_mesh

	var material := StandardMaterial3D.new()
	material.albedo_color = GROUND_COLOR
	mesh_instance.material_override = material
	ground.add_child(mesh_instance)

	var collision_shape := CollisionShape3D.new()
	collision_shape.name = "GroundCollision"
	var box_shape := BoxShape3D.new()
	box_shape.size = Vector3(GROUND_SIZE.x, 0.1, GROUND_SIZE.y)
	collision_shape.shape = box_shape
	collision_shape.position.y = -0.05
	ground.add_child(collision_shape)


func _build_light() -> void:
	var light := DirectionalLight3D.new()
	light.name = "Sun"
	light.rotation_degrees = Vector3(-45, -45, 0)
	light.shadow_enabled = true
	add_child(light)


func _build_camera() -> void:
	camera = Camera3D.new()
	camera.name = "Camera3D"
	camera.current = true
	camera.fov = 70
	camera.position = Vector3(0, 6, 10)
	add_child(camera)
	camera.rotation.x = pitch
	camera.rotation.y = yaw


func _build_touch_ui() -> void:
	var canvas := CanvasLayer.new()
	canvas.name = "TouchUI"
	canvas.layer = 10
	add_child(canvas)

	joystick_base = Panel.new()
	joystick_base.name = "JoystickBase"
	joystick_base.size = Vector2(JOYSTICK_RADIUS * 2, JOYSTICK_RADIUS * 2)
	joystick_base.visible = false
	joystick_base.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var base_style := StyleBoxFlat.new()
	base_style.bg_color = Color(1, 1, 1, 0.15)
	base_style.set_corner_radius_all(int(JOYSTICK_RADIUS))
	joystick_base.add_theme_stylebox_override("panel", base_style)
	canvas.add_child(joystick_base)

	joystick_knob = Panel.new()
	joystick_knob.name = "JoystickKnob"
	joystick_knob.size = Vector2(JOYSTICK_KNOB_RADIUS * 2, JOYSTICK_KNOB_RADIUS * 2)
	joystick_knob.visible = false
	joystick_knob.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var knob_style := StyleBoxFlat.new()
	knob_style.bg_color = Color(1, 1, 1, 0.35)
	knob_style.set_corner_radius_all(int(JOYSTICK_KNOB_RADIUS))
	joystick_knob.add_theme_stylebox_override("panel", knob_style)
	canvas.add_child(joystick_knob)


func _input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		if Input.get_mouse_mode() == Input.MOUSE_MODE_CAPTURED:
			Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
		else:
			Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)
		return

	# Desktop FPS-style look, only while the mouse is captured.
	if event is InputEventMouseMotion and Input.get_mouse_mode() == Input.MOUSE_MODE_CAPTURED:
		yaw -= event.relative.x * MOUSE_SENSITIVITY
		pitch -= event.relative.y * MOUSE_SENSITIVITY
		pitch = clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT)
		camera.rotation.y = yaw
		camera.rotation.x = pitch
		return

	# Real touch events, when the platform actually sends them.
	if event is InputEventScreenTouch:
		if event.pressed:
			_start_pointer(event.position, event.index)
		else:
			_end_pointer(event.index)
	elif event is InputEventScreenDrag:
		_drag_pointer(event.position, event.index)

	# Fallback: many mobile browsers report touch as left-click-drag instead
	# of real touch events — handle that the same way, whenever the mouse
	# isn't captured (i.e. we're not doing desktop FPS-look).
	elif Input.get_mouse_mode() != Input.MOUSE_MODE_CAPTURED:
		if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
			if event.pressed:
				_start_pointer(event.position, MOUSE_POINTER_INDEX)
			else:
				_end_pointer(MOUSE_POINTER_INDEX)
		elif event is InputEventMouseMotion:
			if joystick_touch_index == MOUSE_POINTER_INDEX or look_touch_index == MOUSE_POINTER_INDEX:
				_drag_pointer(event.position, MOUSE_POINTER_INDEX)


func _start_pointer(pos: Vector2, index: int) -> void:
	var screen_width := get_viewport().get_visible_rect().size.x
	if pos.x < screen_width * 0.5 and joystick_touch_index == -1:
		joystick_touch_index = index
		joystick_origin = pos
		joystick_vector = Vector2.ZERO
		joystick_base.visible = true
		joystick_base.position = joystick_origin - Vector2(JOYSTICK_RADIUS, JOYSTICK_RADIUS)
		joystick_knob.visible = true
		joystick_knob.position = joystick_origin - Vector2(JOYSTICK_KNOB_RADIUS, JOYSTICK_KNOB_RADIUS)
	elif look_touch_index == -1:
		look_touch_index = index
		look_last_pos = pos


func _end_pointer(index: int) -> void:
	if index == joystick_touch_index:
		joystick_touch_index = -1
		joystick_vector = Vector2.ZERO
		joystick_base.visible = false
		joystick_knob.visible = false
	elif index == look_touch_index:
		look_touch_index = -1


func _drag_pointer(pos: Vector2, index: int) -> void:
	if index == joystick_touch_index:
		var offset: Vector2 = pos - joystick_origin
		var clamped := offset.limit_length(JOYSTICK_RADIUS)
		joystick_knob.position = joystick_origin + clamped - Vector2(JOYSTICK_KNOB_RADIUS, JOYSTICK_KNOB_RADIUS)
		joystick_vector = clamped / JOYSTICK_RADIUS
	elif index == look_touch_index:
		var delta: Vector2 = pos - look_last_pos
		look_last_pos = pos
		yaw -= delta.x * TOUCH_LOOK_SENSITIVITY
		pitch -= delta.y * TOUCH_LOOK_SENSITIVITY
		pitch = clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT)
		camera.rotation.y = yaw
		camera.rotation.x = pitch


func _process(delta: float) -> void:
	var speed := CAMERA_SPEED_FAST if Input.is_key_pressed(KEY_SHIFT) else CAMERA_SPEED

	var right := 0.0
	var forward := 0.0
	if Input.is_key_pressed(KEY_W):
		forward += 1.0
	if Input.is_key_pressed(KEY_S):
		forward -= 1.0
	if Input.is_key_pressed(KEY_D):
		right += 1.0
	if Input.is_key_pressed(KEY_A):
		right -= 1.0
	if joystick_touch_index != -1:
		right += joystick_vector.x
		forward += -joystick_vector.y # screen-up is forward

	var flat_len := Vector2(right, forward).length()
	if flat_len > 1.0:
		right /= flat_len
		forward /= flat_len

	var input_dir := Vector3.ZERO
	input_dir += camera.global_transform.basis.x * right
	input_dir -= camera.global_transform.basis.z * forward
	if Input.is_key_pressed(KEY_E):
		input_dir += Vector3.UP
	if Input.is_key_pressed(KEY_Q):
		input_dir -= Vector3.UP

	if input_dir.length() > 0:
		camera.global_position += input_dir.normalized() * speed * delta
