extends Node3D

const CharacterInstanceScript := preload("res://generated/characters/character_instance.gd")
const PlayerScript := preload("res://player.gd")
const JoystickScript := preload("res://joystick.gd")
const NetClientScript := preload("res://net_client.gd")
const RemotePlayerScript := preload("res://remote_player.gd")
const NPCSpawnerScript := preload("res://npc_spawner.gd")

const MainMapScene := preload("res://main_map.tscn")
const CharCustomizationScene := preload("res://char_customization.tscn")
const RoomScene := preload("res://room.tscn")

const CLIENT_ID_PATH := "user://client_id.txt"
const STATE_SEND_INTERVAL := 0.1

const OUTFIT_NAMES := {
	"male": [
		"Casual", "Casual2", "Worker", "Suit", "Beach",
		"Adventurer", "Farmer", "King", "Punk", "SpaceSuit", "Swat",
	],
	"female": [
		"Casual", "Formal", "Worker", "Punk", "Soldier",
		"Adventurer", "Medieval", "SciFi", "Suit", "Witch",
	],
}

const NAME_POOL := [
	"Chidi", "Amaka", "Tunde", "Ngozi", "Emeka", "Yetunde", "Obi", "Ifeoma",
	"Kunle", "Blessing", "Chioma", "Dapo", "Uche", "Funke", "Segun", "Ada",
	"Femi", "Zainab", "Kelechi", "Bisi",
]

const ORBIT_SPEED := 0.12
const TURNTABLE_SPEED := 0.6
const GAME_CAM_OFFSET := Vector3(0, 12, 9.5)
const CAM_ZOOM_MIN := 0.55
const CAM_ZOOM_MAX := 2.0
const CAM_ZOOM_WHEEL_STEP := 0.1
const CAM_DRAG_YAW_SPEED := 0.3
const PHONE_CORNER_RADIUS := 54
const PHONE_BEZEL_PX := 10
const PHONE_ASPECT := 2.15
const NAMETAG_OFFSET := Vector3(0, 2.1, 0)
const CHAT_BUBBLE_OFFSET := Vector3(0, 2.85, 0)
const CHAT_BUBBLE_DURATION := 4.0
const CHAT_LOG_MAX := 6
const CHAR_CUSTOMIZATION_POSITION := Vector3(0, 0, -500)

# sitting on chairs: any instanced scene whose file name contains one of
# these words is treated as sittable, so new furniture just works without
# being tagged by hand in the .tscn files.
const SIT_KEYWORDS := ["chair", "stool", "bench", "sofa", "couch"]
const SIT_RANGE := 2.2
const SIT_FRONT_DOT := 0.45

# game-room camera: any instanced scene whose file name contains one of
# these words is treated as the table the room's camera should center on
# instead of the player, the same auto-detect approach SIT_KEYWORDS uses.
const TABLE_KEYWORDS := ["table"]

enum State { MENU, USERNAME, GENDER, PREVIEW, GAME }

var state: int = State.MENU
var rng := RandomNumberGenerator.new()

var net: Node
var client_id := ""
var saved_profile: Variant = null
var _joined_world := false
var _pending_spawn: Variant = null
var remote_players := {}
var _state_send_accum := 0.0
var nametags := {}
# Names already handed out to an NPC this session, so spawning several never
# repeats one -- unlike player usernames, these are never checked against the
# server, since NPCs aren't accounts.
var _npc_names_used := {}
var chat_bubbles := {}
var chat_messages: Array = []
var chat_open := false
var chat_unread := 0

# world nodes
var main_map_instance: Node3D
var char_customization_instance: Node3D
var menu_pivot: Node3D
var menu_cam: Camera3D
var preview_pivot: Node3D
var preview_cam: Camera3D
var preview_char_root: Node3D
var preview_char: Node3D
var game_cam: Camera3D
var player: CharacterBody3D
var ui_layer: CanvasLayer

# camera zoom: how far the game camera sits from the player, as a multiplier
# on GAME_CAM_OFFSET; driven by pinch gestures (touch) or the scroll wheel
# (desktop).
var cam_zoom := 1.0
var _pinch_touches := {}
var _pinch_start_distance := 0.0
var _pinch_start_zoom := 1.0

# camera orbit: yaw (degrees) the player has dragged the camera around the
# focus point (the player normally, or the room's table while in a room --
# see _camera_focus_position()). Single-finger drag (touch) or a left-mouse
# drag (desktop), started outside the joystick's own screen area so moving
# the character and looking around never fight over the same drag.
var _cam_yaw := 0.0
var _cam_dragging := false
var _cam_drag_touch_index := -1

# pending signup state
var pending_username := ""
var pending_gender := "male"
var pending_profile := {}
# The backend's players table/profile schema doesn't have a clothing-color
# column yet, so it can't round-trip through account creation or be relayed
# to other players the way gender/outfit/skin/hair can -- kept client-side
# only and applied directly in _enter_game() instead of via saved_profile.
var pending_clothing_color_name := ""

# ui
var menu_panel: Control
var username_panel: Control
var gender_panel: Control
var preview_panel: Control
var joystick: Control
var phone_open := false
var phone_overlay: Control
var phone_frame: Control
var phone_screen: PanelContainer
var phone_home_view: Control
var phone_messages_view: Control
var chat_log_box: VBoxContainer
var chat_edit: LineEdit
var phone_button_wrap: VBoxContainer
var phone_button: Button
var phone_badge: Label
var messages_app_badge_bg: PanelContainer
var messages_app_badge: Label

# ---------- squad / group (phone app) ----------
# A group sits outside the random "NEXT GAME IN" sweep entirely -- members
# start their own game whenever they want via squad_start_button, rather
# than waiting for the global countdown and an invite popup.
var phone_squad_view: Control
var squad_status_label: Label
var squad_code_label: Label
var squad_members_box: VBoxContainer
var squad_create_button: Button
var squad_join_edit: LineEdit
var squad_join_button: Button
var squad_start_button: Button
var squad_leave_button: Button
var _my_group_id: Variant = null
var _my_group_code := ""
var _my_group_members: Array = []

# ---------- global "next game" countdown ----------
var next_game_panel: PanelContainer
var next_game_label: Label
var _next_game_at_unix := 0.0

var continue_button: Button
var new_account_button: Button
var signed_in_label: Label
var enter_button: Button
var _creating_account := false

var current_invite_id := ""
var invite_time_left := 0.0
var current_room: Variant = null
var room_instance: Node3D = null
var pre_room_position := Vector3.ZERO
var pre_room_rotation := 0.0
# While seated in a room, the camera orbits the table instead of the player
# (who can't move anyway -- see player.gd's is_sitting guard), so everyone
# at the table stays in view regardless of which seat each player landed in.
var _room_has_table := false
var _room_table_pos := Vector3.ZERO

# ---------- camera x-ray (see through obstructions) ----------
# Anything (walls, furniture) that would otherwise hide the player behind it
# gets faded to translucent, each frame, while it sits between the game
# camera and the player -- restored the moment it stops blocking. Candidates
# are every visible mesh/CSG shape under the map and room, cached with their
# world-space bounds whenever either is (re)built so the per-frame check is
# just a handful of AABB-vs-segment tests, not a full scene walk.
var _xray_material: ShaderMaterial
var _xray_candidates: Array = []  # [{"node": GeometryInstance3D, "aabb": AABB}, ...]
var _xray_faded: Dictionary = {}  # GeometryInstance3D -> its original material_override
# A segment-vs-AABB test against every candidate doesn't need to run all 60
# times a second to look smooth -- a fade toggling a few frames later than
# the absolute first instant is invisible, while doing it every frame is real
# recurring cost (it scales with how much geometry the map has). Throttled
# the same way the void-safety check below is.
const XRAY_UPDATE_INTERVAL := 0.08
var _xray_update_accum := 0.0

var invite_panel: PanelContainer
var invite_timer_label: Label
var room_panel: PanelContainer
var room_timer_label: Label
var room_vote_button: Button
var room_members_label: Label

# ---------- imposter game (client-side) ----------
var game_panel: PanelContainer
var game_phase_label: Label
var game_timer_label: Label
var game_role_label: Label
var game_info_label: Label
var game_vote_list: VBoxContainer
var game_continue_box: HBoxContainer
var game_done_button: Button

var game_active := false
# "discussion" | "voting" | "tiebreak_defense" | "tiebreak_voting" |
# "continuation_vote" | "ended" -- mirrors the server's own room.game.phase,
# used here only to decide which vote buttons (if any) are legal right now.
var game_phase := ""
var game_round := 0
var game_alive_ids: Array = []
# Spectators (anyone eliminated) get no vote UI and stop receiving the
# nametag-green/blue distinction that matters while still playing, but that's
# cosmetic -- the server is what actually rejects a spectator's vote.
var game_is_spectator := false
var _game_voted_this_phase := false
var _game_phase_end_unix := 0.0
var _game_tiebreak_candidates: Array = []

var sit_button: Button
var _sittable_chairs: Array = []
var _sit_target: Node3D = null
var _seated_chair: Node3D = null

var username_edit: LineEdit
var username_error: Label

var male_button: Button
var female_button: Button

var _bottom_panels: Array = []


func _ready() -> void:
	rng.randomize()
	client_id = _load_or_create_client_id()
	_build_main_map()
	_build_char_customization()
	_build_game_camera()
	_build_ui()
	# After _build_ui(): spawning registers each NPC's nametag, which needs
	# ui_layer (and _position_overhead later needs game_cam) to already exist.
	_spawn_npcs(main_map_instance)
	_set_state(State.MENU)

	net = NetClientScript.new()
	add_child(net)
	net.player_joined.connect(_on_net_player_joined)
	net.player_state.connect(_on_net_player_state)
	net.player_left.connect(_on_net_player_left)
	net.roster_received.connect(_on_net_roster_received)
	net.chat_received.connect(_on_net_chat_received)
	net.chat_error.connect(_on_net_chat_error)
	net.game_invite.connect(_on_net_game_invite)
	net.room_joined.connect(_on_net_room_joined)
	net.room_vote_update.connect(_on_net_room_vote_update)
	net.room_started.connect(_on_net_room_started)
	net.room_closed.connect(_on_net_room_closed)
	net.game_role_received.connect(_on_net_game_role)
	net.game_round_start.connect(_on_net_round_start)
	net.game_voting_start.connect(_on_net_voting_start)
	net.game_round_result.connect(_on_net_round_result)
	net.game_tiebreak_start.connect(_on_net_tiebreak_start)
	net.game_tiebreak_voting_start.connect(_on_net_tiebreak_voting_start)
	net.game_continuation_vote_start.connect(_on_net_continuation_vote_start)
	net.game_continuation_result.connect(_on_net_continuation_result)
	net.game_over_received.connect(_on_net_game_over)
	net.next_game_countdown.connect(_on_net_next_game_countdown)
	net.group_update.connect(_on_net_group_update)
	net.group_error.connect(_on_net_group_error)
	net.ensure_connected()

	await net.connection_ready
	_refresh_menu_panel()


