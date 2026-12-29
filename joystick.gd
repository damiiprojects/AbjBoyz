extends Control

const BASE_RADIUS := 110.0
const KNOB_RADIUS := 50.0

var _active := false
var _touch_index := -1
var _origin := Vector2.ZERO
var _knob_pos := Vector2.ZERO


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP


func get_axis() -> Vector2:
	return _knob_pos / BASE_RADIUS


# Used to turn the joystick off while the phone is open (and back on once
# it's closed), rather than just leaving it visually covered -- fully drops
# its own input handling instead of merely being drawn over.
func set_enabled(enabled: bool) -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP if enabled else Control.MOUSE_FILTER_IGNORE
	if not enabled:
		_stop()


func _draw() -> void:
	if not _active:
		return
	draw_circle(_origin, BASE_RADIUS, Color(1, 1, 1, 0.18))
	draw_circle(_origin, BASE_RADIUS, Color(1, 1, 1, 0.5), false, 4.0)
	draw_circle(_origin + _knob_pos, KNOB_RADIUS, Color(1, 1, 1, 0.6))


func _gui_input(event: InputEvent) -> void:
	if event is InputEventScreenTouch:
		var t := event as InputEventScreenTouch
		if t.pressed and not _active:
			_start(t.position)
			_touch_index = t.index
		elif not t.pressed and t.index == _touch_index:
			_stop()
	elif event is InputEventScreenDrag:
		var d := event as InputEventScreenDrag
		if _active and d.index == _touch_index:
			_update_knob(d.position)
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT:
			if mb.pressed:
				_start(mb.position)
			else:
				_stop()
	elif event is InputEventMouseMotion and _active:
		_update_knob((event as InputEventMouseMotion).position)


func _start(pos: Vector2) -> void:
	_active = true
	_origin = pos
	_knob_pos = Vector2.ZERO
	queue_redraw()


func _stop() -> void:
	_active = false
	_touch_index = -1
	_knob_pos = Vector2.ZERO
	queue_redraw()


func _update_knob(pos: Vector2) -> void:
	var offset := pos - _origin
	if offset.length() > BASE_RADIUS:
		offset = offset.normalized() * BASE_RADIUS
	_knob_pos = offset
	queue_redraw()
