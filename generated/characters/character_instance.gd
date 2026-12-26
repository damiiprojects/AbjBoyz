extends Node3D
class_name CharacterInstance

const RIG_DIRS := {
	"male": "res://generated/reference/quaternius_modular_men/Separate Skeletal Meshes and Animations/",
	"female": "res://generated/reference/quaternius_modular_women/Separate Skeletal Meshes and Animations/",
}

# Folder name on disk differs from the outfit name for a couple of male outfits;
# every other outfit's folder is named exactly like the outfit.
const MALE_OUTFIT_FOLDER := {
	"Casual": "Casual_Hoodie",
	"Casual2": "Casual_2",
}

const PARTS := ["Head", "Body", "Legs", "Feet"]

const SKIN_TONES := {
	"Caramel": Color(0.75, 0.55, 0.40),
	"Honey Brown": Color(0.65, 0.46, 0.32),
	"Chestnut": Color(0.55, 0.37, 0.25),
	"Chocolate": Color(0.42, 0.27, 0.18),
	"Dark Chocolate": Color(0.30, 0.19, 0.13),
	"Ebony": Color(0.18, 0.12, 0.09),
}

const HAIR_COLORS := {
	"Black": Color(0.05, 0.05, 0.07),
	"Brown": Color(0.35, 0.2, 0.12),
	"Blonde": Color(0.85, 0.72, 0.35),
	"Pink": Color(0.9, 0.5, 0.7),
	"Blue": Color(0.25, 0.45, 0.85),
	"Red": Color(0.7, 0.15, 0.15),
	"Silver": Color(0.8, 0.8, 0.85),
}

@export var gender := "male"
@export var outfit_name := "Casual"
@export var skin_tone_name := "Chocolate"
@export var hair_color_name := "Black"

var part_insts := {}
var skeleton: Skeleton3D
var anim_player: AnimationPlayer

# How far the thigh pitches forward, from its resting hang, to sit on a seat.
const SIT_HIP_PITCH_DEG := 90.0
const SIT_KNEE_INWARD_FRAC := 0.35

var _leg_bones := {}
var _sit_hip_drop := 0.9


func _ready() -> void:
	build()


func build() -> void:
	for c in get_children():
		c.queue_free()
	part_insts.clear()
	skeleton = null
	anim_player = null

	var rig_dir: String = RIG_DIRS[gender]
	var rig_root := (load(rig_dir + "Animations.fbx") as PackedScene).instantiate()
	add_child(rig_root)

	skeleton = _find_skeleton(rig_root)
	anim_player = _find_anim_player(rig_root)

	var folder := outfit_name
	if gender == "male" and MALE_OUTFIT_FOLDER.has(outfit_name):
		folder = MALE_OUTFIT_FOLDER[outfit_name]

	if not ResourceLoader.exists("%s%s/%s_Head.fbx" % [rig_dir, folder, outfit_name]):
		push_warning("CharacterInstance: unknown outfit '%s', falling back to Casual." % outfit_name)
		outfit_name = "Casual"
		folder = MALE_OUTFIT_FOLDER.get(outfit_name, outfit_name) if gender == "male" else outfit_name

	for part in PARTS:
		var path := "%s%s/%s_%s.fbx" % [rig_dir, folder, outfit_name, part]
		var part_root := (load(path) as PackedScene).instantiate()
		var meshes := _find_all_meshes(part_root)
		part_insts[part] = meshes
		for mi in meshes:
			mi.get_parent().remove_child(mi)
			mi.owner = null
			skeleton.add_child(mi)
			mi.skeleton = NodePath("..")
		part_root.queue_free()

	_apply_skin_tone()
	_apply_hair_color()


# No sit animation exists in this rig's clip set, so a seated pose is faked
# by bending the hip/knee/ankle bones directly. The bend plane is derived
# from the character's actual world orientation (its own right/down), not
# from the rig's rest-pose bone offsets: this rig's rest stance already has
# a natural knee bend baked in, so the hip-to-knee offset isn't a clean
# "straight down" reference and using it as one skewed the bend sideways.
func _cache_leg_bones() -> void:
	if skeleton == null or not _leg_bones.is_empty():
		return
	for side in ["L", "R"]:
		var upper_idx := skeleton.find_bone("UpperLeg." + side)
		var lower_idx := skeleton.find_bone("LowerLeg." + side)
		var lower_end_idx := skeleton.find_bone("LowerLeg." + side + "_end")
		var foot_idx := skeleton.find_bone("Foot." + side)
		if upper_idx == -1 or lower_idx == -1 or lower_end_idx == -1 or foot_idx == -1:
			continue
		var upper_rest := skeleton.get_bone_global_rest(upper_idx)
		var lower_rest := skeleton.get_bone_global_rest(lower_idx)
		var ankle_rest_pos: Vector3 = skeleton.get_bone_global_rest(lower_end_idx).origin
		var foot_rest := skeleton.get_bone_global_rest(foot_idx)
		_leg_bones[side] = {
			"body_idx": skeleton.get_bone_parent(upper_idx),
			"upper_idx": upper_idx,
			"lower_idx": lower_idx,
			"foot_idx": foot_idx,
			"upper_rest": upper_rest,
			"lower_rest": lower_rest,
			"upper_len": upper_rest.origin.distance_to(lower_rest.origin),
			"lower_len": lower_rest.origin.distance_to(ankle_rest_pos),
			"foot_offset": foot_rest.origin - ankle_rest_pos,
		}