func _process(delta: float) -> void:
	match state:
		State.MENU, State.USERNAME, State.GENDER:
			menu_pivot.rotate_y(delta * ORBIT_SPEED)
		State.PREVIEW:
			preview_pivot.rotate_y(delta * TURNTABLE_SPEED)
		State.GAME:
			if player:
				player.camera_yaw_deg = _cam_yaw
				var focus := _camera_focus_position()
				var target := focus + _camera_offset()
				game_cam.global_position = game_cam.global_position.lerp(target, clamp(delta * 6.0, 0.0, 1.0))
				game_cam.look_at(focus + Vector3(0, 1.2, 0), Vector3.UP)
				_xray_update_accum += delta
				if _xray_update_accum >= XRAY_UPDATE_INTERVAL:
					_update_camera_xray()
					_xray_update_accum = 0.0
				_void_check_accum += delta
				if _void_check_accum >= VOID_CHECK_INTERVAL:
					_check_void_safety(_void_check_accum)
					_void_check_accum = 0.0
				_state_send_accum += delta
				if _state_send_accum >= STATE_SEND_INTERVAL:
					_state_send_accum = 0.0
					net.send_state(player.global_position.x, player.global_position.y, player.global_position.z, player.rotation.y, player.anim_name)
				_update_overhead_ui(delta)
				if phone_open:
					sit_button.visible = false
				else:
					_update_sit_prompt()
	if invite_panel.visible:
		invite_time_left = max(0.0, invite_time_left - delta)
		invite_timer_label.text = "%ds" % int(ceil(invite_time_left))
		if invite_time_left <= 0.0:
			_dismiss_invite_popup(false)
	if current_room != null:
		current_room["time_left"] = max(0.0, current_room["time_left"] - delta)
		var t: int = int(current_room["time_left"])
		room_timer_label.text = "%d:%02d" % [t / 60, t % 60]
	if game_active and game_phase in ["discussion", "voting", "tiebreak_defense", "tiebreak_voting", "continuation_vote"]:
		var remaining: int = int(max(0.0, _game_phase_end_unix - Time.get_unix_time_from_system()))
		game_timer_label.text = "%d:%02d" % [remaining / 60, remaining % 60]
	# Shown only while out in the open world and not already mid-game -- a
	# grouped player can ignore it entirely and start their own game via the
	# phone's Squad app instead of waiting for it.
	next_game_panel.visible = state == State.GAME and current_room == null and not game_active
	if next_game_panel.visible:
		var next_secs: int = int(max(0.0, _next_game_at_unix - Time.get_unix_time_from_system()))
		next_game_label.text = "NEXT GAME IN: %d:%02d" % [next_secs / 60, next_secs % 60]
	_reposition_bottom_panels()
	var vp_size := get_viewport().get_visible_rect().size
	joystick.position = Vector2(0, vp_size.y * 0.5)
	joystick.size = Vector2(vp_size.x * 0.6, vp_size.y * 0.5)
	phone_button_wrap.size = phone_button_wrap.get_combined_minimum_size()
	phone_button_wrap.position = Vector2(vp_size.x - phone_button_wrap.size.x - 24, vp_size.y - phone_button_wrap.size.y - 24)
	# Keep a modern phone's aspect ratio (~9:19.5) exactly, however tall or
	# wide the viewport is, so the bezel never looks stretched.
	var pf_h := minf(760.0, vp_size.y * 0.92)
	var pf_w := minf(360.0, vp_size.x * 0.85)
	if pf_w * PHONE_ASPECT > pf_h:
		pf_w = pf_h / PHONE_ASPECT
	else:
		pf_h = pf_w * PHONE_ASPECT
	var pf_size := Vector2(pf_w, pf_h)
	phone_frame.size = pf_size
	phone_frame.position = Vector2(vp_size.x - pf_size.x - 24, vp_size.y - pf_size.y - 24)
	next_game_panel.size = next_game_panel.get_combined_minimum_size()
	next_game_panel.position = Vector2((vp_size.x - next_game_panel.size.x) * 0.5, 16)
	invite_panel.size = invite_panel.get_combined_minimum_size()
	invite_panel.position = Vector2((vp_size.x - invite_panel.size.x) * 0.5, 76)
	room_panel.size = room_panel.get_combined_minimum_size()
	room_panel.position = Vector2((vp_size.x - room_panel.size.x) * 0.5, 76)
	game_panel.size = game_panel.get_combined_minimum_size()
	game_panel.position = Vector2((vp_size.x - game_panel.size.x) * 0.5, 76)
	sit_button.position = Vector2((vp_size.x - sit_button.custom_minimum_size.x) * 0.5, vp_size.y - 170)


# ---------- camera zoom (pinch / scroll wheel) ----------

func _input(event: InputEvent) -> void:
	if state != State.GAME or phone_open:
		return
	if event is InputEventScreenTouch:
		var t := event as InputEventScreenTouch
		if t.pressed:
			_pinch_touches[t.index] = t.position
			if _pinch_touches.size() == 2:
				_pinch_start_distance = _pinch_touch_distance()
				_pinch_start_zoom = cam_zoom
				# A second finger joining turns this into a pinch-zoom
				# gesture, not a look-around drag -- stop rotating the
				# camera with whichever finger touched down first.
				_cam_dragging = false
				_cam_drag_touch_index = -1
			elif _pinch_touches.size() == 1 and not _in_joystick_area(t.position):
				_cam_dragging = true
				_cam_drag_touch_index = t.index
		else:
			_pinch_touches.erase(t.index)
			if t.index == _cam_drag_touch_index:
				_cam_dragging = false
				_cam_drag_touch_index = -1
	elif event is InputEventScreenDrag:
		var d := event as InputEventScreenDrag
		if _pinch_touches.size() == 2 and _pinch_touches.has(d.index):
			_pinch_touches[d.index] = d.position
			if _pinch_start_distance > 0.0:
				var ratio := _pinch_start_distance / maxf(_pinch_touch_distance(), 1.0)
				cam_zoom = clampf(_pinch_start_zoom * ratio, CAM_ZOOM_MIN, CAM_ZOOM_MAX)
		elif _pinch_touches.has(d.index):
			_pinch_touches[d.index] = d.position
		if _cam_dragging and d.index == _cam_drag_touch_index:
			_cam_yaw -= d.relative.x * CAM_DRAG_YAW_SPEED
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT:
			if mb.pressed and not _in_joystick_area(mb.position):
				_cam_dragging = true
			elif not mb.pressed:
				_cam_dragging = false
		elif mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_UP:
			cam_zoom = clampf(cam_zoom - CAM_ZOOM_WHEEL_STEP, CAM_ZOOM_MIN, CAM_ZOOM_MAX)
		elif mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			cam_zoom = clampf(cam_zoom + CAM_ZOOM_WHEEL_STEP, CAM_ZOOM_MIN, CAM_ZOOM_MAX)
	elif event is InputEventMouseMotion and _cam_dragging:
		var mm := event as InputEventMouseMotion
		_cam_yaw -= mm.relative.x * CAM_DRAG_YAW_SPEED


func _pinch_touch_distance() -> float:
	var positions: Array = _pinch_touches.values()
	if positions.size() < 2:
		return 0.0
	return (positions[0] as Vector2).distance_to(positions[1] as Vector2)


# The joystick occupies the bottom-left of the screen (see _process()'s own
# layout for it); a drag starting there is the player moving their
# character, never an attempt to look around, so camera-drag must ignore it.
func _in_joystick_area(pos: Vector2) -> bool:
	var vp_size := get_viewport().get_visible_rect().size
	return pos.x <= vp_size.x * 0.6 and pos.y >= vp_size.y * 0.5


func _load_or_create_client_id() -> String:
	if FileAccess.file_exists(CLIENT_ID_PATH):
		var f := FileAccess.open(CLIENT_ID_PATH, FileAccess.READ)
		var id := f.get_as_text().strip_edges()
		f.close()
		if id.length() > 0:
			return id
	return _generate_client_id()


# Creates a fresh device identity and persists it as the one this device
# will use from now on. Used for first boot, and again whenever the player
# picks "New Account": client_id is the server's unique key per account, so
# reusing the old one there would just hand back the existing profile.
func _generate_client_id() -> String:
	var id := "%08x-%04x-%04x-%04x-%08x%04x" % [
		rng.randi(), rng.randi() & 0xffff, rng.randi() & 0xffff,
		rng.randi() & 0xffff, rng.randi(), rng.randi() & 0xffff,
	]
	var f := FileAccess.open(CLIENT_ID_PATH, FileAccess.WRITE)
	f.store_string(id)
	f.close()
	return id


# ---------- world setup ----------

func _find_nodes_of_type(node: Node, type_name: String) -> Array:
	var result: Array = []
	for child in node.get_children():
		if child.is_class(type_name):
			result.append(child)
		result.append_array(_find_nodes_of_type(child, type_name))
	return result


func _get_spawn_points(instance: Node) -> Array:
	var markers := _find_nodes_of_type(instance, "Marker3D")
	markers.sort_custom(func(a, b): return a.name < b.name)
	return markers


func _spawn_point_position(instance: Node, index: int) -> Vector3:
	var points := _get_spawn_points(instance)
	if points.is_empty():
		return Vector3.ZERO
	return points[index % points.size()].position


# main_map.tscn, char_customization.tscn and room.tscn (used for both the
# waiting lobby and the started minigame, so there's no scene swap between
# them) are plain scenes you can open and redesign freely in the editor (geometry,
# spawn points as Marker3D nodes anywhere under them, and for main_map the
# Camera3D under MenuCamPivot) — this code only instances them and looks up
# their spawn points / camera by node type, it never hardcodes their layout.
func _build_main_map() -> void:
	main_map_instance = MainMapScene.instantiate()
	add_child(main_map_instance)
	main_map_instance.position = Vector3.ZERO

	menu_pivot = main_map_instance.get_node_or_null("MenuCamPivot")
	if menu_pivot == null:
		menu_pivot = main_map_instance

	var cams := _find_nodes_of_type(main_map_instance, "Camera3D")
	if not cams.is_empty():
		menu_cam = cams[0]
	else:
		menu_cam = Camera3D.new()
		add_child(menu_cam)

	_refresh_sittable_chairs()
	_refresh_xray_candidates()


# ---------- NPCs ----------

# Every NPCSpawnerScript node under `root`, found by script rather than by
# node type (it has none of its own) -- same auto-detect spirit as
# _collect_sittable/_find_nodes_of_type, so placing one in the editor is all
# a map needs to do to get an NPC.
func _find_npc_spawners(root: Node) -> Array:
	var out: Array = []
	if root == null:
		return out
	for child in root.get_children():
		if child.get_script() == NPCSpawnerScript:
			out.append(child)
		out.append_array(_find_npc_spawners(child))
	return out


func _generate_npc_name() -> String:
	for i in range(20):
		var candidate: String = NAME_POOL[rng.randi_range(0, NAME_POOL.size() - 1)] + str(rng.randi_range(1, 999))
		if not _npc_names_used.has(candidate):
			_npc_names_used[candidate] = true
			return candidate
	# Pool exhausted after 20 tries (extremely unlikely) -- fall back to a
	# counter suffix, which is guaranteed unique rather than merely likely.
	var fallback := "NPC%d" % _npc_names_used.size()
	_npc_names_used[fallback] = true
	return fallback


# Spawns one NPC -- a plain visual stand-in, not a networked player or a
# CharacterBody3D, since it never moves or syncs state -- per NPCSpawnerScript
# found under `root`, with a random outfit/skin/hair/clothing color like a
# human player gets, a unique name, and a gray nametag.
func _spawn_npcs(root: Node) -> void:
	var spawners := _find_npc_spawners(root)
	for i in range(spawners.size()):
		var spawner: Node3D = spawners[i]
		var npc_gender: String = spawner.gender
		if npc_gender != "male" and npc_gender != "female":
			npc_gender = "male" if rng.randi_range(0, 1) == 0 else "female"

		var outfit_names: Array = OUTFIT_NAMES[npc_gender]
		var skin_keys: Array = CharacterInstanceScript.SKIN_TONES.keys()
		var hair_keys: Array = CharacterInstanceScript.HAIR_COLORS.keys()
		var clothing_keys: Array = CharacterInstanceScript.CLOTHING_COLORS.keys()

		var npc_root := Node3D.new()
		var char_inst := Node3D.new()
		char_inst.set_script(CharacterInstanceScript)
		char_inst.gender = npc_gender
		char_inst.outfit_name = outfit_names[rng.randi_range(0, outfit_names.size() - 1)]
		char_inst.skin_tone_name = skin_keys[rng.randi_range(0, skin_keys.size() - 1)]
		char_inst.hair_color_name = hair_keys[rng.randi_range(0, hair_keys.size() - 1)]
		char_inst.clothing_color_name = clothing_keys[rng.randi_range(0, clothing_keys.size() - 1)]
		npc_root.add_child(char_inst)

		add_child(npc_root)
		npc_root.global_position = spawner.global_position
		npc_root.global_rotation.y = spawner.global_rotation.y
		char_inst.play("Idle_Neutral")

		var npc_id := "npc_%d" % i
		var npc_display_name: String = spawner.npc_name if spawner.npc_name != "" else _generate_npc_name()
		_register_nametag(npc_id, npc_display_name, npc_root, "npc")


# ---------- sitting on chairs ----------

# Any instanced sub-scene (a direct chair/stool/bench/etc. placed in the
# editor) whose file name matches SIT_KEYWORDS is collected here, so sitting
# works on whatever furniture main_map.tscn / room.tscn happen to contain
# without listing individual pieces by hand.
func _collect_sittable(root: Node, out: Array) -> void:
	if root == null:
		return
	for child in root.get_children():
		var path := child.scene_file_path
		if path != "":
			var file_name := path.get_file().to_lower()
			for kw in SIT_KEYWORDS:
				if kw in file_name:
					out.append(child)
					break
		_collect_sittable(child, out)


func _refresh_sittable_chairs() -> void:
	_sittable_chairs.clear()
	_collect_sittable(main_map_instance, _sittable_chairs)
	_collect_sittable(room_instance, _sittable_chairs)
	_sit_target = null
	_seated_chair = null


# Only the chairs placed directly under `root` (not main_map's too), in
# scene order -- used to assign room members to seats by index, the same
# deterministic order every connected client sees since room.tscn's chairs
# are fixed in the scene file.
func _collect_sittable_under(root: Node) -> Array:
	var out: Array = []
	_collect_sittable(root, out)
	return out


# The first instanced sub-scene under `root` whose file name matches
# TABLE_KEYWORDS, the same auto-detect approach _collect_sittable uses for
# chairs -- the point the room's camera centers on while players are seated.
func _find_table(root: Node) -> Node3D:
	if root == null:
		return null
	for child in root.get_children():
		var path := child.scene_file_path
		if path != "":
			var file_name := path.get_file().to_lower()
			for kw in TABLE_KEYWORDS:
				if kw in file_name:
					return child
		var found := _find_table(child)
		if found:
			return found
	return null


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


