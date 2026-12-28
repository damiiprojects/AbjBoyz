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
	"Golden Amber": Color(0.80, 0.60, 0.42),
	"Caramel": Color(0.75, 0.55, 0.40),
	"Honey Brown": Color(0.65, 0.46, 0.32),
	"Copper": Color(0.62, 0.40, 0.26),
	"Chestnut": Color(0.55, 0.37, 0.25),
	"Toffee": Color(0.50, 0.33, 0.21),
	"Chocolate": Color(0.42, 0.27, 0.18),
	"Mahogany": Color(0.38, 0.23, 0.15),
	"Walnut": Color(0.34, 0.21, 0.14),
	"Dark Chocolate": Color(0.30, 0.19, 0.13),
	"Espresso": Color(0.24, 0.15, 0.10),
	"Deep Umber": Color(0.21, 0.13, 0.09),
	"Ebony": Color(0.18, 0.12, 0.09),
	"Deep Ebony": Color(0.13, 0.08, 0.06),
}

const HAIR_COLORS := {
	"Black": Color(0.05, 0.05, 0.07),
	"Jet Black": Color(0.02, 0.02, 0.03),
	"Dark Brown": Color(0.22, 0.13, 0.08),
	"Brown": Color(0.35, 0.2, 0.12),
	"Chestnut": Color(0.45, 0.26, 0.14),
	"Auburn": Color(0.5, 0.22, 0.1),
	"Copper": Color(0.68, 0.35, 0.13),
	"Ginger": Color(0.78, 0.42, 0.18),
	"Honey Blonde": Color(0.78, 0.6, 0.3),
	"Blonde": Color(0.85, 0.72, 0.35),
	"Burgundy": Color(0.4, 0.08, 0.15),
	"Red": Color(0.7, 0.15, 0.15),
	"Pink": Color(0.9, 0.5, 0.7),
	"Hot Pink": Color(0.95, 0.2, 0.55),
	"Lavender": Color(0.75, 0.6, 0.9),
	"Purple": Color(0.5, 0.2, 0.75),
	"Blue": Color(0.25, 0.45, 0.85),
	"Navy": Color(0.1, 0.15, 0.4),
	"Teal": Color(0.1, 0.55, 0.55),
	"Green": Color(0.2, 0.55, 0.25),
	"Orange": Color(0.9, 0.45, 0.1),
	"Silver": Color(0.8, 0.8, 0.85),
	"Ash Gray": Color(0.55, 0.55, 0.58),
}

const CLOTHING_COLORS := {
	"White": Color(0.92, 0.92, 0.9),
	"Black": Color(0.08, 0.08, 0.09),
	"Gray": Color(0.5, 0.5, 0.52),
	"Navy": Color(0.12, 0.17, 0.35),
	"Blue": Color(0.2, 0.4, 0.75),
	"Teal": Color(0.1, 0.5, 0.5),
	"Green": Color(0.2, 0.5, 0.25),
	"Olive": Color(0.45, 0.46, 0.2),
	"Red": Color(0.7, 0.15, 0.15),
	"Maroon": Color(0.45, 0.1, 0.15),
	"Orange": Color(0.85, 0.45, 0.1),
	"Yellow": Color(0.9, 0.78, 0.2),
	"Purple": Color(0.45, 0.2, 0.6),
	"Pink": Color(0.85, 0.45, 0.6),
	"Brown": Color(0.4, 0.27, 0.15),
}

@export var gender := "male"
@export var outfit_name := "Casual"
@export var skin_tone_name := "Chocolate"
@export var hair_color_name := "Black"
@export var clothing_color_name := ""

var part_insts := {}
var skeleton: Skeleton3D
var anim_player: AnimationPlayer

const SIT_KNEE_INWARD_FRAC := 0.35

var _leg_bones := {}
var _sit_hip_drop := 0.9

