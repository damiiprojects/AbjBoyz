extends Node3D
# Everything in this scene is built here, in code, rather than hand-placed
# in the editor — the ground, lighting and camera included. Later work
# (the player, movement, more of the world) keeps following that pattern.

const GROUND_SIZE := Vector2(500, 500)
const GROUND_COLOR := Color(0.494, 0.827, 0.129) # green floor

const CAMERA_SPEED := 12.0
const CAMERA_SPEED_FAST := 30.0
const MOUSE_SENSITIVITY := 0.003
const PITCH_LIMIT := deg_to_rad(89)

var camera: Camera3D
var yaw := 0.0
var pitch := deg_to_rad(-25)


func _ready() -> void:
	_build_environment()
	_build_ground()
	_build_light()
	_build_camera()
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


func _input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		if Input.get_mouse_mode() == Input.MOUSE_MODE_CAPTURED:
			Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
		else:
			Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)

	if event is InputEventMouseMotion and Input.get_mouse_mode() == Input.MOUSE_MODE_CAPTURED:
		yaw -= event.relative.x * MOUSE_SENSITIVITY
		pitch -= event.relative.y * MOUSE_SENSITIVITY
		pitch = clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT)
		camera.rotation.y = yaw
		camera.rotation.x = pitch


func _process(delta: float) -> void:
	var speed := CAMERA_SPEED_FAST if Input.is_key_pressed(KEY_SHIFT) else CAMERA_SPEED
	var input_dir := Vector3.ZERO
	if Input.is_key_pressed(KEY_W):
		input_dir -= camera.global_transform.basis.z
	if Input.is_key_pressed(KEY_S):
		input_dir += camera.global_transform.basis.z
	if Input.is_key_pressed(KEY_A):
		input_dir -= camera.global_transform.basis.x
	if Input.is_key_pressed(KEY_D):
		input_dir += camera.global_transform.basis.x
	if Input.is_key_pressed(KEY_E):
		input_dir += Vector3.UP
	if Input.is_key_pressed(KEY_Q):
		input_dir -= Vector3.UP

	if input_dir.length() > 0:
		camera.global_position += input_dir.normalized() * speed * delta