# Height of the hip above this character's own root, in world meters, so a
# caller can work out how far to drop the root when seating the pelvis at a
# given seat height.
func sit_hip_drop() -> float:
	_cache_leg_bones()
	if skeleton == null or not _leg_bones.has("L"):
		return _sit_hip_drop
	var skel_rel: Transform3D = global_transform.affine_inverse() * skeleton.global_transform
	return (skel_rel.basis * _leg_bones["L"]["upper_rest"].origin).y


func sit_pose() -> void:
	_cache_leg_bones()
	if skeleton == null or _leg_bones.is_empty():
		return
	if anim_player:
		anim_player.stop()
	skeleton.reset_bone_poses()

	# Work in world-aligned directions -- this character's own right hand,
	# and straight down -- converted into the skeleton's internal rest-pose
	# space, instead of trusting the rig's own rest-pose offsets to already
	# be "sideways" or "straight down".
	var to_skel: Basis = skeleton.global_transform.basis.inverse()
	var lateral: Vector3 = (to_skel * global_transform.basis.x).normalized()
	var down: Vector3 = (to_skel * Vector3.DOWN).normalized()
	var pitch := deg_to_rad(SIT_HIP_PITCH_DEG)
	var bend := Basis(lateral, pitch)
	var new_thigh_dir: Vector3 = (bend * down).normalized()
	var root_rest := skeleton.get_bone_global_rest(0)

	for side in _leg_bones.keys():
		var b: Dictionary = _leg_bones[side]
		var upper_rest: Transform3D = b["upper_rest"]
		var lower_rest: Transform3D = b["lower_rest"]
		var body_rest := skeleton.get_bone_global_rest(b["body_idx"])

		var new_upper_basis: Basis = bend * upper_rest.basis
		var new_knee_pos: Vector3 = upper_rest.origin + new_thigh_dir * b["upper_len"]
		var new_lower_basis: Basis = lower_rest.basis
		var new_ankle_pos: Vector3 = new_knee_pos + down * b["lower_len"]
		var new_foot_pos: Vector3 = new_ankle_pos + b["foot_offset"]

		# Pull the knee/ankle/foot in toward the midline: a standing-width
		# stance is wide enough to poke a foot past a narrow chair's seat on
		# one side, and seated knees sit closer together than standing hips.
		var hip_lateral_sign := signf((upper_rest.origin - body_rest.origin).dot(lateral))
		var inward: Vector3 = lateral * hip_lateral_sign * (b["upper_len"] * SIT_KNEE_INWARD_FRAC)
		new_knee_pos -= inward
		new_ankle_pos -= inward
		new_foot_pos -= inward

		skeleton.set_bone_pose_rotation(b["upper_idx"], (body_rest.basis.inverse() * new_upper_basis).get_rotation_quaternion())

		var lower_local_pos: Vector3 = new_upper_basis.inverse() * (new_knee_pos - upper_rest.origin)
		var lower_local_rot: Basis = new_upper_basis.inverse() * new_lower_basis
		skeleton.set_bone_pose_position(b["lower_idx"], lower_local_pos)
		skeleton.set_bone_pose_rotation(b["lower_idx"], lower_local_rot.get_rotation_quaternion())

		var foot_local_pos: Vector3 = root_rest.basis.inverse() * (new_foot_pos - root_rest.origin)
		skeleton.set_bone_pose_position(b["foot_idx"], foot_local_pos)


func stand_pose() -> void:
	if skeleton:
		skeleton.reset_bone_poses()
	play("Idle_Neutral")


func play(clip: String) -> void:
	if anim_player == null:
		return
	var full := "CharacterArmature|" + clip
	var anim_name := full if anim_player.has_animation(full) else clip
	if not anim_player.has_animation(anim_name):
		return
	var anim := anim_player.get_animation(anim_name)
	if anim:
		anim.loop_mode = Animation.LOOP_LINEAR
	anim_player.play(anim_name)


func _find_skeleton(n: Node) -> Skeleton3D:
	if n is Skeleton3D:
		return n
	for c in n.get_children():
		var f := _find_skeleton(c)
		if f:
			return f
	return null


func _find_anim_player(n: Node) -> AnimationPlayer:
	if n is AnimationPlayer:
		return n
	for c in n.get_children():
		var f := _find_anim_player(c)
		if f:
			return f
	return null


func _find_all_meshes(n: Node) -> Array:
	var out := []
	if n is MeshInstance3D:
		out.append(n)
	for c in n.get_children():
		out.append_array(_find_all_meshes(c))
	return out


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
	_tint_surfaces_under(self, "skin", SKIN_TONES.get(skin_tone_name, SKIN_TONES["Chocolate"]))


func _apply_hair_color() -> void:
	if part_insts.has("Head"):
		for mi in part_insts["Head"]:
			_tint_surfaces_under(mi, "hair", HAIR_COLORS.get(hair_color_name, HAIR_COLORS["Black"]))