# _fix_cross_side_skin_weights rebuilds a mesh from scratch, scanning every
# vertex -- real cost for a body/head mesh, and every character (the local
# player, each remote player, each NPC) used to pay it again from an
# identical source mesh, which is exactly the kind of repeated work that
# turns "spawn a few NPCs"/"a few players join" into a visible stutter.
# The fixed result only depends on the untouched source mesh, so once one
# character of a given gender/outfit/part has paid for it, every other
# instance of that same part can just reuse the result.
static var _fixed_mesh_cache: Dictionary = {}  # source mesh resource_path -> Array of per-surface {"prim", "arrays", "material"}


func _ready() -> void:
	build()


func build() -> void:
	for c in get_children():
		c.queue_free()
	part_insts.clear()
	skeleton = null
	anim_player = null
	# build() always creates a brand-new Skeleton3D (e.g. switching gender
	# swaps in a whole different rig), so any bone indices cached against the
	# PREVIOUS skeleton must be thrown away too -- otherwise _cache_leg_bones()
	# sees _leg_bones already populated and keeps the stale indices, which
	# then get applied to the new skeleton's (different) bone layout. Still
	# being in-bounds there by coincidence, rather than erroring, is what made
	# this silently clobber the wrong bone instead of failing loudly.
	_leg_bones.clear()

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
			_fix_cross_side_skin_weights(mi)
		part_root.queue_free()

	_apply_skin_tone()
	_apply_hair_color()
	_apply_clothing_color()

	# This rig's own rest pose holds an arm raised, so a freshly built
	# character must never be left showing it -- start in the relaxed
	# standing pose immediately rather than waiting for something else to
	# call stand_pose() first.
	stand_pose()


# At least one of this project's outfit meshes (the male Casual_Hoodie body)
# ships with a stray vertex weight: a handful of vertices blend in a bone from
# the OPPOSITE side of the body (e.g. a left-thumb vertex also carrying a
# chunk of weight on a right-arm bone) alongside their real, dominant bone.
# In the model's rest pose both sides sit close together so it's invisible,
# but once a pose rotates one arm far from the other (as sit_pose() does),
# that stray weight drags the vertex toward the wrong arm entirely, showing
# up as a thin stray limb. Strip any such mismatched-side weight back onto
# the vertex's own dominant bone instead of trying to hand-fix the asset.
func _fix_cross_side_skin_weights(mi: MeshInstance3D) -> void:
	var mesh := mi.mesh
	if mesh == null or not (mesh is ArrayMesh):
		return
	var cache_key: String = mesh.resource_path
	if cache_key != "" and _fixed_mesh_cache.has(cache_key):
		# Reuse the already-fixed per-surface data, but still build a brand
		# new ArrayMesh for this node -- handing two different MeshInstance3D
		# nodes the literal same Mesh *resource* (rather than just the same
		# already-computed vertex data) trips a null-material assertion deep
		# in the renderer the moment a second node shares it, so what's cached
		# is the expensive-to-recompute data, never the mesh object itself.
		var cached: Array = _fixed_mesh_cache[cache_key]
		mi.mesh = _build_mesh_from_surfaces(cached)
		return
	var surfaces: Array = []
	for s in range(mesh.get_surface_count()):
		var arrays := mesh.surface_get_arrays(s)
		var bones: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
		if not bones.is_empty():
			var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
			var vert_count: int = arrays[Mesh.ARRAY_VERTEX].size()
			var bones_per_vertex: int = bones.size() / vert_count
			for vi in range(vert_count):
				var base := vi * bones_per_vertex
				var max_w := 0.0
				var max_k := 0
				for k in range(bones_per_vertex):
					if weights[base + k] > max_w:
						max_w = weights[base + k]
						max_k = k
				var dominant_side := _bone_side(bones[base + max_k])
				if dominant_side == "":
					continue
				var reclaimed := 0.0
				for k in range(bones_per_vertex):
					if k == max_k or weights[base + k] <= 0.0:
						continue
					var side := _bone_side(bones[base + k])
					if side != "" and side != dominant_side:
						reclaimed += weights[base + k]
						weights[base + k] = 0.0
				if reclaimed > 0.0:
					weights[base + max_k] += reclaimed
			arrays[Mesh.ARRAY_WEIGHTS] = weights
		surfaces.append({
			"prim": mesh.surface_get_primitive_type(s),
			"arrays": arrays,
			"material": mesh.surface_get_material(s),
		})
	mi.mesh = _build_mesh_from_surfaces(surfaces)
	if cache_key != "":
		_fixed_mesh_cache[cache_key] = surfaces


