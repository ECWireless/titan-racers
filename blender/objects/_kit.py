"""Shared helpers: the kit's finishes, building parts from bmesh, baking
their soft shadowing, cutting what is never seen, and packing the mesh file.

Blender works Z up; the mesh file is the game's frame (Y up, +Z the front),
origin at the box's centre. Objects are modelled standing on Blender's
ground (z = 0), centred on x and y, their front toward Blender's -Y.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# ------------------------------------------------------------------ finishes
# KIT_MINERAL_CODE and KIT_CLOTH in src/game/course/course-building-kit-geometry.ts.
TIMBER = 6
CLOTH = 7
CLOTH_PLAIN = 0
CLOTH_APPLES = 2000
CLOTH_BURLAP = 5000
# Timber's UV1 y: boards' width, plus 20 where they are slats with gaps.
SLATS = 20


def linear(hex_color: str) -> tuple[float, float, float]:
    value = int(hex_color[1:], 16)
    out = []
    for shift in (16, 8, 0):
        c = ((value >> shift) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def mul(a, k):
    return tuple(x * k for x in a)


# The stall's own colours (course-building-kit-pieces.ts).
HARDWOOD = linear("#b08347")
SILVER = linear("#9c9a93")
SACKING = linear("#958a76")
SACKING_DARK = linear("#6e6352")
PRODUCE_RED = linear("#8e1e16")
PRODUCE_GREEN = linear("#78a832")
PRODUCE_PEAR = linear("#b8a640")
STEEL = linear("#34404a")


def weathered(silver: float, tone: float = 1.0):
    """The oiled hardwood silvered toward grey, as the stall's `weathered`."""
    return mul(mix(HARDWOOD, SILVER, silver), tone)


# ------------------------------------------------------------------- parts
@dataclass
class Finish:
    """How a part is drawn: `mineral` (with its code and UV1 y) or `coat`."""

    piece: str
    code: int = 0
    uv1y: float = 0.0
    gloss: float = 0.0


def timber(board: float = 0.0) -> Finish:
    return Finish("mineral", TIMBER, board)


def slatted(board: float) -> Finish:
    return Finish("mineral", TIMBER, board + SLATS)


def cloth(pattern: int = CLOTH_PLAIN) -> Finish:
    return Finish("mineral", CLOTH, pattern)


def coat(gloss: float) -> Finish:
    return Finish("coat", 0, 0.0, gloss)


@dataclass
class Part:
    object: bpy.types.Object
    finish: Finish
    # On coat the baked shadowing darkens the colour: open is 1, fully
    # shadowed is `shadow_floor`.
    shadow_floor: float = 0.4


@dataclass
class Model:
    name: str
    size: tuple[float, float, float]  # the game's x, y, z
    cap: int
    parts: list[Part]
    stand_in: bmesh.types.BMesh
    ao_distance: float
    ground: bool = True
    # Where it may be seen from: any camera outside its box, at least
    # `camera_low` off the ground and up to straight overhead (karts in the
    # air, cameras on roofs), and as near as `near`. `cull` False keeps
    # every face.
    cull: bool = True
    camera_low: float = 0.1
    near: float = 0.15
    occluders: list[bpy.types.Object] = field(default_factory=list)


def new_bmesh():
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")
    bm.loops.layers.float_color.new("tint")
    return bm


def layers(bm):
    return bm.loops.layers.uv["UVMap"], bm.loops.layers.float_color["tint"]


def paint(bm, color, faces=None):
    """Sets the tint of `faces` (default all) to a linear RGB colour."""
    _, tint = layers(bm)
    rgba = (*color, 1.0)
    for f in faces if faces is not None else bm.faces:
        for loop in f.loops:
            loop[tint] = rgba