# Chair models have no seat marker of their own, so the seat is estimated
# from the chair's own mesh bounds: horizontal center of its footprint, and
# a height fraction up its own total height (lower for backless seating,
# which otherwise would sit a player too high up).
func _estimate_seat(chair: Node3D) -> Dictionary:
	var box := _world_aabb(chair, chair.get_parent().global_transform, AABB())
	var name_lower := chair.scene_file_path.get_file().to_lower()
	var low_seat := "stool" in name_lower or "bench" in name_lower
	var seat_frac := 0.82 if low_seat else 0.46
	# The seat's own footprint spans front edge to backrest, so centering on
	# it puts the pelvis halfway into the backrest. Nudge it slightly back
	# against the chair's facing direction (the same yaw the player is
	# seated at) -- a bigger forward nudge here used to clear the backrest,
	# but overshot it so far that the character was left perched right at
	# the seat's front edge instead of sitting properly on it.
	var depth := minf(box.size.x, box.size.z)
	var fwd := Vector3(sin(chair.global_rotation.y), 0, cos(chair.global_rotation.y))
	var seat_pos := Vector3(
		box.position.x + box.size.x * 0.5,
		box.position.y + box.size.y * seat_frac,
		box.position.z + box.size.z * 0.5,
	) + fwd * depth * -0.05 + Vector3.UP * 0.2
	return {"position": seat_pos, "yaw": chair.global_rotation.y}


# Where to put a player who just stood up: beside the chair rather than back
# in front of it, since "front" (the chair's own facing direction) is usually
# where the table it's pushed up against sits. Checks both left and right of
# the chair and picks whichever side isn't occupied by a neighboring chair
# (chairs are commonly placed in touching pairs at a table).
func _estimate_stand_position(chair: Node3D) -> Vector3:
	var box := _world_aabb(chair, chair.get_parent().global_transform, AABB())
	var fwd := Vector3(sin(chair.global_rotation.y), 0, cos(chair.global_rotation.y))
	var lateral := Vector3(fwd.z, 0, -fwd.x)
	var half_width := maxf(box.size.x, box.size.z) * 0.5
	var center := Vector3(
		box.position.x + box.size.x * 0.5,
		box.position.y + 0.1,
		box.position.z + box.size.z * 0.5,
	)
	var clearance := half_width + 0.5
	var right_pos := center + lateral * clearance
	var left_pos := center - lateral * clearance
	if _chair_occupies(chair, right_pos) and not _chair_occupies(chair, left_pos):
		return left_pos
	return right_pos


# True if standing at `pos` would land inside another sittable chair's own
# footprint (with a little margin), used to avoid the neighbor in a chair
# pair when picking which side to stand up into.
func _chair_occupies(skip: Node3D, pos: Vector3) -> bool:
	const MARGIN := 0.3
	for c in _sittable_chairs:
		if c == skip or not is_instance_valid(c):
			continue
		var box := _world_aabb(c, c.get_parent().global_transform, AABB())
		if pos.x > box.position.x - MARGIN and pos.x < box.position.x + box.size.x + MARGIN \
		and pos.z > box.position.z - MARGIN and pos.z < box.position.z + box.size.z + MARGIN:
			return true
	return false


func _build_char_customization() -> void:
	char_customization_instance = CharCustomizationScene.instantiate()
	add_child(char_customization_instance)
	char_customization_instance.position = CHAR_CUSTOMIZATION_POSITION

	preview_pivot = char_customization_instance.get_node_or_null("PreviewPivot")
	if preview_pivot == null:
		preview_pivot = char_customization_instance

	preview_char_root = Node3D.new()
	preview_pivot.add_child(preview_char_root)

	var cams := _find_nodes_of_type(char_customization_instance, "Camera3D")
	if not cams.is_empty():
		preview_cam = cams[0]
	else:
		preview_cam = Camera3D.new()
		add_child(preview_cam)


func _build_game_camera() -> void:
	game_cam = Camera3D.new()
	game_cam.fov = 50
	add_child(game_cam)


# ---------- UI ----------

func _build_ui() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	ui_layer = layer

	_build_menu_panel(layer)
	_build_username_panel(layer)
	_build_gender_panel(layer)
	_build_preview_panel(layer)
	_build_joystick(layer)
	_build_phone_ui(layer)
	_build_next_game_panel(layer)
	_build_invite_panel(layer)
	_build_room_panel(layer)
	_build_game_panel(layer)
	_build_sit_button(layer)

	var theme := _build_theme()
	menu_panel.theme = theme
	username_panel.theme = theme
	gender_panel.theme = theme
	preview_panel.theme = theme
	phone_overlay.theme = theme
	phone_button.theme = theme
	next_game_panel.theme = theme
	invite_panel.theme = theme
	room_panel.theme = theme
	sit_button.theme = theme


const KENNEY_UI_DIR := "res://assets/ui/kenney/"

# Kenney's button art (192x64, from the free CC0 "UI Pack") is a beveled,
# gradient-shaded rounded rect with a darker rim along the bottom edge --
# real dimension and gloss instead of a flat tinted rectangle. The "Grey"
# color is actually a near-white gradient, so neutral buttons tint it dark
# via modulate_color (which multiplies the texture, preserving its
# highlight/shadow shading) rather than needing a separate dark source image.
# Margins below protect that corner rounding + bottom rim from nine-patch
# stretch distortion; found by sampling the source PNG's alpha/color channels.
func _kenney_stylebox(path: String, modulate: Color, content_lr: int = 28, content_tb: int = 16) -> StyleBoxTexture:
	var sb := StyleBoxTexture.new()
	sb.texture = load(path)
	sb.texture_margin_left = 10
	sb.texture_margin_right = 10
	sb.texture_margin_top = 8
	sb.texture_margin_bottom = 10
	sb.content_margin_left = content_lr
	sb.content_margin_right = content_lr
	sb.content_margin_top = content_tb
	sb.content_margin_bottom = content_tb
	sb.modulate_color = modulate
	return sb


# Re-skins one specific button with a Kenney color accent (Blue/Green/Red),
# for the handful of buttons that are a clear "go"/"yes"/"stop" action --
# everything else just inherits the shared neutral theme below.
func _style_accent_button(btn: Button, color_dir: String) -> void:
	var base := KENNEY_UI_DIR + "PNG/" + color_dir + "/Default/"
	btn.add_theme_stylebox_override("normal", _kenney_stylebox(base + "button_rectangle_depth_gradient.png", Color(1, 1, 1)))
	btn.add_theme_stylebox_override("hover", _kenney_stylebox(base + "button_rectangle_depth_gradient.png", Color(1.15, 1.15, 1.15)))
	btn.add_theme_stylebox_override("pressed", _kenney_stylebox(base + "button_rectangle_gradient.png", Color(0.85, 0.85, 0.85)))
	btn.add_theme_stylebox_override("disabled", _kenney_stylebox(base + "button_rectangle_gradient.png", Color(1, 1, 1, 0.4)))
	btn.add_theme_color_override("font_color", Color(1, 1, 1))
	btn.add_theme_color_override("font_hover_color", Color(1, 1, 1))
	btn.add_theme_color_override("font_pressed_color", Color(0.9, 0.9, 0.9))


func _build_theme() -> Theme:
	var theme := Theme.new()
	theme.default_font_size = 30
	var kenney_font := load(KENNEY_UI_DIR + "Font/Kenney Future.ttf")
	if kenney_font:
		theme.default_font = kenney_font

	var grey_base := KENNEY_UI_DIR + "PNG/Grey/Default/"
	theme.set_stylebox("normal", "Button", _kenney_stylebox(grey_base + "button_rectangle_depth_gradient.png", Color(0.26, 0.26, 0.3)))
	theme.set_stylebox("hover", "Button", _kenney_stylebox(grey_base + "button_rectangle_depth_gradient.png", Color(0.38, 0.38, 0.43)))
	theme.set_stylebox("pressed", "Button", _kenney_stylebox(grey_base + "button_rectangle_gradient.png", Color(0.16, 0.16, 0.18)))
	theme.set_stylebox("disabled", "Button", _kenney_stylebox(grey_base + "button_rectangle_gradient.png", Color(0.26, 0.26, 0.3, 0.45)))
	theme.set_color("font_color", "Button", Color(0.95, 0.95, 0.95))
	theme.set_color("font_hover_color", "Button", Color(1, 1, 1))
	theme.set_color("font_pressed_color", "Button", Color(0.85, 0.85, 0.85))
	theme.set_color("font_disabled_color", "Button", Color(0.7, 0.7, 0.7, 0.6))

	var extra_base := KENNEY_UI_DIR + "PNG/Extra/Default/"
	theme.set_stylebox("normal", "LineEdit", _kenney_stylebox(extra_base + "input_rectangle.png", Color(0.14, 0.14, 0.16), 20, 14))
	theme.set_stylebox("focus", "LineEdit", _kenney_stylebox(extra_base + "input_outline_rectangle.png", Color(0.3, 0.55, 0.9), 20, 14))
	theme.set_color("font_color", "LineEdit", Color(0.95, 0.95, 0.95))
	theme.set_color("font_placeholder_color", "LineEdit", Color(1, 1, 1, 0.4))

	var panel_box := StyleBoxFlat.new()
	panel_box.bg_color = Color(0.1, 0.1, 0.12, 0.75)
	panel_box.set_corner_radius_all(14)
	panel_box.content_margin_left = 26
	panel_box.content_margin_right = 26
	panel_box.content_margin_top = 20
	panel_box.content_margin_bottom = 20
	theme.set_stylebox("panel", "PanelContainer", panel_box)

	return theme


func _anchor_bottom(c: Control) -> void:
	_bottom_panels.append(c)


func _reposition_bottom_panels() -> void:
	var vp_size := get_viewport().get_visible_rect().size
	for c in _bottom_panels:
		c.size = c.get_combined_minimum_size()
		c.position = Vector2((vp_size.x - c.size.x) / 2.0, vp_size.y - c.size.y - 24)


func _build_menu_panel(layer: CanvasLayer) -> void:
	menu_panel = PanelContainer.new()
	menu_panel.custom_minimum_size = Vector2(440, 0)
	layer.add_child(menu_panel)
	_anchor_bottom(menu_panel)

	var vbox := VBoxContainer.new()
	menu_panel.add_child(vbox)

	signed_in_label = Label.new()
	signed_in_label.modulate = Color(1, 1, 1, 0.8)
	vbox.add_child(signed_in_label)

	continue_button = Button.new()
	continue_button.text = "Continue"
	continue_button.pressed.connect(_on_continue_pressed)
	_style_accent_button(continue_button, "Blue")
	vbox.add_child(continue_button)

	new_account_button = Button.new()
	new_account_button.text = "New Account"
	new_account_button.pressed.connect(_on_new_account_pressed)
	vbox.add_child(new_account_button)


func _build_username_panel(layer: CanvasLayer) -> void:
	username_panel = PanelContainer.new()
	username_panel.custom_minimum_size = Vector2(440, 0)
	layer.add_child(username_panel)
	_anchor_bottom(username_panel)

	var vbox := VBoxContainer.new()
	username_panel.add_child(vbox)

	var title := Label.new()
	title.text = "Choose a username"
	vbox.add_child(title)

	username_edit = LineEdit.new()
	username_edit.placeholder_text = "Username"
	username_edit.max_length = 20
	username_edit.text_submitted.connect(func(_t): _on_username_next_pressed())
	vbox.add_child(username_edit)

	var row := HBoxContainer.new()
	vbox.add_child(row)

	var randomize_button := Button.new()
	randomize_button.text = "Randomize"
	randomize_button.pressed.connect(_on_randomize_username_pressed)
	row.add_child(randomize_button)

	var next_button := Button.new()
	next_button.text = "Next"
	next_button.pressed.connect(_on_username_next_pressed)
	_style_accent_button(next_button, "Blue")
	row.add_child(next_button)

	username_error = Label.new()
	username_error.modulate = Color(1, 0.5, 0.5)
	username_error.autowrap_mode = TextServer.AUTOWRAP_WORD
	vbox.add_child(username_error)


func _build_gender_panel(layer: CanvasLayer) -> void:
	gender_panel = PanelContainer.new()
	gender_panel.custom_minimum_size = Vector2(440, 0)
	layer.add_child(gender_panel)
	_anchor_bottom(gender_panel)

	var vbox := VBoxContainer.new()
	gender_panel.add_child(vbox)

	var title := Label.new()
	title.text = "Choose your gender"
	vbox.add_child(title)

	var row := HBoxContainer.new()
	vbox.add_child(row)

	male_button = Button.new()
	male_button.text = "Male"
	male_button.toggle_mode = true
	male_button.button_pressed = true
	male_button.pressed.connect(_on_gender_selected.bind("male"))
	row.add_child(male_button)

	female_button = Button.new()
	female_button.text = "Female"
	female_button.toggle_mode = true
	female_button.pressed.connect(_on_gender_selected.bind("female"))
	row.add_child(female_button)

	var next_button := Button.new()
	next_button.text = "Next"
	next_button.pressed.connect(_on_gender_next_pressed)
	_style_accent_button(next_button, "Blue")
	vbox.add_child(next_button)


