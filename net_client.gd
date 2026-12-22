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
