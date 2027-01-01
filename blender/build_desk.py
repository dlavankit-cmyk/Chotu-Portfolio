"""Builds the desk in Blender from src/content/desk-layout.json, the file the site reads too.

python build_desk.py <out.blend>      (with the bpy package, or: blender -b -P build_desk.py -- <out.blend>)

Two scenes, Desktop and Phone. What sits the same in both is one object shown in both; what differs on the
phone is an object of its own, named "... (phone)". Nothing is joined: every thing is separate and named.
"""
import json, math, os, sys
import bpy, bmesh
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L = json.load(open(os.path.join(ROOT, "src/content/desk-layout.json")))
OUT = os.path.abspath(sys.argv[-1])
R = math.radians
B = lambda p: Vector((p[0], -p[2], p[1]))  # three.js axes to Blender's

bpy.ops.wm.read_factory_settings(use_empty=True)
desktop = bpy.context.scene
desktop.name = "Desktop"
phone = bpy.data.scenes.new("Phone")
SETS = {}


def collection(name, where):
    """One collection per group and per scene it belongs to ("both", "desktop" or "phone")."""
    key = (name, where)
    if key not in SETS:
        c = bpy.data.collections.new(name if where == "both" else f"{name} ({where})")
        for scene, form in ((desktop, "desktop"), (phone, "phone")):
            if where in ("both", form):
                scene.collection.children.link(c)
        SETS[key] = c
    return SETS[key]


def file_under(o, name, where="both"):
    for c in list(o.users_collection):
        c.objects.unlink(o)
    collection(name, where).objects.link(o)
    return o


def material(name, colour, emit=0.0, rough=0.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*colour, 1)
        b.inputs["Emission Strength"].default_value = emit
    return m


def box(name, size, at, mat, turn=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    o.location, o.rotation_euler.z = at, turn
    return o


def cone(name, r1, r2, depth, at, mat):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=64, radius1=r1, radius2=r2, depth=depth)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    o.location = at
    return o


def ball(name, at, r, mat, lean=0.0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=24, radius=1)
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    o.location, o.scale, o.rotation_euler.x = B(at), (r[0], r[2], r[1]), -R(lean)
    return o