func _build_mesh_from_surfaces(surfaces: Array) -> ArrayMesh:
	var fixed := ArrayMesh.new()
	for entry in surfaces:
		fixed.add_surface_from_arrays(entry["prim"], entry["arrays"])
		if entry["material"]:
			fixed.surface_set_material(fixed.get_surface_count() - 1, entry["material"])
	return fixed


# Returns "L", "R", or "" (no side, e.g. a spine/root bone) for a bone index,
# going by this rig's ".L"/".R" naming convention.
func _bone_side(bone_idx: int) -> String:
	var name := skeleton.get_bone_name(bone_idx)
	if name.ends_with("_end"):
		name = name.substr(0, name.length() - 4)
	if name.ends_with(".L"):
		return "L"
	if name.ends_with(".R"):
		return "R"
	return ""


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
		var foot_idx := skeleton.find_bone("Foot." + side)
		if upper_idx == -1 or lower_idx == -1 or foot_idx == -1:
			continue
		var upper_rest := skeleton.get_bone_global_rest(upper_idx)
		var lower_rest := skeleton.get_bone_global_rest(lower_idx)
		var foot_rest := skeleton.get_bone_global_rest(foot_idx)
		# This rig has no separate ankle/end marker bone -- Foot's own rest
		# position already sits at the ankle joint, so it doubles as the
		# ankle reference the lower-leg length and bend are measured against.
		var ankle_rest_pos: Vector3 = foot_rest.origin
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
	if gender == "male":
		_sit_pose_male()
	else:
		_sit_pose_female()


# The male and female rigs under this project disagree on enough of their
# rest-pose details (which way a fixed-angle rotation needs to turn, how far
# an arm starts from hanging straight down) that one shared implementation
# kept needing gender-specific branches bolted on, and a tweak aimed at one
# gender kept quietly breaking the other. Each gender now gets its own full
# copy of the seated pose instead, so either can be retuned on its own
# without any risk to the other.
func _sit_pose_male() -> void:
	_cache_leg_bones()
	if skeleton == null or _leg_bones.is_empty():
		return
	if anim_player:
		anim_player.stop()
	skeleton.reset_bone_poses()
	_bend_legs_for_sit()
	_relax_arms_male()


func _sit_pose_female() -> void:
	_cache_leg_bones()
	if skeleton == null or _leg_bones.is_empty():
		return
	if anim_player:
		anim_player.stop()
	skeleton.reset_bone_poses()
	_bend_legs_for_sit()
	_relax_arms_female()


