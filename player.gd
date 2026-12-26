extends CharacterBody3D

const SPEED := 4.0
const GRAVITY := 20.0
const TURN_SPEED := 10.0

var character_inst: Node3D
var joystick: Control
var anim_name := ""
var is_sitting := false
# Degrees main.gd's game camera has been orbited around the player (see
# main.gd's _cam_yaw); kept in sync every frame while in State.GAME. Input is
# rotated by this before becoming a world-space move direction, so "forward"
# on the stick always pushes the player away from the camera -- the camera
# drag-to-look feature would otherwise silently detach movement from view,
# since the stick's raw axes are fixed to world space.
var camera_yaw_deg := 0.0


func sit(seat_position: Vector3, seat_yaw: float) -> void:
	is_sitting = true
	velocity = Vector3.ZERO
	var hip_drop := 0.9
	if character_inst:
		hip_drop = character_inst.sit_hip_drop()
	global_position = Vector3(seat_position.x, seat_position.y - hip_drop, seat_position.z)
	rotation.y = seat_yaw
	# "Sit" is not a real animation clip; it's a sentinel so the network
	# layer (which only replicates anim_name) tells other players to also
	# switch their copy of this character into the seated pose.
	anim_name = "Sit"
	if character_inst:
		character_inst.sit_pose()


func stand() -> void:
	is_sitting = false
	anim_name = "Idle_Neutral"
	if character_inst:
		character_inst.stand_pose()


func _physics_process(delta: float) -> void:
	if is_sitting:
		return
	if not is_on_floor():
		velocity.y -= GRAVITY * delta
	else:
		velocity.y = 0.0

	var input_vec := Vector2.ZERO
	if joystick:
		input_vec += joystick.get_axis()
	input_vec += Vector2(Input.get_axis("ui_left", "ui_right"), Input.get_axis("ui_up", "ui_down"))
	if input_vec.length() > 1.0:
		input_vec = input_vec.normalized()

	var move_dir := Vector3(input_vec.x, 0.0, input_vec.y)

	if move_dir.length() > 0.05:
		move_dir = move_dir.rotated(Vector3.UP, deg_to_rad(camera_yaw_deg))
		velocity.x = move_dir.x * SPEED
		velocity.z = move_dir.z * SPEED
		var target_yaw := atan2(move_dir.x, move_dir.z)
		rotation.y = lerp_angle(rotation.y, target_yaw, TURN_SPEED * delta)
		_set_anim("Walk")
	else:
		velocity.x = 0.0
		velocity.z = 0.0
		_set_anim("Idle_Neutral")

	move_and_slide()


func _set_anim(clip: String) -> void:
	if clip == anim_name:
		return
	anim_name = clip
	if character_inst:
		character_inst.play(clip)