linear = lambda h: [((int(h[i : i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (0, 2, 4)]
dark, metal, thing = material("monitor body", (0.02,) * 3), material("rack metal", (0.07,) * 3), material("placeholder", (0.24,) * 3)

t = L["table"]
depth = t["frontZ"] - t["backZ"]
file_under(box("table", (t["width"], depth, t["thickness"]), (0, -(t["frontZ"] + t["backZ"]) / 2, -t["thickness"] / 2), material("table", (0.62,) * 3)), "Table")

w, room = L["wall"], L["room"]
# closed on every side: wherever the camera turns, it looks at something
deep, tall = room["back"] - w["z"], room["ceiling"] - room["floor"]
mid = ((room["ceiling"] + room["floor"]) / 2, -(room["back"] + w["z"]) / 2)
file_under(box("wall", (room["halfWidth"] * 2, 0.02, tall), (0, -w["z"] + 0.01, mid[0]), dark), "Wall")
file_under(box("room back", (room["halfWidth"] * 2, 0.02, tall), (0, -room["back"] - 0.01, mid[0]), dark), "Room")
file_under(box("room left", (0.02, deep, tall), (-room["halfWidth"] - 0.01, mid[1], mid[0]), dark), "Room")
file_under(box("room right", (0.02, deep, tall), (room["halfWidth"] + 0.01, mid[1], mid[0]), dark), "Room")
file_under(box("floor", (room["halfWidth"] * 2, deep, 0.02), (0, mid[1], room["floor"] - 0.01), dark), "Room")
file_under(box("ceiling", (room["halfWidth"] * 2, deep, 0.02), (0, mid[1], room["ceiling"] + 0.01), dark), "Room")
for i, x in enumerate(w["posts"]):
    file_under(box(f"rack post {i + 1}", (0.035, 0.035, w["height"]), (x, -w["z"] - 0.03, w["height"] / 2), metal), "Wall")
for i, y in enumerate(w["rails"]):
    file_under(box(f"rack rail {i + 1}", (t["width"], 0.03, 0.03), (0, -w["z"] - 0.06, y), metal), "Wall")
for i, line in enumerate(w["cables"]):
    cu = bpy.data.curves.new(f"wall cable {i + 1}", "CURVE")
    cu.dimensions, cu.bevel_depth = "3D", 0.008
    s = cu.splines.new("BEZIER")
    s.bezier_points.add(len(line) - 1)
    for p, (x, y) in zip(s.bezier_points, line):
        p.co = (x, -w["z"] - 0.1, y)
        p.handle_left_type = p.handle_right_type = "AUTO"
    cu.materials.append(metal)
    file_under(bpy.data.objects.new(cu.name, cu), "Wall")

TINT = {"commercials": "c4562a", "edits": "e07a34", "influencers": "2f8f63", "cafes": "3f8fa8"}
for name, m in L["monitors"].items():
    screen = material(f"{name} screen", linear(TINT[m["category"]]), 1 if m["main"] else 0.45)
    for form in ("desktop", "phone"):
        p, label = m[form], f"monitor {name}" + (" (phone)" if form == "phone" else "")
        x, y = p["width"] / 2, p["height"] / 2
        me = bpy.data.meshes.new(label + " screen")
        me.from_pydata([(-x, 0, -y), (x, 0, -y), (x, 0, y), (-x, 0, y)], [], [(0, 1, 2, 3)])
        uv = me.uv_layers.new(name="UVMap")
        for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
            uv.data[i].uv = c
        me.materials.append(screen)
        o = bpy.data.objects.new(label + " screen", me)
        o.location, o.rotation_euler.z = B(p["at"]), R(p["ry"])
        file_under(o, "Monitors", form)
        b = file_under(box(label + " body", (p["width"] + 0.024, 0.03, p["height"] + 0.024), (0, 0.0165, 0), dark), "Monitors", form)
        b.parent = o

for q in L["objects"]:
    forms = {"desktop": q, "phone": {**q, **q.get("phone", {})}}
    for form, o in forms.items():
        if o.get("hidden") or (form == "phone" and not q.get("phone")):
            continue
        name = o["name"] + (" (phone)" if form == "phone" else "")
        k = o.get("scale", 1)
        h = (o["size"][1] if "size" in o else o["h"]) * k
        at = (o["at"][0], -o["at"][1], h / 2)
        made = box(name, (o["size"][0] * k, o["size"][2] * k, h), at, thing, R(o.get("ry", 0))) if "size" in o else cone(name, o["r"] * k, o["r"] * k, h, at, thing)
        file_under(made, "Objects", "both" if not q.get("phone") else form)

grey = material("stand-in", (0.16,) * 3)
for i, (at, r, lean) in enumerate(L["person"]["balls"]):
    file_under(ball(("person head", "person body")[i], at, r, grey, lean), "Person")
for i, (a, b, ra, rb) in enumerate(L["person"]["limbs"]):
    name = ("shoulders", "left upper arm", "left forearm", "left hand", "right upper arm", "right forearm", "right hand")[i]
    d = B(b) - B(a)
    o = cone(f"person {name}", ra, rb, d.length, (B(a) + B(b)) / 2, grey)
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
    file_under(o, "Person")
    file_under(ball(f"person {name} start", a, (ra,) * 3, grey), "Person")
    file_under(ball(f"person {name} end", b, (rb,) * 3, grey), "Person")

q = L["light"]["lamp"]
la = bpy.data.lights.new("lamp pool", "SPOT")
la.energy, la.spot_size, la.spot_blend, la.shadow_soft_size = q["power"] * 6, R(min(178, q["spreadDeg"] * 2)), 1, 0.08
la.color = linear(q["colour"][1:])
lamp = bpy.data.objects.new("lamp pool", la)
lamp.location = B(q["at"])
lamp.rotation_euler = (B(q["to"]) - lamp.location).to_track_quat("-Z", "Y").to_euler()
file_under(lamp, "Light")

world = bpy.data.worlds.new("dark")
world.use_nodes = True
next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (0.012, 0.014, 0.022, 1)

c = L["camera"]
for scene, form, size in ((desktop, "desktop", (1440, 810)), (phone, "phone", (390, 844))):
    a = size[0] / size[1]
    half = c["phone"]["halfWidth"] / a if form == "phone" else max(c["desktop"]["halfHeight"], c["desktop"]["halfWidth"] / a)
    cam = bpy.data.cameras.new(f"camera {form}")
    cam.sensor_fit, cam.angle_y, cam.clip_start = "VERTICAL", 2 * math.atan(half), 0.05
    o = bpy.data.objects.new(cam.name, cam)
    o.location, o.rotation_euler = B(c["position"]), (R(90 - c["pitchDownDeg"]), 0, 0)
    file_under(o, "Camera", form)
    scene.camera, scene.world = o, world
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.engine, scene.view_settings.view_transform = "CYCLES", "Standard"
    scene.cycles.samples, scene.cycles.use_denoising = 24, True
    scene.unit_settings.system = "METRIC"

# the cameras for the finished pictures: one wide plate each, and one that looks all the way round for what lies past it
for scene, form in ((desktop, "desktop"), (phone, "phone")):
    p = L["plate"][form]
    wide, high = 2 * p["halfWidth"], p["up"] + p["down"]
    cam = bpy.data.cameras.new(f"plate {form}")
    cam.sensor_fit, cam.sensor_width, cam.clip_start = "HORIZONTAL", 36, 0.05
    cam.lens = 36 / wide
    # more below the middle than above: the picture is shifted, not tilted. Blender counts shifts in widths or heights, whichever is longer
    cam.shift_y = (p["up"] - p["down"]) / 2 / (wide if cam.sensor_fit == "HORIZONTAL" else max(wide, high))
    cam["pixels"] = [p["pixels"], round(p["pixels"] * high / wide)]
    o = bpy.data.objects.new(cam.name, cam)
    o.location, o.rotation_euler = B(c["position"]), (R(90 - c["pitchDownDeg"]), 0, 0)
    file_under(o, "Camera", form)
cam = bpy.data.cameras.new("surround")
cam.type, cam.clip_start = "PANO", 0.05
cam.panorama_type = "EQUIRECTANGULAR"
cam["pixels"] = [L["plate"]["surround"]["pixels"], L["plate"]["surround"]["pixels"] // 2]
o = bpy.data.objects.new(cam.name, cam)
o.location, o.rotation_euler = B(c["position"]), (R(90), 0, 0)
file_under(o, "Camera")

bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