# Work in world-aligned directions -- this character's own right hand,
# straight down, and this character's own forward -- converted into the
# skeleton's internal rest-pose space, instead of trusting the rig's own
# rest-pose offsets to already be "sideways" or "straight down". This part of
# the seated pose has not needed any gender-specific tuning (the direction-
# based approach below already sidesteps the male/female handedness mismatch
# that broke a fixed-angle version of this), so both _sit_pose_male() and
# _sit_pose_female() call this same helper; split it out into its own
# per-gender copy if that ever stops being true.
func _bend_legs_for_sit() -> void:
	var to_skel: Basis = skeleton.global_transform.basis.inverse()
	var lateral: Vector3 = (to_skel * global_transform.basis.x).normalized()
	var down: Vector3 = (to_skel * Vector3.DOWN).normalized()
	# This project's chairs and seated characters treat +Z (not Godot's usual
	# -Z "forward") as the facing direction after a yaw rotation -- see
	# _estimate_seat()'s own "fwd" in main.gd, which this has to match.
	var new_thigh_dir: Vector3 = (to_skel * global_transform.basis.z).normalized()
	# The rotation that tips the thigh from hanging straight down to pointing
	# forward is derived as the shortest-arc rotation between those two actual
	# directions, rather than a fixed +90 degree turn around "lateral": some
	# rigs' skeleton nodes carry a mirrored/reflected internal transform (seen
	# on this project's female rig), which flips what "lateral" means in
	# skeleton space without flipping "down" the same way, so a fixed-angle
	# turn around it bends the thigh backward instead of forward on those
	# rigs. Going from the two real directions sidesteps that entirely.
	var thigh_dot := clampf(down.dot(new_thigh_dir), -1.0, 1.0)
	var thigh_axis: Vector3 = down.cross(new_thigh_dir)
	if thigh_axis.length() < 0.001:
		thigh_axis = down.cross(lateral)
	thigh_axis = thigh_axis.normalized()
	var bend := Basis(thigh_axis, acos(thigh_dot))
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


# This rig's rest pose holds one arm raised, which reset_bone_poses() above
# brings back since the leg bend only ever overrides the leg bones. Bend each
# upper arm from its rest direction down to hanging at the character's side,
# and let the lower arm/wrist continue straight from there.
#
# Male-specific: confirmed via a headless dump of this rig's actual rest
# bones that both of the male rig's arms rest only about 30 degrees off
# straight down -- nowhere near degenerate, and small enough that rigidly
# carrying the rest pose's own elbow bend through the rotation (sharing the
# same "bend" basis as the upper arm) looks correct. The female rig needs
# more than this (see _relax_arms_female()), which is exactly why this is
# its own copy instead of one shared function with a branch in it.
func _relax_arms_male() -> void:
	var to_skel: Basis = skeleton.global_transform.basis.inverse()
	var target_dir: Vector3 = (to_skel * Vector3.DOWN).normalized()
	for side in ["L", "R"]:
		var shoulder_idx := skeleton.find_bone("Shoulder." + side)
		var upper_idx := skeleton.find_bone("UpperArm." + side)
		var lower_idx := skeleton.find_bone("LowerArm." + side)
		if shoulder_idx == -1 or upper_idx == -1 or lower_idx == -1:
			continue
		var shoulder_rest := skeleton.get_bone_global_rest(shoulder_idx)
		var upper_rest := skeleton.get_bone_global_rest(upper_idx)
		var lower_rest := skeleton.get_bone_global_rest(lower_idx)

		var rest_dir: Vector3 = (lower_rest.origin - upper_rest.origin).normalized()
		var dot := clampf(rest_dir.dot(target_dir), -1.0, 1.0)
		if dot >= 0.9999:
			continue
		var axis: Vector3 = rest_dir.cross(target_dir).normalized()
		var bend := Basis(axis, acos(dot))
		var new_upper_basis: Basis = bend * upper_rest.basis
		var upper_local_rot: Basis = shoulder_rest.basis.inverse() * new_upper_basis
		skeleton.set_bone_pose_rotation(upper_idx, upper_local_rot.get_rotation_quaternion())
		# The lower arm's parent (the upper arm) just got reoriented, so its
		# own local rotation has to be taken relative to that NEW upper-arm
		# orientation, not its rest one -- otherwise, whatever elbow bend the
		# rig's rest pose had gets replaced with an arbitrary "zero" rotation
		# instead of carried over, swinging the forearm out to a wrong angle.
		var new_lower_basis: Basis = bend * lower_rest.basis
		var lower_local_rot: Basis = new_upper_basis.inverse() * new_lower_basis
		skeleton.set_bone_pose_rotation(lower_idx, lower_local_rot.get_rotation_quaternion())