func _build_preview_panel(layer: CanvasLayer) -> void:
	preview_panel = PanelContainer.new()
	preview_panel.custom_minimum_size = Vector2(440, 0)
	layer.add_child(preview_panel)
	_anchor_bottom(preview_panel)

	var vbox := VBoxContainer.new()
	preview_panel.add_child(vbox)

	var reroll_button := Button.new()
	reroll_button.text = "Reroll"
	reroll_button.pressed.connect(_randomize_preview)
	vbox.add_child(reroll_button)

	enter_button = Button.new()
	enter_button.text = "Enter Game"
	enter_button.pressed.connect(_on_enter_game_pressed)
	_style_accent_button(enter_button, "Blue")
	vbox.add_child(enter_button)


func _build_next_game_panel(layer: CanvasLayer) -> void:
	next_game_panel = PanelContainer.new()
	next_game_panel.custom_minimum_size = Vector2(300, 0)
	next_game_panel.visible = false
	layer.add_child(next_game_panel)

	next_game_label = Label.new()
	next_game_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	next_game_label.add_theme_font_size_override("font_size", 22)
	next_game_panel.add_child(next_game_label)


func _build_invite_panel(layer: CanvasLayer) -> void:
	invite_panel = PanelContainer.new()
	invite_panel.custom_minimum_size = Vector2(420, 0)
	invite_panel.visible = false
	layer.add_child(invite_panel)

	var vbox := VBoxContainer.new()
	invite_panel.add_child(vbox)

	var title := Label.new()
	title.text = "Wanna play a game?"
	vbox.add_child(title)

	invite_timer_label = Label.new()
	invite_timer_label.modulate = Color(1, 1, 1, 0.7)
	vbox.add_child(invite_timer_label)

	var row := HBoxContainer.new()
	vbox.add_child(row)

	var yes_button := Button.new()
	yes_button.text = "Yes"
	yes_button.pressed.connect(_on_invite_yes_pressed)
	_style_accent_button(yes_button, "Green")
	row.add_child(yes_button)

	var no_button := Button.new()
	no_button.text = "No"
	no_button.pressed.connect(_on_invite_no_pressed)
	_style_accent_button(no_button, "Red")
	row.add_child(no_button)


func _build_room_panel(layer: CanvasLayer) -> void:
	room_panel = PanelContainer.new()
	room_panel.custom_minimum_size = Vector2(380, 0)
	room_panel.visible = false
	layer.add_child(room_panel)

	var vbox := VBoxContainer.new()
	room_panel.add_child(vbox)

	var title := Label.new()
	title.text = "Waiting for the game to start"
	vbox.add_child(title)

	room_members_label = Label.new()
	room_members_label.modulate = Color(1, 1, 1, 0.75)
	room_members_label.autowrap_mode = TextServer.AUTOWRAP_WORD
	vbox.add_child(room_members_label)

	room_timer_label = Label.new()
	vbox.add_child(room_timer_label)

	room_vote_button = Button.new()
	room_vote_button.text = "Start Now"
	room_vote_button.pressed.connect(_on_room_vote_pressed)
	vbox.add_child(room_vote_button)


# The imposter round/vote game's whole UI: one panel whose pieces show or
# hide depending on game_phase, rather than separate panels per phase, since
# only one phase is ever active at a time and this keeps it one place to
# reposition (see _reposition_bottom_panels()'s top-anchored sibling,
# room_panel, whose manual top position this mirrors).
func _build_game_panel(layer: CanvasLayer) -> void:
	game_panel = PanelContainer.new()
	game_panel.custom_minimum_size = Vector2(440, 0)
	game_panel.visible = false
	layer.add_child(game_panel)

	var vbox := VBoxContainer.new()
	game_panel.add_child(vbox)

	game_phase_label = Label.new()
	vbox.add_child(game_phase_label)

	game_timer_label = Label.new()
	game_timer_label.modulate = Color(1, 1, 1, 0.75)
	vbox.add_child(game_timer_label)

	game_role_label = Label.new()
	game_role_label.autowrap_mode = TextServer.AUTOWRAP_WORD
	game_role_label.visible = false
	vbox.add_child(game_role_label)

	game_info_label = Label.new()
	game_info_label.autowrap_mode = TextServer.AUTOWRAP_WORD
	game_info_label.visible = false
	vbox.add_child(game_info_label)

	game_vote_list = VBoxContainer.new()
	vbox.add_child(game_vote_list)

	game_continue_box = HBoxContainer.new()
	game_continue_box.visible = false
	vbox.add_child(game_continue_box)

	var yes_button := Button.new()
	yes_button.text = "YES -- Continue"
	yes_button.pressed.connect(_on_continuation_vote_pressed.bind(true))
	game_continue_box.add_child(yes_button)

	var no_button := Button.new()
	no_button.text = "NO -- End game"
	no_button.pressed.connect(_on_continuation_vote_pressed.bind(false))
	game_continue_box.add_child(no_button)

	game_done_button = Button.new()
	game_done_button.text = "Done"
	game_done_button.visible = false
	game_done_button.pressed.connect(_leave_room)
	vbox.add_child(game_done_button)


func _build_sit_button(layer: CanvasLayer) -> void:
	sit_button = Button.new()
	sit_button.text = "Sit"
	sit_button.custom_minimum_size = Vector2(140, 56)
	sit_button.visible = false
	sit_button.pressed.connect(_on_sit_button_pressed)
	_style_accent_button(sit_button, "Blue")
	layer.add_child(sit_button)


func _on_sit_button_pressed() -> void:
	if player.is_sitting:
		# Locked in for the whole room session -- see _update_sit_prompt(),
		# which already keeps the button hidden in this case; this guard is
		# just so a stale click can't sneak a stand-up through regardless.
		if current_room != null:
			return
		player.stand()
		if _seated_chair and is_instance_valid(_seated_chair):
			player.global_position = _estimate_stand_position(_seated_chair)
		_seated_chair = null
	elif _sit_target and is_instance_valid(_sit_target):
		var seat := _estimate_seat(_sit_target)
		player.sit(seat["position"], seat["yaw"])
		_seated_chair = _sit_target
	_update_sit_prompt()


# Shows/hides the sit button each frame based on whether a sittable chair
# is close by and roughly in front of the player (not behind or to the
# side), or switches it to "Stand" once the player is seated. Hidden
# entirely while in a room: everyone is auto-seated there and stays seated
# for the whole session, so there's nothing for the button to offer.
func _update_sit_prompt() -> void:
	if current_room != null:
		sit_button.visible = false
		_sit_target = null
		return
	if player.is_sitting:
		sit_button.text = "Stand"
		sit_button.visible = true
		_sit_target = null
		return

	var best: Node3D = null
	var best_dist := SIT_RANGE
	var player_pos := player.global_position
	var fwd := Vector3(sin(player.rotation.y), 0, cos(player.rotation.y))
	for chair in _sittable_chairs:
		if not is_instance_valid(chair):
			continue
		var to_chair: Vector3 = (chair as Node3D).global_position - player_pos
		to_chair.y = 0.0
		var dist := to_chair.length()
		if dist < 0.05 or dist > best_dist:
			continue
		if fwd.dot(to_chair / dist) < SIT_FRONT_DOT:
			continue
		best = chair
		best_dist = dist

	_sit_target = best
	sit_button.text = "Sit"
	sit_button.visible = best != null


func _build_joystick(layer: CanvasLayer) -> void:
	joystick = Control.new()
	joystick.set_script(JoystickScript)
	layer.add_child(joystick)