def to_object(bm, name: str, smooth: bool | float = True) -> bpy.types.Object:
    """Makes a scene object of `bm` (which is freed). `smooth`: True for all
    smooth, False for flat, or an angle in degrees above which edges split."""
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth is False:
        mesh.shade_flat()
    else:
        mesh.shade_smooth()
        if smooth is not True:
            mesh.set_sharp_from_angle(angle=math.radians(smooth))
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def set_shade(ob: bpy.types.Object, values: list[float]):
    """Extra shadowing per vertex (1 open), multiplied into the bake."""
    attr = ob.data.attributes.new("shade", "FLOAT", "POINT")
    attr.data.foreach_set("value", values)


def apply_modifiers(ob: bpy.types.Object):
    """Bakes an object's modifier stack into its mesh."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = ob.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(evaluated)
    old = ob.data
    ob.modifiers.clear()
    ob.data = mesh
    bpy.data.meshes.remove(old)


# --------------------------------------------------------------- the bake
AO_SAMPLES = 256
# Soft shadowing is kept in these steps, so a rerun writes the same bytes.
AO_STEPS = 40


def bake_ao(model: Model):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = AO_SAMPLES
    scene.cycles.seed = 0
    scene.cycles.use_denoising = False
    if scene.world is None:
        scene.world = bpy.data.worlds.new("world")
    scene.world.light_settings.distance = model.ao_distance
    ground = None
    if model.ground:
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=2.0)
        ground = to_object(bm, "ground", smooth=False)
    bpy.ops.object.select_all(action="DESELECT")
    for part in model.parts:
        mesh = part.object.data
        attr = mesh.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
        mesh.color_attributes.active_color = attr
        part.object.select_set(True)
    bpy.context.view_layer.objects.active = model.parts[0].object
    result = bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    if result != {"FINISHED"}:
        raise RuntimeError(f"{model.name}: AO bake failed: {result}")
    return ground


# -------------------------------------------------------------- the cull
VIEW_DIRECTIONS = 1600


def view_directions(count: int = VIEW_DIRECTIONS) -> list[Vector]:
    """Evenly spread directions over the whole sphere (a Fibonacci sphere)."""
    out = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(count):
        z = 1 - 2 * (i + 0.5) / count
        r = math.sqrt(max(0.0, 1 - z * z))
        a = golden * i
        out.append(Vector((math.cos(a) * r, math.sin(a) * r, z)))
    return out


def camera_reach(model: Model, p: Vector, d: Vector) -> float | None:
    """How far along d from p the ray must stay clear for a camera to see p:
    the nearest point on it outside the object's box and at least `near`
    from p. None if no camera can stand on the ray (it falls below
    `camera_low` first)."""
    sx, sy, sz = model.size  # the game's x, y, z: Blender's x, z, y
    lo = (-sx / 2, -sz / 2, 0.0)
    hi = (sx / 2, sz / 2, sy)
    exit_at = math.inf
    for axis in range(3):
        if d[axis] > 1e-9:
            exit_at = min(exit_at, (hi[axis] - p[axis]) / d[axis])
        elif d[axis] < -1e-9:
            exit_at = min(exit_at, (lo[axis] - p[axis]) / d[axis])
    reach = max(0.0, exit_at, model.near)
    if d.z < 0 and p.z + d.z * reach < model.camera_low:
        return None
    return reach


def cull_hidden(model: Model, ground):
    """Deletes every face no camera can see: from no point of it is there a
    clear line to anywhere a camera may be (outside the box, on or above
    `camera_low`, at least `near` away)."""
    if not model.cull:
        return
    occluders = [p.object for p in model.parts] + model.occluders
    if ground is not None:
        occluders.append(ground)
    verts, polys = [], []
    for ob in occluders:
        base = len(verts)
        verts += [v.co.copy() for v in ob.data.vertices]
        polys += [[base + i for i in p.vertices] for p in ob.data.polygons]
    tree = BVHTree.FromPolygons(verts, polys, all_triangles=False, epsilon=0.0)
    directions = view_directions()
    # Keep each corner's normal as it was before the cut, so a face's
    # shading does not change when its hidden neighbours go.
    for part in model.parts:
        mesh = part.object.data
        kept = mesh.attributes.new("kept_normal", "FLOAT_VECTOR", "CORNER")
        kept.data.foreach_set("vector", [c for n in mesh.corner_normals for c in n.vector])
    for part in model.parts:
        bm = bmesh.new()
        bm.from_mesh(part.object.data)
        bm.normal_update()
        hidden = []
        for f in bm.faces:
            n = f.normal
            centre = f.calc_center_median()
            samples = [centre] + [v.co.lerp(centre, 0.3) for v in f.verts]
            seen = False
            for d in directions:
                if d.dot(n) < 0.02:
                    continue
                for p in samples:
                    origin = p + n * 0.0004 + d * 0.0004
                    reach = camera_reach(model, origin, d)
                    if reach is None:
                        continue
                    if tree.ray_cast(origin, d, reach)[0] is None:
                        seen = True
                        break
                if seen:
                    break
            if not seen:
                hidden.append(f)
        bmesh.ops.delete(bm, geom=hidden, context="FACES")
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
        bm.to_mesh(part.object.data)
        bm.free()


# ------------------------------------------------------------- the file
POSITION = 10_000
NORMAL = 1_000
COLOR = 1_000
UV = 10_000


def to_game(v, half_height: float):
    return (v[0], v[2] - half_height, -v[1])


def pack_piece(parts: list[Part], half_height: float):
    out = {"positions": [], "normals": [], "colors": [], "uvs": [], "uvs1": [], "indices": []}
    seen: dict[tuple, int] = {}
    for part in parts:
        mesh = part.object.data
        mesh.calc_loop_triangles()
        kept = mesh.attributes.get("kept_normal")
        normals = kept.data if kept else mesh.corner_normals
        uv = mesh.uv_layers["UVMap"].data
        tint = mesh.color_attributes["tint"].data
        ao_attr = mesh.color_attributes.get("ao")
        shade = mesh.attributes.get("shade")
        f = part.finish
        for tri in mesh.loop_triangles:
            for loop_index in tri.loops:
                vi = mesh.loops[loop_index].vertex_index
                co = to_game(mesh.vertices[vi].co, half_height)
                n = Vector(to_game(normals[loop_index].vector, 0.0)).normalized()
                ao = ao_attr.data[vi].color[0] if ao_attr else 1.0
                if shade is not None:
                    ao *= shade.data[vi].value
                ao = round(min(1.0, max(0.0, ao)) * AO_STEPS) / AO_STEPS
                rgb = tint[loop_index].color[:3]
                if f.piece == "coat":
                    k = part.shadow_floor + (1 - part.shadow_floor) * ao
                    rgba = (*(c * k for c in rgb), f.gloss)
                    uv0 = (0, 0)
                    uv1 = (0, 0)
                else:
                    rgba = (*rgb, ao)
                    uv0 = tuple(round(c * UV) for c in uv[loop_index].uv)
                    uv1 = (f.code, round(f.uv1y * UV))
                key = (
                    tuple(round(c * POSITION) for c in co),
                    tuple(round(c * NORMAL) for c in n),
                    tuple(round(c * COLOR) for c in rgba),
                    uv0,
                    uv1,
                )
                index = seen.get(key)
                if index is None:
                    index = seen[key] = len(seen)
                    out["positions"] += key[0]
                    out["normals"] += key[1]
                    out["colors"] += key[2]
                    out["uvs"] += key[3]
                    out["uvs1"] += key[4]
                out["indices"].append(index)
    return out


def pack_stand_in(bm, half_height: float):
    out = {"positions": [], "normals": [], "indices": []}
    seen: dict[tuple, int] = {}
    bm.normal_update()
    for f in bm.faces:
        n = Vector(to_game(f.normal, 0.0)).normalized()
        nk = tuple(round(c * NORMAL) for c in n)
        corners = []
        for v in f.verts:
            key = (tuple(round(c * POSITION) for c in to_game(v.co, half_height)), nk)
            index = seen.get(key)
            if index is None:
                index = seen[key] = len(seen)
                out["positions"] += key[0]
                out["normals"] += key[1]
            corners.append(index)
        for i in range(1, len(corners) - 1):
            out["indices"] += [corners[0], corners[i], corners[i + 1]]
    return out