# Female-specific: unlike the male rig, this rig's rest pose holds one arm
# out almost perfectly to the side (confirmed via a headless dump: ~86
# degrees off straight down, versus the male's ~30), while the other arm is
# an ordinary small correction much like the male's. Rigidly carrying the
# rest pose's own elbow bend through a small correction looks right (same as
# the male), but doing that through an 86-degree sweep points the forearm
# somewhere that no longer reads as a relaxed hanging arm, even though the
# math is internally consistent -- so past a certain correction size, this
# straightens the forearm out instead of preserving a rest-pose elbow bend
# that was never meant for this much of a swing.
func _relax_arms_female() -> void:
	var to_skel: Basis = skeleton.global_transform.basis.inverse()
	var target_dir: Vector3 = (to_skel * Vector3.DOWN).normalized()
	var lateral: Vector3 = (to_skel * global_transform.basis.x).normalized()
	for side in ["L", "R"]:
		var shoulder_idx := skeleton.find_bone("Shoulder." + side)
		var upper_idx := skeleton.find_bone("UpperArm." + side)
		var lower_idx := skeleton.find_bone("LowerArm." + side)
		if shoulder_idx == -1 or upper_idx == -1 or lower_idx == -1:
			continue
		var shoulder_rest := skeleton.get_bone_global_rest(shoulder_idx)
		var upper_rest := skeleton.get_bone_global_rest(upper_idx)
		var lower_rest := skeleton.get_bone_global_rest(lower_idx)

		var rest_dir: Vector3 = (lower_rest.origin - upper_rest.origin).normalized()
		var dot := clampf(rest_dir.dot(target_dir), -1.0, 1.0)
		if dot >= 0.9999:
			continue
		var axis: Vector3 = rest_dir.cross(target_dir)
		if axis.length() < 0.001:
			axis = lateral
		axis = axis.normalized()
		var bend := Basis(axis, acos(dot))
		var new_upper_basis: Basis = bend * upper_rest.basis
		var upper_local_rot: Basis = shoulder_rest.basis.inverse() * new_upper_basis
		skeleton.set_bone_pose_rotation(upper_idx, upper_local_rot.get_rotation_quaternion())
		var new_lower_basis: Basis = new_upper_basis if dot < 0.5 else bend * lower_rest.basis
		var lower_local_rot: Basis = new_upper_basis.inverse() * new_lower_basis
		skeleton.set_bone_pose_rotation(lower_idx, lower_local_rot.get_rotation_quaternion())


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


# Each outfit's own materials are named inconsistently across this asset pack
# -- some by garment ("Suit", "Tie"), some by their original color ("Purple",
# "White") -- so there's no single keyword to match the way "skin"/"hair"
# work above. Recoloring every material that isn't skin is the one rule that
# holds for any outfit: it overwrites the whole outfit with one chosen color
# rather than picking out individual garment pieces, which is a deliberate
# simplification, not an oversight. An empty clothing_color_name (the
# default) leaves every outfit showing its own original colors untouched.
func _apply_clothing_color() -> void:
	if clothing_color_name == "" or not CLOTHING_COLORS.has(clothing_color_name):
		return
	var color: Color = CLOTHING_COLORS[clothing_color_name]
	for part in ["Body", "Legs", "Feet"]:
		if not part_insts.has(part):
			continue
		for mi in part_insts[part]:
			_tint_surfaces_excluding(mi, "skin", color)


func _tint_surfaces_excluding(root: Node, keyword: String, color: Color) -> void:
	if root == null:
		return
	if root is MeshInstance3D:
		var mi: MeshInstance3D = root as MeshInstance3D
		if mi.mesh:
			for i in range(mi.mesh.get_surface_count()):
				var mat: Material = mi.mesh.surface_get_material(i)
				if mat and not (keyword.to_lower() in mat.resource_name.to_lower()):
					var dup: Material = mat.duplicate()
					dup.albedo_color = color
					mi.set_surface_override_material(i, dup)
	for c in root.get_children():
		_tint_surfaces_excluding(c, keyword, color)
