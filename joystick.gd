extends Control

const BASE_RADIUS := 60.0
const KNOB_RADIUS := 28.0

var _active := false
var _touch_index := -1
var _knob_pos := Vector2.ZERO


func _ready() -> void:
	custom_minimum_size = Vector2(140, 140)
	mouse_filter = Control.MOUSE_FILTER_STOP


func get_axis() -> Vector2:
	return _knob_pos / BASE_RADIUS


func _draw() -> void:
	var center := size / 2.0
	draw_circle(center, BASE_RADIUS, Color(1, 1, 1, 0.18))
	draw_circle(center, BASE_RADIUS, Color(1, 1, 1, 0.5), false, 3.0)
	draw_circle(center + _knob_pos, KNOB_RADIUS, Color(1, 1, 1, 0.6))


func _gui_input(event: InputEvent) -> void:
	if event is InputEventScreenTouch:
		var t := event as InputEventScreenTouch
		if t.pressed and not _active:
			_active = true
			_touch_index = t.index
			_update_knob(t.position)
		elif not t.pressed and t.index == _touch_index:
			_active = false
			_touch_index = -1
			_knob_pos = Vector2.ZERO
			queue_redraw()
	elif event is InputEventScreenDrag:
		var d := event as InputEventScreenDrag
		if _active and d.index == _touch_index:
			_update_knob(d.position)
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT:
			if mb.pressed:
				_active = true
				_update_knob(mb.position)
			else:
				_active = false
				_knob_pos = Vector2.ZERO
				queue_redraw()
	elif event is InputEventMouseMotion and _active:
		_update_knob((event as InputEventMouseMotion).position)


func _update_knob(pos: Vector2) -> void:
	var center := size / 2.0
	var offset := pos - center
	if offset.length() > BASE_RADIUS:
		offset = offset.normalized() * BASE_RADIUS
	_knob_pos = offset
	queue_redraw()