# Builds the in-game phone: a small corner icon (phone_button) that opens a
# full phone mockup (phone_frame) with a home screen of app icons. Only the
# Messages app does anything right now; the rest are shown greyed out/
# disabled so the phone reads as a real device rather than a single chat box.
func _build_phone_ui(layer: CanvasLayer) -> void:
	phone_overlay = Button.new()
	phone_overlay.flat = true
	phone_overlay.focus_mode = Control.FOCUS_NONE
	phone_overlay.set_anchors_preset(Control.PRESET_FULL_RECT)
	var overlay_sb := StyleBoxFlat.new()
	overlay_sb.bg_color = Color(0, 0, 0, 0.55)
	var overlay_empty := StyleBoxEmpty.new()
	phone_overlay.add_theme_stylebox_override("normal", overlay_sb)
	phone_overlay.add_theme_stylebox_override("hover", overlay_sb)
	phone_overlay.add_theme_stylebox_override("pressed", overlay_sb)
	phone_overlay.add_theme_stylebox_override("focus", overlay_empty)
	phone_overlay.pressed.connect(_close_phone)
	layer.add_child(phone_overlay)

	phone_frame = Control.new()
	phone_frame.mouse_filter = Control.MOUSE_FILTER_STOP
	phone_overlay.add_child(phone_frame)

	# A modern, edge-to-edge bezel: thin uniform rim, no physical home
	# button, a dynamic-island-style camera pill, and a home-indicator bar.
	# The bezel's and screen's corner radii are set BEZEL_PX apart so they
	# nest exactly (no gap/mismatch at the rounded corners).
	var bezel := Panel.new()
	bezel.set_anchors_preset(Control.PRESET_FULL_RECT)
	bezel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var bezel_sb := StyleBoxFlat.new()
	bezel_sb.bg_color = Color(0.05, 0.05, 0.06, 1.0)
	bezel_sb.set_corner_radius_all(PHONE_CORNER_RADIUS)
	bezel_sb.set_border_width_all(2)
	bezel_sb.border_color = Color(0.32, 0.32, 0.36, 1.0)
	bezel_sb.shadow_size = 24
	bezel_sb.shadow_color = Color(0, 0, 0, 0.45)
	bezel.add_theme_stylebox_override("panel", bezel_sb)
	phone_frame.add_child(bezel)

	phone_screen = PanelContainer.new()
	phone_screen.set_anchors_preset(Control.PRESET_FULL_RECT)
	phone_screen.offset_left = PHONE_BEZEL_PX
	phone_screen.offset_top = PHONE_BEZEL_PX
	phone_screen.offset_right = -PHONE_BEZEL_PX
	phone_screen.offset_bottom = -PHONE_BEZEL_PX
	var screen_sb := StyleBoxFlat.new()
	screen_sb.bg_color = Color(0.08, 0.08, 0.1, 1.0)
	screen_sb.set_corner_radius_all(PHONE_CORNER_RADIUS - PHONE_BEZEL_PX)
	screen_sb.content_margin_left = 0
	screen_sb.content_margin_right = 0
	screen_sb.content_margin_top = 0
	screen_sb.content_margin_bottom = 0
	phone_screen.add_theme_stylebox_override("panel", screen_sb)
	phone_screen.clip_contents = true
	phone_frame.add_child(phone_screen)

	var island := Panel.new()
	island.anchor_left = 0.5
	island.anchor_right = 0.5
	island.anchor_top = 0.0
	island.anchor_bottom = 0.0
	island.offset_left = -46
	island.offset_right = 46
	island.offset_top = PHONE_BEZEL_PX + 10
	island.offset_bottom = PHONE_BEZEL_PX + 34
	island.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var island_sb := StyleBoxFlat.new()
	island_sb.bg_color = Color(0.02, 0.02, 0.03, 1.0)
	island_sb.set_corner_radius_all(12)
	island.add_theme_stylebox_override("panel", island_sb)
	phone_frame.add_child(island)

	var home_indicator := Button.new()
	home_indicator.flat = true
	home_indicator.focus_mode = Control.FOCUS_NONE
	home_indicator.anchor_left = 0.5
	home_indicator.anchor_right = 0.5
	home_indicator.anchor_top = 1.0
	home_indicator.anchor_bottom = 1.0
	home_indicator.offset_left = -56
	home_indicator.offset_right = 56
	home_indicator.offset_top = -(PHONE_BEZEL_PX + 22)
	home_indicator.offset_bottom = -(PHONE_BEZEL_PX + 10)
	var indicator_sb := StyleBoxFlat.new()
	indicator_sb.bg_color = Color(0.85, 0.85, 0.88, 0.85)
	indicator_sb.set_corner_radius_all(4)
	home_indicator.add_theme_stylebox_override("normal", indicator_sb)
	home_indicator.add_theme_stylebox_override("hover", indicator_sb)
	home_indicator.add_theme_stylebox_override("pressed", indicator_sb)
	home_indicator.add_theme_stylebox_override("focus", overlay_empty)
	home_indicator.pressed.connect(_close_phone)
	phone_frame.add_child(home_indicator)

	# ---- home screen ----
	phone_home_view = MarginContainer.new()
	phone_home_view.add_theme_constant_override("margin_left", 20)
	phone_home_view.add_theme_constant_override("margin_right", 20)
	phone_home_view.add_theme_constant_override("margin_top", 34)
	phone_home_view.add_theme_constant_override("margin_bottom", 20)
	phone_screen.add_child(phone_home_view)

	var home_vbox := VBoxContainer.new()
	home_vbox.add_theme_constant_override("separation", 24)
	phone_home_view.add_child(home_vbox)

	var clock_label := Label.new()
	clock_label.text = "9:41"
	clock_label.add_theme_font_size_override("font_size", 34)
	clock_label.add_theme_color_override("font_color", Color(1, 1, 1))
	clock_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	home_vbox.add_child(clock_label)

	var apps_grid := GridContainer.new()
	apps_grid.columns = 3
	apps_grid.add_theme_constant_override("h_separation", 18)
	apps_grid.add_theme_constant_override("v_separation", 18)
	home_vbox.add_child(apps_grid)

	var messages_icon := _make_app_icon("Messages", Color(0.25, 0.78, 0.4, 1.0), true, _on_messages_app_pressed)
	apps_grid.add_child(messages_icon)
	messages_app_badge_bg = messages_icon.get_meta("badge_bg")
	messages_app_badge = messages_icon.get_meta("badge_label")
	apps_grid.add_child(_make_app_icon("Squad", Color(0.45, 0.35, 0.85, 1.0), true, _on_squad_app_pressed))
	apps_grid.add_child(_make_app_icon("Settings", Color(0.45, 0.47, 0.5, 1.0), false, Callable()))
	apps_grid.add_child(_make_app_icon("Camera", Color(0.2, 0.2, 0.23, 1.0), false, Callable()))

	# ---- messages app ----
	phone_messages_view = MarginContainer.new()
	phone_messages_view.add_theme_constant_override("margin_left", 16)
	phone_messages_view.add_theme_constant_override("margin_right", 16)
	phone_messages_view.add_theme_constant_override("margin_top", 30)
	phone_messages_view.add_theme_constant_override("margin_bottom", 16)
	phone_messages_view.visible = false
	phone_screen.add_child(phone_messages_view)

	var msg_vbox := VBoxContainer.new()
	msg_vbox.add_theme_constant_override("separation", 10)
	phone_messages_view.add_child(msg_vbox)

	var header := HBoxContainer.new()
	msg_vbox.add_child(header)

	var back_button := Button.new()
	back_button.text = "‹"
	back_button.custom_minimum_size = Vector2(48, 48)
	back_button.add_theme_font_size_override("font_size", 30)
	back_button.pressed.connect(_on_messages_back_pressed)
	header.add_child(back_button)

	var title := Label.new()
	title.text = "Messages"
	title.add_theme_font_size_override("font_size", 22)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	header.add_child(title)

	var header_spacer := Control.new()
	header_spacer.custom_minimum_size = Vector2(48, 48)
	header.add_child(header_spacer)

	var log_bg := PanelContainer.new()
	var log_sb := StyleBoxFlat.new()
	log_sb.bg_color = Color(0, 0, 0, 0.35)
	log_sb.set_corner_radius_all(10)
	log_sb.content_margin_left = 10
	log_sb.content_margin_right = 10
	log_sb.content_margin_top = 6
	log_sb.content_margin_bottom = 6
	log_bg.add_theme_stylebox_override("panel", log_sb)
	log_bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	log_bg.size_flags_vertical = Control.SIZE_EXPAND_FILL
	msg_vbox.add_child(log_bg)

	chat_log_box = VBoxContainer.new()
	chat_log_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	log_bg.add_child(chat_log_box)

	var row := HBoxContainer.new()
	msg_vbox.add_child(row)

	chat_edit = LineEdit.new()
	chat_edit.placeholder_text = "Say something, or /w name msg..."
	chat_edit.max_length = 120
	chat_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	chat_edit.text_submitted.connect(func(_t): _on_chat_send_pressed())
	row.add_child(chat_edit)

	var send_button := Button.new()
	send_button.text = "Send"
	send_button.pressed.connect(_on_chat_send_pressed)
	row.add_child(send_button)

	# ---- squad app: create/join a group, then start a game with just that
	# group whenever its members want -- no need to wait for next_game_panel's
	# countdown or get swept into a random invite. ----
	phone_squad_view = MarginContainer.new()
	phone_squad_view.add_theme_constant_override("margin_left", 16)
	phone_squad_view.add_theme_constant_override("margin_right", 16)
	phone_squad_view.add_theme_constant_override("margin_top", 30)
	phone_squad_view.add_theme_constant_override("margin_bottom", 16)
	phone_squad_view.visible = false
	phone_screen.add_child(phone_squad_view)

	var squad_vbox := VBoxContainer.new()
	squad_vbox.add_theme_constant_override("separation", 14)
	phone_squad_view.add_child(squad_vbox)

	var squad_header := HBoxContainer.new()
	squad_vbox.add_child(squad_header)

	var squad_back_button := Button.new()
	squad_back_button.text = "‹"
	squad_back_button.custom_minimum_size = Vector2(48, 48)
	squad_back_button.add_theme_font_size_override("font_size", 30)
	squad_back_button.pressed.connect(_on_squad_back_pressed)
	squad_header.add_child(squad_back_button)

	var squad_title := Label.new()
	squad_title.text = "Squad"
	squad_title.add_theme_font_size_override("font_size", 22)
	squad_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	squad_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	squad_header.add_child(squad_title)

	var squad_header_spacer := Control.new()
	squad_header_spacer.custom_minimum_size = Vector2(48, 48)
	squad_header.add_child(squad_header_spacer)

	squad_status_label = Label.new()
	squad_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD
	squad_status_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	squad_vbox.add_child(squad_status_label)

	squad_code_label = Label.new()
	squad_code_label.add_theme_font_size_override("font_size", 42)
	squad_code_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	squad_vbox.add_child(squad_code_label)

	squad_members_box = VBoxContainer.new()
	squad_vbox.add_child(squad_members_box)

	squad_create_button = Button.new()
	squad_create_button.text = "Create Squad"
	squad_create_button.pressed.connect(_on_squad_create_pressed)
	_style_accent_button(squad_create_button, "Blue")
	squad_vbox.add_child(squad_create_button)

	var squad_join_row := HBoxContainer.new()
	squad_vbox.add_child(squad_join_row)

	squad_join_edit = LineEdit.new()
	squad_join_edit.placeholder_text = "Enter code"
	squad_join_edit.max_length = 5
	squad_join_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	squad_join_edit.text_submitted.connect(func(_t): _on_squad_join_pressed())
	squad_join_row.add_child(squad_join_edit)

	squad_join_button = Button.new()
	squad_join_button.text = "Join"
	squad_join_button.pressed.connect(_on_squad_join_pressed)
	_style_accent_button(squad_join_button, "Blue")
	squad_join_row.add_child(squad_join_button)

	squad_start_button = Button.new()
	squad_start_button.text = "Start Game"
	squad_start_button.pressed.connect(_on_squad_start_pressed)
	_style_accent_button(squad_start_button, "Green")
	squad_vbox.add_child(squad_start_button)

	squad_leave_button = Button.new()
	squad_leave_button.text = "Leave Squad"
	squad_leave_button.pressed.connect(_on_squad_leave_pressed)
	_style_accent_button(squad_leave_button, "Red")
	squad_vbox.add_child(squad_leave_button)

	# ---- small corner icon that opens the phone: a dark app-tile button with
	# a plain phone-outline glyph and a "Phone" label underneath, matching the
	# other icon-tile buttons used elsewhere in the UI. ----
	phone_button_wrap = VBoxContainer.new()
	phone_button_wrap.add_theme_constant_override("separation", 4)
	phone_button_wrap.alignment = BoxContainer.ALIGNMENT_CENTER
	layer.add_child(phone_button_wrap)

	phone_button = Button.new()
	phone_button.text = ""
	var phone_btn_sb := StyleBoxFlat.new()
	phone_btn_sb.bg_color = Color(0.1, 0.09, 0.08, 0.9)
	phone_btn_sb.set_corner_radius_all(16)
	phone_button.add_theme_stylebox_override("normal", phone_btn_sb)
	var phone_btn_hover := phone_btn_sb.duplicate()
	phone_btn_hover.bg_color = Color(0.16, 0.15, 0.14, 0.9)
	phone_button.add_theme_stylebox_override("hover", phone_btn_hover)
	phone_button.custom_minimum_size = Vector2(64, 64)
	phone_button.size = phone_button.custom_minimum_size
	phone_button.pressed.connect(_on_phone_button_pressed)
	phone_button_wrap.add_child(phone_button)

	var phone_icon_body := Panel.new()
	phone_icon_body.mouse_filter = Control.MOUSE_FILTER_IGNORE
	phone_icon_body.position = Vector2(21, 13)
	phone_icon_body.size = Vector2(22, 38)
	var phone_icon_sb := StyleBoxFlat.new()
	phone_icon_sb.bg_color = Color(0, 0, 0, 0)
	phone_icon_sb.set_border_width_all(3)
	phone_icon_sb.border_color = Color(1, 1, 1, 0.95)
	phone_icon_sb.set_corner_radius_all(6)
	phone_icon_body.add_theme_stylebox_override("panel", phone_icon_sb)
	phone_button.add_child(phone_icon_body)

	var phone_icon_home := Panel.new()
	phone_icon_home.mouse_filter = Control.MOUSE_FILTER_IGNORE
	phone_icon_home.position = Vector2(30, 43)
	phone_icon_home.size = Vector2(4, 4)
	var phone_icon_home_sb := StyleBoxFlat.new()
	phone_icon_home_sb.bg_color = Color(1, 1, 1, 0.95)
	phone_icon_home_sb.set_corner_radius_all(2)
	phone_icon_home.add_theme_stylebox_override("panel", phone_icon_home_sb)
	phone_button.add_child(phone_icon_home)

	var phone_tile_label := Label.new()
	phone_tile_label.text = "Phone"
	phone_tile_label.add_theme_font_size_override("font_size", 14)
	phone_tile_label.add_theme_color_override("font_color", Color(0.85, 0.85, 0.85))
	phone_tile_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	phone_button_wrap.add_child(phone_tile_label)

	phone_badge = Label.new()
	phone_badge.add_theme_color_override("font_color", Color(1, 1, 1))
	phone_badge.add_theme_font_size_override("font_size", 16)
	var badge_bg := PanelContainer.new()
	var badge_sb := StyleBoxFlat.new()
	badge_sb.bg_color = Color(0.85, 0.15, 0.15, 0.95)
	badge_sb.set_corner_radius_all(12)
	badge_sb.content_margin_left = 8
	badge_sb.content_margin_right = 8
	badge_sb.content_margin_top = 1
	badge_sb.content_margin_bottom = 1
	badge_bg.add_theme_stylebox_override("panel", badge_sb)
	badge_bg.add_child(phone_badge)
	badge_bg.position = Vector2(46, -8)
	badge_bg.visible = false
	phone_button.add_child(badge_bg)
	phone_button.set_meta("badge_bg", badge_bg)

	_update_phone_visibility()


# One home-screen app icon: a colored rounded-square button with a label
# underneath and a hideable unread-count badge. Disabled apps (everything
# but Messages, for now) are shown dimmed and don't respond to taps.
func _make_app_icon(label_text: String, color: Color, enabled: bool, on_pressed: Callable) -> VBoxContainer:
	var wrap := VBoxContainer.new()
	wrap.add_theme_constant_override("separation", 6)
	wrap.alignment = BoxContainer.ALIGNMENT_CENTER

	var icon_btn := Button.new()
	icon_btn.text = ""
	icon_btn.custom_minimum_size = Vector2(72, 72)
	icon_btn.disabled = not enabled
	var icon_sb := StyleBoxFlat.new()
	icon_sb.bg_color = color if enabled else Color(color.r, color.g, color.b, 0.35)
	icon_sb.set_corner_radius_all(18)
	icon_btn.add_theme_stylebox_override("normal", icon_sb)
	icon_btn.add_theme_stylebox_override("disabled", icon_sb)
	var icon_hover := icon_sb.duplicate()
	icon_hover.bg_color = color.lightened(0.12)
	icon_btn.add_theme_stylebox_override("hover", icon_hover)
	if enabled and on_pressed.is_valid():
		icon_btn.pressed.connect(on_pressed)
	wrap.add_child(icon_btn)

	var badge_bg := PanelContainer.new()
	var badge_sb := StyleBoxFlat.new()
	badge_sb.bg_color = Color(0.85, 0.15, 0.15, 0.95)
	badge_sb.set_corner_radius_all(10)
	badge_sb.content_margin_left = 7
	badge_sb.content_margin_right = 7
	badge_sb.content_margin_top = 1
	badge_sb.content_margin_bottom = 1
	badge_bg.add_theme_stylebox_override("panel", badge_sb)
	var badge_label := Label.new()
	badge_label.add_theme_color_override("font_color", Color(1, 1, 1))
	badge_label.add_theme_font_size_override("font_size", 14)
	badge_bg.add_child(badge_label)
	badge_bg.position = Vector2(50, -6)
	badge_bg.visible = false
	icon_btn.add_child(badge_bg)

	var label := Label.new()
	label.text = label_text
	label.add_theme_font_size_override("font_size", 16)
	label.add_theme_color_override("font_color", Color(1, 1, 1) if enabled else Color(0.55, 0.55, 0.55))
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	wrap.add_child(label)

	wrap.set_meta("badge_bg", badge_bg)
	wrap.set_meta("badge_label", badge_label)
	return wrap


const NAMETAG_COLOR_SELF := Color(0.18, 0.7, 0.3, 0.9)
const NAMETAG_COLOR_OTHER := Color(0.15, 0.45, 0.95, 0.9)
const NAMETAG_COLOR_NPC := Color(0.45, 0.45, 0.48, 0.9)


