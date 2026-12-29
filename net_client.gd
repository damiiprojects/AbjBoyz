extends Node

# Set this to your deployed Render URL once the backend/ service is live,
# e.g. "wss://abjboyz-backend.onrender.com"
const SERVER_URL := "wss://abjboyz-2zcv.onrender.com"

signal connection_ready(success: bool)
signal username_result(username: String, available: bool)
signal account_created(profile: Dictionary)
signal account_error(message: String)
signal profile_result(profile: Variant)
signal roster_received(players: Array, spawn: Variant)
signal player_joined(data: Dictionary)
signal player_state(data: Dictionary)
signal player_left(client_id: String)
signal join_error(message: String)
signal chat_received(client_id: String, username: String, text: String, scope: String, to: String)
signal chat_error(message: String)
signal game_invite(invite_id: String, expires_in: float)
signal next_game_countdown(at_msec: float)
signal group_update(group_id: Variant, code: Variant, members: Array)
signal group_error(message: String)
signal room_joined(room_id: String, members: Array, duration_sec: float, origin: Dictionary)
signal room_member_joined(room_id: String, members: Array)
signal room_vote_update(room_id: String, votes: int, needed: int, total: int)
signal room_started(room_id: String)
signal room_closed(room_id: String, reason: String)
signal game_list(games: Array)
signal public_game_error(message: String)
signal theme_list(themes: Array)
signal watchable_list(games: Array)
signal spectate_started(room_id: String, players: Array, round_num: int, theme: String)

# ---------- imposter game ----------
signal identity_select(theme: String, majority_name: String, minority_name: String, minority_cap: int, ends_at: float)
signal identity_update(minority_count: int, minority_cap: int)
signal identity_full(choice: String)
signal game_intro(player_count: int, imposter_count: int, rounds_max: int, discussion_sec: int, intro_ends_at: float, theme: String)
signal game_role_received(character: Dictionary, is_imposter: bool, fellow_imposters: Array)
signal game_round_start(round_num: int, alive: Array, discussion_ends_at: float)
signal game_voting_start(round_num: int, voting_ends_at: float)
signal game_round_result(round_num: int, eliminated_client_id: String, eliminated_username: String, tally: Dictionary)
signal game_tiebreak_start(round_num: int, candidates: Array, defense_ends_at: float)
signal game_tiebreak_voting_start(round_num: int, voting_ends_at: float)
signal game_continuation_vote_start(after_round: int, ends_at: float)
signal game_continuation_result(after_round: int, will_continue: bool, yes: int, no: int)
signal game_over_received(winner: String, imposters: Array, eliminated_order: Array, vote_history: Array, characters: Dictionary)

var _socket := WebSocketPeer.new()
var _connected := false
var _connecting := false


func _process(_delta: float) -> void:
	if not _connecting:
		return
	_socket.poll()
	var state := _socket.get_ready_state()
	if state == WebSocketPeer.STATE_OPEN:
		if not _connected:
			_connected = true
			connection_ready.emit(true)
		while _socket.get_available_packet_count() > 0:
			var pkt := _socket.get_packet()
			_handle_packet(pkt.get_string_from_utf8())
	elif state == WebSocketPeer.STATE_CLOSED:
		if _connecting and not _connected:
			connection_ready.emit(false)
		_connecting = false
		_connected = false


func ensure_connected() -> void:
	if _connecting or _connected:
		return
	_connecting = true
	_socket.connect_to_url(SERVER_URL)


