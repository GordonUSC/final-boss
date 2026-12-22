# Blender: top-down orthographic court for Steven's play tutor. 16:9 render, court centered.
# Court spans x -9..9, y -4.5..4.5 so overlays map linearly: px = (x+10)/20, py = (5.625 - y)/11.25
import bpy, math
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
sc.render.filepath = '/Users/gordonai/work/final-boss/steven/assets/court-map.png'
sc.render.film_transparent = False
sc.view_settings.view_transform = 'Standard'
sc.view_settings.look = 'None'
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.012, 0.009, 0.025, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 0.6

def mat(name, rgb, emit=0.0, rough=0.5, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*rgb, 1)
        b.inputs['Emission Strength'].default_value = emit
    return m

def hexc(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    return tuple((v/12.92) if v <= 0.04045 else ((v+0.055)/1.055)**2.4 for v in c)

floor = mat('floor', hexc('#6b4a2e'), rough=0.25)
apron = mat('apron', hexc('#1a1328'), rough=0.6)
line = mat('line', hexc('#F6E7C8'), emit=2.5)
gold = mat('gold', hexc('#FFC93C'), emit=0.6, rough=0.3)
red = mat('red', hexc('#E8173A'), emit=0.5, rough=0.35)
ball = mat('ball', hexc('#c81f2c'), rough=0.55)
neutral = mat('neutral', hexc('#19D3C5'), emit=1.0)

bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, -0.01)); a = bpy.context.object; a.scale = (24, 14, 1); a.data.materials.append(apron)
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0)); f = bpy.context.object; f.scale = (18, 9, 1); f.data.materials.append(floor)

def bar(x, y, sx, sy, m=line):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, 0.01)); o = bpy.context.object
    o.scale = (sx, sy, 0.01); o.data.materials.append(m)
# boundary
bar(0, 4.5, 18.1, 0.08); bar(0, -4.5, 18.1, 0.08); bar(9, 0, 0.08, 9.1); bar(-9, 0, 0.08, 9.1)
bar(0, 0, 0.12, 9.0)                       # center line
for x in (-3, 3): bar(x, 0, 0.05, 9.0, neutral)   # attack / neutral lines

for i, y in enumerate((-3.2, -1.6, 0, 1.6, 3.2)):  # 5 balls on the center line
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.42, location=(0, y, 0.42)); o = bpy.context.object
    o.data.materials.append(ball); bpy.ops.object.shade_smooth()

def puck(x, y, m):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.38, depth=0.25, location=(x, y, 0.13)); o = bpy.context.object
    o.data.materials.append(m)
ys = (-3.6, -2.6, -1.5, -0.5, 0.5, 1.5, 2.6, 3.6)
for y in ys: puck(-8.2, y, gold)   # FINAL BOSS, left back line
for y in ys: puck(8.2, y, red)     # opponents, right back line

bpy.ops.object.light_add(type='AREA', location=(0, 0, 14)); L = bpy.context.object; L.data.energy = 1800; L.data.size = 22
bpy.ops.object.light_add(type='SPOT', location=(-10, -8, 9)); S = bpy.context.object; S.data.energy = 2500; S.data.color = hexc('#8a5cff'); S.rotation_euler = (math.radians(50), 0, math.radians(-50))
bpy.ops.object.camera_add(location=(0, 0, 30)); cam = bpy.context.object
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 20; sc.camera = cam
bpy.ops.render.render(write_still=True)
print('rendered', sc.render.filepath)