func _make_nametag(username: String, bg_color: Color) -> PanelContainer:
	var panel := PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg_color
	sb.set_corner_radius_all(14)
	sb.content_margin_left = 18
	sb.content_margin_right = 18
	sb.content_margin_top = 6
	sb.content_margin_bottom = 6
	panel.add_theme_stylebox_override("panel", sb)
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE

	var label := Label.new()
	label.text = "@" + username
	label.add_theme_color_override("font_color", Color(1, 1, 1))
	label.add_theme_font_size_override("font_size", 26)
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	panel.add_child(label)

	return panel


func _make_chat_bubble(text: String, is_dm: bool = false) -> PanelContainer:
	var panel := PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.85, 0.55, 1.0, 0.92) if is_dm else Color(1, 1, 1, 0.92)
	sb.set_corner_radius_all(14)
	sb.content_margin_left = 18
	sb.content_margin_right = 18
	sb.content_margin_top = 8
	sb.content_margin_bottom = 8
	panel.add_theme_stylebox_override("panel", sb)
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE

	var label := Label.new()
	label.text = text
	label.add_theme_color_override("font_color", Color(0.1, 0.1, 0.1))
	label.add_theme_font_size_override("font_size", 24)
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	panel.add_child(label)

	return panel


# kind is "player" (default -- colored green for this client's own player,
# blue for every other real player) or "npc" (gray); no NPCs exist in the
# game yet, but this keeps the nametag ready for whenever one is added.
func _register_nametag(id: String, username: String, target: Node3D, kind: String = "player") -> void:
	if nametags.has(id):
		nametags[id]["node"].queue_free()
	var color := NAMETAG_COLOR_NPC if kind == "npc" else (NAMETAG_COLOR_SELF if id == "__local__" else NAMETAG_COLOR_OTHER)
	var panel := _make_nametag(username, color)
	ui_layer.add_child(panel)
	nametags[id] = {"node": panel, "target": target}


func _position_overhead(panel: Control, world_pos: Vector3) -> void:
	if phone_open or game_cam.is_position_behind(world_pos):
		panel.visible = false
		return
	panel.visible = true
	panel.size = panel.get_combined_minimum_size()
	var screen_pos := game_cam.unproject_position(world_pos)
	panel.position = screen_pos - Vector2(panel.size.x / 2.0, panel.size.y)


func _update_overhead_ui(delta: float) -> void:
	for id in nametags.keys():
		var info: Dictionary = nametags[id]
		var target: Node3D = info["target"]
		var panel: Control = info["node"]
		if not is_instance_valid(target):
			continue
		_position_overhead(panel, target.global_position + NAMETAG_OFFSET)

	var expired: Array = []
	for id in chat_bubbles.keys():
		var info: Dictionary = chat_bubbles[id]
		var target: Node3D = info["target"]
		var panel: Control = info["node"]
		if not is_instance_valid(target):
			panel.queue_free()
			expired.append(id)
			continue
		info["timer"] -= delta
		if info["timer"] <= 0.0:
			panel.queue_free()
			expired.append(id)
			continue
		_position_overhead(panel, target.global_position + CHAT_BUBBLE_OFFSET)
	for id in expired:
		chat_bubbles.erase(id)


func _on_chat_send_pressed() -> void:
	var text := chat_edit.text.strip_edges()
	if text.is_empty():
		return
	if game_active and game_is_spectator:
		_append_system_log("You're eliminated -- spectators can't speak.")
		return
	chat_edit.text = ""

	if text.begins_with("/w ") or text.begins_with("/dm "):
		var rest := text.substr(text.find(" ") + 1)
		var sp := rest.find(" ")
		if sp == -1:
			_append_system_log("Usage: /w username message")
			return
		var target_name := rest.substr(0, sp)
		var body := rest.substr(sp + 1).strip_edges()
		if body.is_empty():
			return
		net.send_chat(body, target_name)
	else:
		net.send_chat(text)


func _append_chat_log(username: String, text: String, scope: String, to: String) -> void:
	var label := Label.new()
	if scope == "dm":
		label.text = "✉ @%s → @%s: %s" % [username, to, text]
		label.add_theme_color_override("font_color", Color(0.85, 0.65, 1.0))
	else:
		label.text = "@%s: %s" % [username, text]
		label.add_theme_color_override("font_color", Color(1, 1, 1))
	label.add_theme_font_size_override("font_size", 22)
	label.autowrap_mode = TextServer.AUTOWRAP_WORD
	chat_log_box.add_child(label)
	chat_messages.append(label)
	while chat_messages.size() > CHAT_LOG_MAX:
		var old: Label = chat_messages.pop_front()
		old.queue_free()

	if not chat_open:
		chat_unread += 1
		_update_phone_visibility()


func _append_system_log(text: String) -> void:
	var label := Label.new()
	label.text = text
	label.add_theme_color_override("font_color", Color(0.7, 0.7, 0.7))
	label.add_theme_font_size_override("font_size", 20)
	label.autowrap_mode = TextServer.AUTOWRAP_WORD
	chat_log_box.add_child(label)
	chat_messages.append(label)
	while chat_messages.size() > CHAT_LOG_MAX:
		var old: Label = chat_messages.pop_front()
		old.queue_free()


func _show_chat_bubble(id: String, text: String, target: Node3D, is_dm: bool = false) -> void:
	if chat_bubbles.has(id):
		chat_bubbles[id]["node"].queue_free()
		chat_bubbles.erase(id)
	var panel := _make_chat_bubble(text, is_dm)
	ui_layer.add_child(panel)
	chat_bubbles[id] = {"node": panel, "target": target, "timer": CHAT_BUBBLE_DURATION}


func _on_net_chat_received(sender_id: String, username: String, text: String, scope: String, to: String) -> void:
	_append_chat_log(username, text, scope, to)
	var is_dm := scope == "dm"
	var bubble_id := "__local__" if sender_id == client_id else sender_id
	var bubble_target: Node3D = null
	if sender_id == client_id:
		bubble_target = player
	elif remote_players.has(sender_id):
		bubble_target = remote_players[sender_id]
	if bubble_target:
		_show_chat_bubble(bubble_id, text, bubble_target, is_dm)


func _on_net_chat_error(message: String) -> void:
	_append_system_log("⚠ " + message)


func _on_phone_button_pressed() -> void:
	if phone_open:
		_close_phone()
	else:
		_open_phone()


func _open_phone() -> void:
	phone_open = true
	chat_open = false
	phone_home_view.visible = true
	phone_messages_view.visible = false
	phone_squad_view.visible = false
	_update_phone_visibility()


func _close_phone() -> void:
	phone_open = false
	chat_open = false
	_update_phone_visibility()


func _on_messages_app_pressed() -> void:
	chat_open = true
	chat_unread = 0
	phone_home_view.visible = false
	phone_messages_view.visible = true
	chat_edit.grab_focus()
	_update_phone_visibility()


func _on_messages_back_pressed() -> void:
	chat_open = false
	phone_home_view.visible = true
	phone_messages_view.visible = false
	_update_phone_visibility()


func _update_phone_visibility() -> void:
	phone_overlay.visible = state == State.GAME and phone_open
	phone_button_wrap.visible = state == State.GAME and not phone_open
	var badge_bg: PanelContainer = phone_button.get_meta("badge_bg")
	badge_bg.visible = chat_unread > 0
	if chat_unread > 0:
		phone_badge.text = str(chat_unread) if chat_unread <= 9 else "9+"
	messages_app_badge_bg.visible = chat_unread > 0
	if chat_unread > 0:
		messages_app_badge.text = str(chat_unread) if chat_unread <= 9 else "9+"


func _set_state(s: int) -> void:
	state = s
	menu_panel.visible = s == State.MENU
	username_panel.visible = s == State.USERNAME
	gender_panel.visible = s == State.GENDER
	preview_panel.visible = s == State.PREVIEW
	joystick.visible = s == State.GAME
	if s != State.GAME:
		sit_button.visible = false
	_update_phone_visibility()

	menu_cam.current = s == State.MENU or s == State.USERNAME or s == State.GENDER
	preview_cam.current = s == State.PREVIEW
	game_cam.current = s == State.GAME


# ---------- menu ----------

func _refresh_menu_panel() -> void:
	continue_button.visible = false
	signed_in_label.visible = false
	net.get_profile(client_id)
	var profile = await net.profile_result
	saved_profile = profile
	if profile != null:
		continue_button.visible = true
		signed_in_label.visible = true
		signed_in_label.text = "Signed in as @%s" % profile.get("username", "")
		_join_world_if_needed()


func _join_world_if_needed() -> void:
	if _joined_world:
		return
	_joined_world = true
	net.join(client_id)


func _on_continue_pressed() -> void:
	if saved_profile != null:
		_enter_game(saved_profile)


func _on_new_account_pressed() -> void:
	client_id = _generate_client_id()
	_joined_world = false
	_pending_spawn = null
	pending_username = ""
	pending_gender = "male"
	username_edit.text = ""
	username_error.text = ""
	_set_state(State.USERNAME)


# ---------- username ----------

func _on_randomize_username_pressed() -> void:
	for i in range(10):
		var candidate: String = NAME_POOL[rng.randi_range(0, NAME_POOL.size() - 1)] + str(rng.randi_range(1, 999))
		net.check_username(candidate)
		var result = await net.username_result
		if result[1]:
			username_edit.text = candidate
			username_error.text = ""
			return
	username_error.text = "Could not find an available name, try again."


func _on_username_next_pressed() -> void:
	var username := username_edit.text.strip_edges()
	if username.is_empty():
		username_error.text = "Please enter a username."
		return
	if username.length() < 3:
		username_error.text = "Username must be at least 3 characters."
		return
	username_error.text = "Checking..."
	net.check_username(username)
	var result = await net.username_result
	if not result[1]:
		username_error.text = "That username is already taken."
		return
	pending_username = username
	username_error.text = ""
	_set_state(State.GENDER)


# ---------- gender ----------

func _on_gender_selected(g: String) -> void:
	pending_gender = g
	male_button.button_pressed = (g == "male")
	female_button.button_pressed = (g == "female")


func _on_gender_next_pressed() -> void:
	_set_state(State.PREVIEW)
	_randomize_preview()


# ---------- preview ----------

func _randomize_preview() -> void:
	for c in preview_char_root.get_children():
		c.queue_free()

	var outfit_names: Array = OUTFIT_NAMES[pending_gender]
	var outfit_name: String = outfit_names[rng.randi_range(0, outfit_names.size() - 1)]
	var skin_keys: Array = CharacterInstanceScript.SKIN_TONES.keys()
	var skin_tone_name: String = skin_keys[rng.randi_range(0, skin_keys.size() - 1)]
	var hair_keys: Array = CharacterInstanceScript.HAIR_COLORS.keys()
	var hair_color_name: String = hair_keys[rng.randi_range(0, hair_keys.size() - 1)]
	var clothing_keys: Array = CharacterInstanceScript.CLOTHING_COLORS.keys()
	var clothing_color_name: String = clothing_keys[rng.randi_range(0, clothing_keys.size() - 1)]

	preview_char = Node3D.new()
	preview_char.set_script(CharacterInstanceScript)
	preview_char.gender = pending_gender
	preview_char.outfit_name = outfit_name
	preview_char.skin_tone_name = skin_tone_name
	preview_char.hair_color_name = hair_color_name
	preview_char.clothing_color_name = clothing_color_name
	preview_char_root.add_child(preview_char)

	pending_clothing_color_name = clothing_color_name
	pending_profile = {
		"username": pending_username,
		"gender": pending_gender,
		"outfit_name": outfit_name,
		"skin_tone_name": skin_tone_name,
		"hair_color_name": hair_color_name,
	}


func _on_enter_game_pressed() -> void:
	if _creating_account:
		return
	_creating_account = true
	if enter_button:
		enter_button.disabled = true
	net.create_account(client_id, pending_profile)
	var result := await _await_account_result()
	_creating_account = false
	if enter_button:
		enter_button.disabled = false
	if result.has("error"):
		username_error.text = result["error"]
		_set_state(State.USERNAME)
		return
	saved_profile = result["profile"]
	_enter_game(saved_profile)


func _await_account_result() -> Dictionary:
	# Races the two possible outcomes of create_account, since GDScript can't
	# await on more than one signal at once. A plain bool flag won't do here:
	# lambdas capture outer locals by value, so mutations inside them would
	# never be visible to this function's own loop. A Dictionary is captured
	# by reference, so mutating its contents (not reassigning it) works.
	var result := {}

	var on_created := func(profile):
		if not result.has("done"):
			result["done"] = true
			result["profile"] = profile

	var on_error := func(message):
		if not result.has("done"):
			result["done"] = true
			result["error"] = message

	net.account_created.connect(on_created, CONNECT_ONE_SHOT)
	net.account_error.connect(on_error, CONNECT_ONE_SHOT)

	while not result.has("done"):
		await get_tree().process_frame

	if net.account_created.is_connected(on_created):
		net.account_created.disconnect(on_created)
	if net.account_error.is_connected(on_error):
		net.account_error.disconnect(on_error)

	return result


# ---------- gameplay ----------