func _handle_packet(text: String) -> void:
	var parsed = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY:
		return
	var msg: Dictionary = parsed
	match msg.get("type", ""):
		"username_result":
			username_result.emit(msg.get("username", ""), msg.get("available", false))
		"account_created":
			account_created.emit(msg.get("profile", {}))
		"error":
			if msg.get("for", "") == "join":
				join_error.emit(msg.get("message", "Unknown error"))
			else:
				account_error.emit(msg.get("message", "Unknown error"))
		"profile":
			profile_result.emit(msg.get("profile"))
		"roster":
			roster_received.emit(msg.get("players", []), msg.get("spawn"))
		"player_joined":
			player_joined.emit(msg)
		"player_state":
			player_state.emit(msg)
		"player_left":
			player_left.emit(msg.get("client_id", ""))
		"chat":
			chat_received.emit(msg.get("client_id", ""), msg.get("username", ""), msg.get("text", ""), msg.get("scope", "local"), msg.get("to", ""))
		"chat_error":
			chat_error.emit(msg.get("message", ""))
		"game_invite":
			game_invite.emit(msg.get("invite_id", ""), float(msg.get("expires_in", 15.0)))
		"next_game_countdown":
			next_game_countdown.emit(float(msg.get("at", 0.0)))
		"group_update":
			group_update.emit(msg.get("group_id"), msg.get("code"), msg.get("members", []))
		"group_error":
			group_error.emit(msg.get("message", ""))
		"room_joined":
			room_joined.emit(msg.get("room_id", ""), msg.get("members", []), float(msg.get("duration_sec", 180.0)), msg.get("origin", {}))
		"room_member_joined":
			room_member_joined.emit(msg.get("room_id", ""), msg.get("members", []))
		"room_vote_update":
			room_vote_update.emit(msg.get("room_id", ""), int(msg.get("votes", 0)), int(msg.get("needed", 0)), int(msg.get("total", 0)))
		"room_started":
			room_started.emit(msg.get("room_id", ""))
		"room_closed":
			room_closed.emit(msg.get("room_id", ""), msg.get("reason", ""))
		"game_list":
			game_list.emit(msg.get("games", []))
		"public_game_error":
			public_game_error.emit(msg.get("message", ""))
		"theme_list":
			theme_list.emit(msg.get("themes", []))
		"watchable_list":
			watchable_list.emit(msg.get("games", []))
		"spectate_started":
			spectate_started.emit(msg.get("room_id", ""), msg.get("players", []), int(msg.get("round", 0)), str(msg.get("theme", "")))
		"identity_select":
			identity_select.emit(
				str(msg.get("theme", "")),
				str(msg.get("majority_name", "")),
				str(msg.get("minority_name", "")),
				int(msg.get("minority_cap", 1)),
				float(msg.get("ends_at", 0.0))
			)
		"identity_update":
			identity_update.emit(int(msg.get("minority_count", 0)), int(msg.get("minority_cap", 1)))
		"identity_full":
			identity_full.emit(str(msg.get("choice", "")))
		"game_intro":
			game_intro.emit(
				int(msg.get("player_count", 0)),
				int(msg.get("imposter_count", 0)),
				int(msg.get("rounds_max", 5)),
				int(msg.get("discussion_sec", 300)),
				float(msg.get("intro_ends_at", 0.0)),
				str(msg.get("theme", ""))
			)
		"game_role":
			game_role_received.emit(msg.get("character", {}), msg.get("is_imposter", false), msg.get("fellow_imposters", []))
		"round_start":
			game_round_start.emit(int(msg.get("round", 0)), msg.get("alive", []), float(msg.get("discussion_ends_at", 0.0)))
		"voting_start":
			game_voting_start.emit(int(msg.get("round", 0)), float(msg.get("voting_ends_at", 0.0)))
		"round_result":
			# eliminated_client_id/username are JSON null, not omitted, when
			# nobody received a vote -- .get()'s default only applies to a
			# missing key, so a null value has to be coalesced explicitly.
			var elim_id = msg.get("eliminated_client_id")
			var elim_name = msg.get("eliminated_username")
			game_round_result.emit(
				int(msg.get("round", 0)),
				elim_id if elim_id != null else "",
				elim_name if elim_name != null else "",
				msg.get("tally", {})
			)
		"tiebreak_start":
			game_tiebreak_start.emit(int(msg.get("round", 0)), msg.get("candidates", []), float(msg.get("defense_ends_at", 0.0)))
		"tiebreak_voting_start":
			game_tiebreak_voting_start.emit(int(msg.get("round", 0)), float(msg.get("voting_ends_at", 0.0)))
		"continuation_vote_start":
			game_continuation_vote_start.emit(int(msg.get("after_round", 0)), float(msg.get("ends_at", 0.0)))
		"continuation_result":
			game_continuation_result.emit(int(msg.get("after_round", 0)), msg.get("continue", false), int(msg.get("yes", 0)), int(msg.get("no", 0)))
		"game_over":
			game_over_received.emit(msg.get("winner", ""), msg.get("imposters", []), msg.get("eliminated_order", []), msg.get("vote_history", []), msg.get("characters", {}))


func _send(obj: Dictionary) -> void:
	if _socket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		_socket.send_text(JSON.stringify(obj))


func check_username(username: String) -> void:
	_send({"type": "check_username", "username": username})


func create_account(client_id: String, profile: Dictionary) -> void:
	var msg := {"type": "create_account", "client_id": client_id}
	for k in profile:
		msg[k] = profile[k]
	_send(msg)


func get_profile(client_id: String) -> void:
	_send({"type": "get_profile", "client_id": client_id})


func join(client_id: String) -> void:
	_send({"type": "join", "client_id": client_id})


func send_state(x: float, y: float, z: float, ry: float, anim: String) -> void:
	_send({"type": "state", "x": x, "y": y, "z": z, "ry": ry, "anim": anim})


func send_chat(text: String, to: String = "") -> void:
	var payload := {"type": "chat", "text": text}
	if to != "":
		payload["to"] = to
	_send(payload)


func respond_invite(invite_id: String, accept: bool) -> void:
	_send({"type": "invite_response", "invite_id": invite_id, "accept": accept})


func create_group() -> void:
	_send({"type": "create_group"})


func join_group(code: String) -> void:
	_send({"type": "join_group", "code": code})


func leave_group() -> void:
	_send({"type": "leave_group"})


func start_group_game(theme: String = "") -> void:
	_send({"type": "start_group_game", "theme": theme})


func create_game(theme: String = "") -> void:
	_send({"type": "create_game", "theme": theme})


func create_custom_game(template: String, word: String) -> void:
	_send({"type": "create_game", "theme": {"custom": true, "template": template, "word": word}})


func choose_identity(room_id: String, choice: String) -> void:
	_send({"type": "choose_identity", "room_id": room_id, "choice": choice})


func list_themes() -> void:
	_send({"type": "list_themes"})


func list_games() -> void:
	_send({"type": "list_games"})


func join_game(room_id: String) -> void:
	_send({"type": "join_game", "room_id": room_id})


func list_watchable() -> void:
	_send({"type": "list_watchable"})


func spectate_game(room_id: String) -> void:
	_send({"type": "spectate_game", "room_id": room_id})


func stop_spectating() -> void:
	_send({"type": "stop_spectating"})


func vote_skip(room_id: String) -> void:
	_send({"type": "vote_skip", "room_id": room_id})


func cast_vote(room_id: String, target_client_id: String) -> void:
	_send({"type": "cast_vote", "room_id": room_id, "target_client_id": target_client_id})


func continuation_vote(room_id: String, after_round: int, yes: bool) -> void:
	_send({"type": "continuation_vote", "room_id": room_id, "after_round": after_round, "yes": yes})