func _enter_game(profile: Dictionary) -> void:
	if preview_char_root:
		for c in preview_char_root.get_children():
			c.queue_free()

	player = CharacterBody3D.new()
	player.set_script(PlayerScript)
	if _pending_spawn != null:
		player.position = Vector3(_pending_spawn.get("x", 0.0), _pending_spawn.get("y", 0.1), _pending_spawn.get("z", 0.0))
		player.rotation.y = _pending_spawn.get("ry", 0.0)
	else:
		var spawn_points := _get_spawn_points(main_map_instance)
		if spawn_points.is_empty():
			player.position = Vector3(0, 0.1, 0)
		else:
			player.position = spawn_points[rng.randi_range(0, spawn_points.size() - 1)].position

	var coll := CollisionShape3D.new()
	var shape := CapsuleShape3D.new()
	shape.radius = 0.4
	shape.height = 1.8
	coll.shape = shape
	coll.position = Vector3(0, 0.9, 0)
	player.add_child(coll)

	var char_inst := Node3D.new()
	char_inst.set_script(CharacterInstanceScript)
	char_inst.gender = profile["gender"]
	char_inst.outfit_name = profile["outfit_name"]
	char_inst.skin_tone_name = profile["skin_tone_name"]
	char_inst.hair_color_name = profile["hair_color_name"]
	char_inst.clothing_color_name = pending_clothing_color_name
	player.add_child(char_inst)

	add_child(player)

	player.character_inst = char_inst
	player.joystick = joystick

	_snap_game_cam()

	_register_nametag("__local__", profile.get("username", ""), player)

	_set_state(State.GAME)
	_join_world_if_needed()


# ---------- shared world sync ----------

func _on_net_roster_received(players: Array, spawn: Variant) -> void:
	_pending_spawn = spawn
	if spawn != null and player:
		player.global_position = Vector3(spawn.get("x", 0.0), spawn.get("y", 0.0), spawn.get("z", 0.0))
		player.rotation.y = spawn.get("ry", 0.0)
		_snap_game_cam()
	for entry in players:
		_spawn_remote_player(entry.get("client_id", ""), entry)


func _on_net_player_joined(data: Dictionary) -> void:
	_spawn_remote_player(data.get("client_id", ""), data)


func _spawn_remote_player(other_id: String, data: Dictionary) -> void:
	if other_id == "" or other_id == client_id or remote_players.has(other_id):
		return
	var rp := RemotePlayerScript.new()
	add_child(rp)
	rp.setup(data.get("profile", {}))
	rp.global_position = Vector3(data.get("x", 0.0), data.get("y", 0.0), data.get("z", 0.0))
	rp.rotation.y = data.get("ry", 0.0)
	rp.update_state(data.get("x", 0.0), data.get("y", 0.0), data.get("z", 0.0), data.get("ry", 0.0), data.get("anim", "Idle"))
	remote_players[other_id] = rp
	_register_nametag(other_id, data.get("profile", {}).get("username", ""), rp)


func _on_net_player_state(data: Dictionary) -> void:
	var other_id: String = data.get("client_id", "")
	if not remote_players.has(other_id):
		return
	var rp: Node3D = remote_players[other_id]
	rp.update_state(data.get("x", 0.0), data.get("y", 0.0), data.get("z", 0.0), data.get("ry", 0.0), data.get("anim", "Idle"))


func _on_net_player_left(other_id: String) -> void:
	if not remote_players.has(other_id):
		return
	var rp: Node = remote_players[other_id]
	remote_players.erase(other_id)
	rp.queue_free()
	if nametags.has(other_id):
		nametags[other_id]["node"].queue_free()
		nametags.erase(other_id)
	if chat_bubbles.has(other_id):
		chat_bubbles[other_id]["node"].queue_free()
		chat_bubbles.erase(other_id)


# ---------- gamemaster invites and waiting room ----------

func _on_net_game_invite(invite_id: String, expires_in: float) -> void:
	if state != State.GAME or current_room != null:
		net.respond_invite(invite_id, false)
		return
	current_invite_id = invite_id
	invite_time_left = expires_in
	invite_panel.visible = true


func _on_invite_yes_pressed() -> void:
	_dismiss_invite_popup(true)


func _on_invite_no_pressed() -> void:
	_dismiss_invite_popup(false)


func _dismiss_invite_popup(accept: bool) -> void:
	if current_invite_id == "":
		return
	net.respond_invite(current_invite_id, accept)
	current_invite_id = ""
	invite_panel.visible = false


func _on_net_next_game_countdown(at_msec: float) -> void:
	_next_game_at_unix = at_msec / 1000.0


# ---------- squad / group (phone app) ----------

func _on_net_group_update(group_id: Variant, code: Variant, members: Array) -> void:
	_my_group_id = group_id
	_my_group_code = str(code) if code != null else ""
	_my_group_members = members
	_update_squad_view()


func _on_net_group_error(message: String) -> void:
	_append_system_log("⚠ " + message)


func _on_squad_app_pressed() -> void:
	phone_home_view.visible = false
	phone_messages_view.visible = false
	phone_squad_view.visible = true
	_update_squad_view()


func _on_squad_back_pressed() -> void:
	phone_squad_view.visible = false
	phone_home_view.visible = true


func _on_squad_create_pressed() -> void:
	net.create_group()


func _on_squad_join_pressed() -> void:
	var code := squad_join_edit.text.strip_edges()
	if code == "":
		return
	net.join_group(code)
	squad_join_edit.text = ""


func _on_squad_leave_pressed() -> void:
	net.leave_group()


func _on_squad_start_pressed() -> void:
	net.start_group_game()


func _update_squad_view() -> void:
	var in_group := _my_group_id != null
	squad_code_label.visible = in_group
	squad_members_box.visible = in_group
	squad_start_button.visible = in_group
	squad_leave_button.visible = in_group
	squad_create_button.visible = not in_group
	squad_join_edit.visible = not in_group
	squad_join_button.visible = not in_group
	if in_group:
		squad_status_label.text = "Share this code to bring friends in:"
		squad_code_label.text = _my_group_code
		for c in squad_members_box.get_children():
			c.queue_free()
		for m in _my_group_members:
			var line := Label.new()
			line.text = "• " + str(m.get("username", "?"))
			squad_members_box.add_child(line)
		squad_start_button.disabled = _my_group_members.size() < 2
	else:
		squad_status_label.text = "Team up with friends and start your own game anytime -- no waiting for the countdown."
		squad_code_label.text = ""


func _snap_game_cam() -> void:
	if not player:
		return
	var focus := _camera_focus_position()
	game_cam.global_position = focus + _camera_offset()
	game_cam.look_at(focus + Vector3(0, 1.2, 0), Vector3.UP)


# The point the game camera orbits and looks toward: normally the player,
# but the middle of the table while seated in a room, so the whole table
# (everyone at it, not just whichever seat this player landed in) stays in
# view instead of the camera following this player's one fixed seat.
func _camera_focus_position() -> Vector3:
	if current_room != null and _room_has_table:
		return _room_table_pos
	return player.global_position


# Every visible mesh/CSG shape under the map and the current room, with its
# world-space bounds precomputed -- rebuilt whenever either changes (same
# call sites as _refresh_sittable_chairs) so the per-frame x-ray check below
# is cheap. Walls are commonly just invisible collision shapes with the
# visible wall model living elsewhere in the tree entirely, so this looks
# for geometry directly rather than going through physics colliders.
func _refresh_xray_candidates() -> void:
	_xray_candidates.clear()
	_collect_xray_candidates(main_map_instance)
	_collect_xray_candidates(room_instance)
	for node in _xray_faded.keys():
		if is_instance_valid(node):
			node.material_override = _xray_faded[node]
	_xray_faded.clear()


func _collect_xray_candidates(root: Node) -> void:
	if root == null:
		return
	for child in root.get_children():
		# Chairs and the table are the one exception: never fade them (or
		# anything nested inside them), so a seat or the table someone's
		# sitting at never itself vanishes -- only what's actually blocking
		# the view of the player does.
		if _is_chair_or_table(child):
			continue
		# GeometryInstance3D (meshes, CSG shapes) is what actually has a
		# material_override to fade -- VisualInstance3D alone also covers
		# lights and other non-geometry nodes, which don't.
		if child is GeometryInstance3D:
			_xray_candidates.append({"node": child, "aabb": _world_aabb_of(child)})
		_collect_xray_candidates(child)


# Matched the same way _collect_sittable/_find_table auto-detect chairs and
# the table (by the instanced sub-scene's file name), so the exemption stays
# in sync with whatever main_map.tscn/room.tscn actually place.
func _is_chair_or_table(node: Node) -> bool:
	var path := node.scene_file_path
	if path == "":
		return false
	var file_name := path.get_file().to_lower()
	for kw in SIT_KEYWORDS + TABLE_KEYWORDS:
		if kw in file_name:
			return true
	return false


func _world_aabb_of(vis: VisualInstance3D) -> AABB:
	var local: AABB = vis.get_aabb()
	var xform := vis.global_transform
	var corners := [
		Vector3(0, 0, 0), Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(0, 0, 1),
		Vector3(1, 1, 0), Vector3(1, 0, 1), Vector3(0, 1, 1), Vector3(1, 1, 1),
	]
	var box := AABB()
	var has_box := false
	for c in corners:
		var p: Vector3 = xform * (local.position + local.size * c)
		if has_box:
			box = box.expand(p)
		else:
			box = AABB(p, Vector3.ZERO)
			has_box = true
	return box


# A faint cyan hologram scan, not a flat gray fade: faces stay almost fully
# see-through while silhouette edges (a fresnel rim) glow, and the whole thing
# breathes with a slow pulse -- reads as an active "scan" rather than a dumb
# transparency toggle.
const XRAY_SHADER_CODE := """
shader_type spatial;
render_mode blend_mix, cull_disabled, unshaded, depth_draw_always;

uniform vec4 base_color : source_color = vec4(0.35, 0.85, 1.0, 0.1);
uniform vec4 rim_color : source_color = vec4(0.55, 0.95, 1.0, 1.0);
uniform float rim_power = 2.5;
uniform float pulse_speed = 1.6;

void fragment() {
	float fresnel = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), rim_power);
	float pulse = 0.8 + 0.2 * sin(TIME * pulse_speed);
	ALBEDO = mix(base_color.rgb, rim_color.rgb, fresnel);
	ALPHA = clamp(base_color.a + fresnel * rim_color.a, 0.0, 1.0) * pulse;
}
"""

func _update_camera_xray() -> void:
	if not _xray_material:
		var shader := Shader.new()
		shader.code = XRAY_SHADER_CODE
		_xray_material = ShaderMaterial.new()
		_xray_material.shader = shader
		_xray_material.render_priority = 1

	var from := game_cam.global_position
	var to := player.global_position + Vector3(0, 1.0, 0)
	var blocking: Dictionary = {}
	for entry in _xray_candidates:
		var box: AABB = entry["aabb"]
		if box.intersects_segment(from, to):
			blocking[entry["node"]] = true

	for node in blocking.keys():
		if not _xray_faded.has(node):
			_xray_faded[node] = node.material_override
			node.material_override = _xray_material
	for node in _xray_faded.keys().duplicate():
		if not blocking.has(node):
			if is_instance_valid(node):
				node.material_override = _xray_faded[node]
			_xray_faded.erase(node)


# ---------- void safety net ----------
# A downward "radar" ray that keeps checking for solid ground under the
# player's feet, no matter how they got there -- a stale saved position from
# a room that has since closed, a reconnect race, anything else. Missing
# ground for a moment (crossing a seam between two floor pieces, a loading
# hitch) is normal and shouldn't react; only once it's been missing
# continuously for VOID_GRACE_SEC do we snap them back to a main_map spawn.
const VOID_CHECK_RAY_UP := 0.05
const VOID_CHECK_RAY_DOWN := 0.1
const VOID_GRACE_SEC := 0.75
# A physics raycast every single frame is wasted precision for something with
# a 0.75s grace period anyway -- running it a few times a second instead costs
# a fraction as much and still reaches that grace threshold within the same
# fraction of a second.
const VOID_CHECK_INTERVAL := 0.1
var _void_check_accum := 0.0
var _void_time := 0.0

func _check_void_safety(delta: float) -> void:
	if player == null or player.is_sitting:
		_void_time = 0.0
		return
	var from := player.global_position + Vector3.UP * VOID_CHECK_RAY_UP
	var to := player.global_position + Vector3.DOWN * VOID_CHECK_RAY_DOWN
	var query := PhysicsRayQueryParameters3D.create(from, to)
	query.exclude = [player.get_rid()]
	var hit := get_world_3d().direct_space_state.intersect_ray(query)
	if hit.is_empty():
		_void_time += delta
		if _void_time >= VOID_GRACE_SEC:
			_void_time = 0.0
			_teleport_to_main_map_spawn()
	else:
		_void_time = 0.0


func _teleport_to_main_map_spawn() -> void:
	if current_room != null:
		_leave_room()
	var spawn_points := _get_spawn_points(main_map_instance)
	var spawn_pos := Vector3(0, 0.1, 0)
	if not spawn_points.is_empty():
		spawn_pos = spawn_points[rng.randi_range(0, spawn_points.size() - 1)].position
	player.global_position = spawn_pos
	player.velocity = Vector3.ZERO
	net.send_state(player.global_position.x, player.global_position.y, player.global_position.z, player.rotation.y, player.anim_name)
	_snap_game_cam()


# GAME_CAM_OFFSET rotated by however far the player has dragged the camera
# around the focus point (see _cam_yaw) and scaled by the current zoom.
func _camera_offset() -> Vector3:
	return GAME_CAM_OFFSET.rotated(Vector3.UP, deg_to_rad(_cam_yaw)) * cam_zoom


func _room_member_index(members: Array) -> int:
	for i in range(members.size()):
		if members[i].get("client_id", "") == client_id:
			return i
	return 0


# room.tscn is instanced fresh per concurrent group of players, each at its
# own server-provided origin so simultaneous games never overlap. Every
# member is seated immediately at one of the room's own chairs (by their
# stable index among the room's members, so every connected client puts the
# same member in the same chair) instead of standing at a spawn marker, and
# can't stand back up until the room closes -- the whole game is meant to be
# played sitting around the table. The same instance stays in place for both
# the waiting lobby and the started minigame (see _on_net_room_started), so
# there's no scene swap or re-teleport when the game starts.
func _on_net_room_joined(room_id: String, members: Array, duration_sec: float, origin: Dictionary) -> void:
	if not player:
		return
	pre_room_position = player.global_position
	pre_room_rotation = player.rotation.y

	var origin_pos := Vector3(origin.get("x", 0.0), origin.get("y", 0.0), origin.get("z", 0.0))

	if room_instance:
		room_instance.queue_free()
		room_instance = null
	room_instance = RoomScene.instantiate()
	add_child(room_instance)
	room_instance.position = origin_pos
	_refresh_sittable_chairs()
	_refresh_xray_candidates()

	# Set before seating/snapping the camera below: _camera_focus_position()
	# needs current_room and _room_has_table already in place to center on
	# the table rather than the player for this very first snap.
	current_room = {"room_id": room_id, "time_left": duration_sec, "members": members, "origin": origin_pos}
	var table := _find_table(room_instance)
	_room_has_table = table != null
	if table:
		# The table model's own pivot isn't necessarily at its visual center
		# (tableRound.glb's sits off to one side), so centering the camera on
		# table.global_position lands it near whichever chair happens to be
		# closest instead of the tabletop itself -- use the table's actual
		# world-space footprint instead, the same AABB technique already
		# used to estimate chair seats below.
		var box := _world_aabb(table, table.get_parent().global_transform, AABB())
		_room_table_pos = Vector3(box.position.x + box.size.x * 0.5, box.position.y, box.position.z + box.size.z * 0.5)
	else:
		_room_table_pos = origin_pos

	var my_index := _room_member_index(members)
	var room_chairs := _collect_sittable_under(room_instance)
	if room_chairs.is_empty():
		# No chairs placed in this room -- fall back to the old
		# stand-at-a-spawn-marker behavior rather than leaving the player
		# stranded with nowhere to sit.
		player.stand()
		player.global_position = origin_pos + _spawn_point_position(room_instance, my_index)
		player.rotation.y = 0.0
	else:
		var chair: Node3D = room_chairs[my_index % room_chairs.size()]
		var seat := _estimate_seat(chair)
		player.sit(seat["position"], seat["yaw"])
		_seated_chair = chair
	net.send_state(player.global_position.x, player.global_position.y, player.global_position.z, player.rotation.y, player.anim_name)
	_snap_game_cam()
	joystick.visible = false
	_update_sit_prompt()

	var names: Array = []
	for m in members:
		names.append("@%s" % m.get("username", "?"))
	room_members_label.text = "With: %s" % ", ".join(names)

	room_vote_button.text = "Start Now"
	room_panel.visible = true
	_append_system_log("Teleported to a waiting room with %d player(s)." % members.size())


func _on_room_vote_pressed() -> void:
	if current_room == null:
		return
	net.vote_skip(current_room["room_id"])


func _on_net_room_vote_update(room_id: String, votes: int, needed: int, total: int) -> void:
	if current_room == null or current_room["room_id"] != room_id:
		return
	room_vote_button.text = "Start Now (%d/%d)" % [votes, needed]


func _on_net_room_started(room_id: String) -> void:
	if current_room == null or current_room["room_id"] != room_id:
		return
	_append_system_log("The game is starting!")

	# The lobby and the minigame share one room_instance (room.tscn), so
	# starting the game doesn't swap scenes or move the player -- they're
	# already seated at the table the game is about to play at. The waiting
	# room_panel's job ends here; game_panel takes over for the whole match.
	room_panel.visible = false
	game_active = true
	game_is_spectator = false
	game_phase = ""
	game_round = 0
	game_alive_ids = []
	_game_voted_this_phase = false
	_game_tiebreak_candidates = []
	game_role_label.visible = false
	game_info_label.visible = false
	game_continue_box.visible = false
	game_done_button.visible = false
	_clear_vote_list()
	game_phase_label.text = "The game is starting..."
	game_timer_label.text = ""
	game_panel.visible = true


func _username_for_client_id(id: String) -> String:
	if current_room != null:
		for m in current_room["members"]:
			if m.get("client_id", "") == id:
				return m.get("username", "?")
	return "?"


func _clear_vote_list() -> void:
	for c in game_vote_list.get_children():
		c.queue_free()


# Builds one vote button per candidate in `targets` (client_ids), skipping
# `self_id` since self-votes aren't legal; disabled instead of hidden once
# this phase already has a vote in, so the choice stays visible.
func _build_vote_buttons(targets: Array, self_id: String, on_pressed: Callable) -> void:
	_clear_vote_list()
	for id in targets:
		if id == self_id:
			continue
		var b := Button.new()
		b.text = "Vote @%s" % _username_for_client_id(id)
		b.disabled = _game_voted_this_phase
		b.pressed.connect(on_pressed.bind(id))
		game_vote_list.add_child(b)
	game_vote_list.visible = true


func _on_cast_vote_pressed(target_id: String) -> void:
	if current_room == null or game_is_spectator or _game_voted_this_phase:
		return
	_game_voted_this_phase = true
	for b in game_vote_list.get_children():
		b.disabled = true
	net.cast_vote(current_room["room_id"], target_id)


func _on_continuation_vote_pressed(yes: bool) -> void:
	if current_room == null or game_is_spectator or _game_voted_this_phase:
		return
	_game_voted_this_phase = true
	for b in game_continue_box.get_children():
		b.disabled = true
	net.continuation_vote(current_room["room_id"], game_round, yes)


func _on_net_game_role(character: Dictionary, is_imposter: bool, fellow_imposters: Array) -> void:
	var text := "You are: %s\n%s" % [character.get("name", "?"), character.get("bio", "")]
	if is_imposter and not fellow_imposters.is_empty():
		var names: Array = []
		for f in fellow_imposters:
			names.append("@%s" % f.get("username", "?"))
		text += "\n\nWorking with: %s" % ", ".join(names)
	game_role_label.text = text
	game_role_label.visible = true


func _on_net_round_start(round_num: int, alive: Array, discussion_ends_at: float) -> void:
	game_phase = "discussion"
	game_round = round_num
	game_alive_ids = alive
	_game_voted_this_phase = false
	if client_id in alive:
		game_is_spectator = false
	game_phase_label.text = "Round %d -- Discussion" % round_num
	_game_phase_end_unix = discussion_ends_at / 1000.0
	game_info_label.visible = false
	game_continue_box.visible = false
	game_done_button.visible = false
	_clear_vote_list()
	game_vote_list.visible = false
	if game_is_spectator:
		_append_system_log("You are eliminated -- spectating silently.")


func _on_net_voting_start(round_num: int, voting_ends_at: float) -> void:
	game_phase = "voting"
	game_round = round_num
	_game_voted_this_phase = false
	game_phase_label.text = "Round %d -- Vote to eliminate" % round_num
	_game_phase_end_unix = voting_ends_at / 1000.0
	if game_is_spectator:
		game_vote_list.visible = false
	else:
		_build_vote_buttons(game_alive_ids, client_id, _on_cast_vote_pressed)


func _on_net_round_result(round_num: int, eliminated_client_id: String, eliminated_username: String, _tally: Dictionary) -> void:
	game_vote_list.visible = false
	game_info_label.visible = true
	if eliminated_client_id == "":
		game_info_label.text = "Round %d: no one received enough votes -- nobody was eliminated." % round_num
	else:
		game_info_label.text = "Round %d: @%s was eliminated." % [round_num, eliminated_username]
		if eliminated_client_id == client_id:
			game_is_spectator = true


func _on_net_tiebreak_start(round_num: int, candidates: Array, defense_ends_at: float) -> void:
	game_phase = "tiebreak_defense"
	_game_tiebreak_candidates = []
	var names: Array = []
	for c in candidates:
		_game_tiebreak_candidates.append(c.get("client_id", ""))
		names.append("@%s" % c.get("username", "?"))
	game_phase_label.text = "Round %d -- Tie! Defend yourselves" % round_num
	game_info_label.visible = true
	game_info_label.text = "Tied: %s\nEveryone else decides between them next." % ", ".join(names)
	_game_phase_end_unix = defense_ends_at / 1000.0
	game_vote_list.visible = false


func _on_net_tiebreak_voting_start(round_num: int, voting_ends_at: float) -> void:
	game_phase = "tiebreak_voting"
	_game_voted_this_phase = false
	game_phase_label.text = "Round %d -- Revote" % round_num
	_game_phase_end_unix = voting_ends_at / 1000.0
	# A tied candidate can still vote for the other candidate, just not for
	# themselves -- _build_vote_buttons already skips self_id.
	if game_is_spectator:
		_clear_vote_list()
	else:
		_build_vote_buttons(_game_tiebreak_candidates, client_id, _on_cast_vote_pressed)


func _on_net_continuation_vote_start(after_round: int, ends_at: float) -> void:
	game_phase = "continuation_vote"
	game_round = after_round
	_game_voted_this_phase = false
	game_phase_label.text = "Continue to Round %d?" % (after_round + 1)
	_game_phase_end_unix = ends_at / 1000.0
	game_vote_list.visible = false
	game_info_label.visible = false
	if not game_is_spectator:
		for b in game_continue_box.get_children():
			b.disabled = false
		game_continue_box.visible = true


func _on_net_continuation_result(after_round: int, will_continue: bool, yes: int, no: int) -> void:
	game_continue_box.visible = false
	game_info_label.visible = true
	if will_continue:
		game_info_label.text = "Continuing (%d-%d) -- Round %d starts now." % [yes, no, after_round + 1]
	else:
		game_info_label.text = "The group voted to stop (%d-%d)." % [yes, no]


func _on_net_game_over(winner: String, imposters: Array, eliminated_order: Array, vote_history: Array, characters: Dictionary) -> void:
	game_phase = "ended"
	game_phase_label.text = "Game over"
	game_timer_label.text = ""
	game_vote_list.visible = false
	game_continue_box.visible = false
	game_role_label.visible = false

	var imposter_names: Array = []
	for i in imposters:
		imposter_names.append("@%s" % i.get("username", "?"))

	var lines: Array = []
	lines.append("Imposters were: %s" % ", ".join(imposter_names))
	if client_id in imposters.map(func(i): return i.get("client_id", "")):
		lines.append(("YOU WIN -- imposters" if winner == "imposters" else "YOU LOSE -- imposters"))
	else:
		lines.append(("YOU WIN" if winner == "non_imposters" else "YOU LOSE") + " -- everyone else")

	if eliminated_order.is_empty():
		lines.append("No one was eliminated.")
	else:
		var elim_bits: Array = []
		for e in eliminated_order:
			elim_bits.append("@%s (round %d)" % [e.get("username", "?"), e.get("round", 0)])
		lines.append("Eliminated, in order: %s" % ", ".join(elim_bits))

	for round_entry in vote_history:
		var tally: Dictionary = round_entry.get("tally", {})
		var bits: Array = []
		for cid in tally:
			var count: int = tally[cid]
			if count > 0:
				bits.append("@%s:%d" % [_username_for_client_id(cid), count])
		var round_num: int = round_entry.get("round", 0)
		lines.append("Round %d votes -- %s" % [round_num, ", ".join(bits) if not bits.is_empty() else "none cast"])

	game_info_label.text = "\n".join(lines)
	game_info_label.visible = true
	game_done_button.visible = true


func _on_net_room_closed(room_id: String, reason: String) -> void:
	if current_room == null or current_room["room_id"] != room_id:
		return
	_append_system_log("Waiting room closed: %s" % reason)
	_leave_room()


func _leave_room() -> void:
	current_room = null
	_room_has_table = false
	room_panel.visible = false
	room_vote_button.text = "Start Now"
	game_active = false
	game_phase = ""
	game_is_spectator = false
	game_panel.visible = false
	if room_instance:
		room_instance.queue_free()
		room_instance = null
	_refresh_sittable_chairs()
	_refresh_xray_candidates()
	joystick.visible = true
	if player:
		player.stand()
		player.global_position = pre_room_position
		player.rotation.y = pre_room_rotation
		net.send_state(player.global_position.x, player.global_position.y, player.global_position.z, player.rotation.y, player.anim_name)
		_snap_game_cam()
	_update_sit_prompt()
