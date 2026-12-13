"""Build and pose original miniatures in Blender 4.3. No external assets.

blender -b -t 4 -P scripts/sculpt-warriors.py -- /tmp/poses general white
See docs/RELEASE_QA_v0.1.24.md for packing. Units face local -Y.
"""
import math
import os
import sys
from math import pi, sin, cos, radians as rad
import bpy
from mathutils import Vector

out, role, side, *frames = sys.argv[sys.argv.index('--')+1:]
os.makedirs(out, exist_ok=True)
tiger, panda, fox = (role == r for r in ['general', 'shield', 'spear'])
assert tiger or panda or fox
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = int(os.getenv('SAMPLES', '24'))
scene.cycles.max_bounces = 3
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 384, 256
scene.render.resolution_percentage = int(os.getenv('SIZE', '100'))
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Valley sky')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.48,.57,.75,1)
scene.render.use_persistent_data = True
bpy.ops.object.camera_add(location=(.28,-14,3.52))
camera = scene.camera = bpy.context.object
camera.rotation_euler = (Vector((.28,0,1.76))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO'
camera.data.ortho_scale=5.87

def light(at, power, size, tint):
    bpy.ops.object.light_add(type='AREA', location=at)
    o = bpy.context.object
    o.rotation_euler = (Vector((0,0,1.65))-o.location).to_track_quat('-Z','Y').to_euler()
    o.data.energy, o.data.size, o.data.color = power, size, tint

light((-3,-4,6),430,4,(1,.88,.71))
light((4,-3,3),210,3,(.66,.84,1))
light((1,3,4.5),790,2.8,(1,.48,.17))
light((-2,1,1.8),120,1.5,(.57,.8,1))
# Fur never changes sides. Enamel, cloth and metalwork carry the faction.
chrome, white, ink, nose = 'd4e7fc','fff5db','21151a','3b181a'
fur = 'ff9923' if tiger else white if panda else 'ed5214'
if side == 'white':
    armor, lacquer, silk = 'fffdf3','edf6ff','f5fbff'
    gold, brass, accent, trim = 'ffdb83','779bb9','1272ba','91ecff'
elif side == 'black':
    armor, lacquer, silk = '101522','0e101a','12101c'
    gold, brass, accent, trim = 'c68246','543325','b60c24','ff4a2c'
else:
    raise ValueError(side)
materials={}
def mat(code):
    if code not in materials:
        m=bpy.data.materials.new(code)
        m.use_nodes=True
        p=m.node_tree.nodes.get('Principled BSDF')
        p.inputs['Base Color'].default_value=tuple((v/255)**2.2 for v in bytes.fromhex(code))+(1,)
        shiny=code in (gold,brass,chrome)
        p.inputs['Metallic'].default_value=.76 if shiny else .21 if code in (armor,accent) else 0
        p.inputs['Roughness'].default_value=.24 if shiny or code in (nose,'05060c') else .45
        materials[code]=m
    return materials[code]

def joint(parent, at, name):
    o=bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(o)
    o.parent,o.location=parent,at
    return o

def part(p,at,c,scale=(1,1,1),rot=(0,0,0),smooth=True):
    o=bpy.context.object
    o.parent,o.location,o.scale,o.rotation_euler=p,at,scale,rot
    o.data.materials.append(mat(c))
    if smooth:
        for f in o.data.polygons:f.use_smooth=True
    return o

def oval(p,at,s,c,rot=(0,0,0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=36,ring_count=22)
    return part(p,at,c,s,rot)

def rod(p,a,b,r,c,end=None,facets=32):
    v=Vector(b)-Vector(a)
    bpy.ops.mesh.primitive_cone_add(vertices=facets,radius1=r,radius2=r if end is None else end,depth=v.length)
    o=part(p,(Vector(a)+Vector(b))*.5,c,rot=v.to_track_quat('Z','Y').to_euler(),smooth=False)
    if facets>=16:
        mod=o.modifiers.new('Fillet','BEVEL')
        mod.width=min(.02,r*.18,v.length*.17)
        mod.segments=2
    return o

def mesh(p,points,faces,c,bevel=0):
    data=bpy.data.meshes.new(c)
    data.from_pydata(points,[],faces)
    data.materials.append(mat(c))
    o=bpy.data.objects.new(c,data)
    bpy.context.collection.objects.link(o)
    o.parent=p
    if bevel:
        mod=o.modifiers.new('Edge','BEVEL')
        mod.width=bevel
        mod.segments=3
    return o

def plate(p,points,c,depth=.04):
    back=[(x,y+depth,z) for x,y,z in points]
    n=len(points)
    return mesh(p,points+back,[list(range(n)),list(reversed(range(n,2*n)))]+
                [(i,n+i,n+(i+1)%n,(i+1)%n) for i in range(n)],c,.012)

def stroke(p,points,c,r):
    data=bpy.data.curves.new('Thread','CURVE')
    data.dimensions='3D'
    data.bevel_depth=r
    data.bevel_resolution=3
    curve=data.splines.new('BEZIER')
    curve.bezier_points.add(len(points)-1)
    for pt,loc in zip(curve.bezier_points,points):
        pt.co=loc[:3]
        pt.handle_left_type=pt.handle_right_type='AUTO'
        if len(loc)>3:pt.radius=loc[3]
    o=bpy.data.objects.new(c,data)
    bpy.context.collection.objects.link(o)
    o.parent=p
    data.materials.append(mat(c))
    return o

root=joint(None,(0,0,0),'Stance')
body=joint(root,(0,0,.69),'Torso')
head=joint(body,(0,-.012,1.52),'Head')
feet=[]
for s in (-1,1):
    foot=joint(root,(s*.302,-s*.11,0),'Boot')
    feet.append(foot)
    rod(foot,(0,0,.15),(0,0,.8),.149,ink,.20)
    oval(foot,(0,-.069,.146),(.201,.304,.145),lacquer)
    oval(foot,(0,-.08,.073),(.21,.302,.068),ink)
    for z in (.27,.4):rod(foot,(0,0,z),(0,0,z+.044),.176,gold)
    rod(foot,(0,0,.296),(0,0,.404),.17,armor)
    oval(foot,(0,-.168,.329),(.082,.03,.066),gold)
# Silhouette of a belted layered lamellar coat
oval(body,(0,0,.46),(.51,.397,.54),armor)
rod(body,(0,0,-.22),(0,0,.24),.574,armor,.432)
rod(body,(0,0,-.218),(0,0,-.166),.581,gold,.564)
for i in range(12):
    a=i*pi/6
    skirt=joint(body,(.486*sin(a),-.486*cos(a),.16),'Lamella')
    skirt.rotation_euler=(rad(-13),0,a)
    plate(skirt,[(-.114,0,.021),(-.125,0,-.33),(0,0,-.41),(.125,0,-.33),(.114,0,.021)],brass)
    plate(skirt,[(-.099,-.027,.01),(-.101,-.027,-.30),(0,-.027,-.368),(.101,-.027,-.30),(.099,-.027,.01)],armor)
    oval(skirt,(0,-.04,-.227),(.033,.02,.043),gold)
for z,col,d in ((.14,gold,.05),(.18,accent,.132),(.30,gold,.035)):
    rod(body,(0,0,z),(0,0,z+d),.46,col)
for z in (.39,.51,.63):
    stroke(body,[(-.42,-.23,z+.084),(0,-.41,z),(.42,-.23,z+.084)],gold,.023)
for r,c in [(.15,gold),(.11,brass),(.076,trim)]:
    oval(body,(0,-.46-(.15-r),.227),(r,.042,r),c)
# Head, muzzle, ears, stripes and eyes
w=.798 if panda else .72 if tiger else .665
oval(head,(0,0,0),(w,.605,.659),fur)
oval(head,(0,-.24,-.225),(w*.97,.43,.373),white)
for s in (-1,1):
    if fox:
        plate(head,[(s*.21,.012,.485),(s*.718,.054,1.004),(s*.683,0,.407),(s*.535,0,.18)],fur,.13)
        plate(head,[(s*.336,-.041,.469),(s*.663,-.025,.866),(s*.613,-.041,.36),(s*.51,-.041,.28)],ink)
        plate(head,[(s*.411,-.078,.4),(s*.61,-.059,.676),(s*.56,-.085,.28)],'f0a585')
    else:
        oval(head,(s*.556,0,.512),(.244,.15,.249),ink)
        if tiger:
            oval(head,(s*.556,-.049,.515),(.222,.14,.213),fur)
            oval(head,(s*.562,-.106,.528),(.152,.101,.153),'713023')
            oval(head,(s*.565,-.15,.528),(.111,.078,.103),'ffa182')
    if not panda:
        for i in range(3):
            stroke(head,[(s*.42,-.245,-.23+i*.15),(s*.643,-.234,-.259+i*.166,.72),
                         (s*(.88-.039*i),-.166,-.227+i*.173,.015)],white if i<2 else fur,.212)
    if panda:
        oval(head,(s*.332,-.528,.052),(.226,.096,.309),ink,(0,-s*.52,s*.35))
    else:
        oval(head,(s*.305,-.548,.033),(.219,.088,.19),white,(0,-s*.26,s*.45))
    eye=joint(head,(s*.303,-.578,.042),'Eye')
    eye.rotation_euler=(0,-s*.22,s*.38)
    oval(eye,(0,-.052,0),(.16,.071,.162),ink)
    oval(eye,(0,-.067,-.008),(.14,.07,.148),white)
    oval(eye,(-s*.017,-.094,0),(.113,.07,.141),'a7480c' if tiger else '364b4d' if panda else '652819')
    oval(eye,(-s*.018,-.124,.019),(.085,.048,.115),'05060c')
    oval(eye,(-.045,-.17,.063),(.036,.013,.036),'ffffff')
    oval(eye,(.035,-.169,-.021),(.014,.01,.014),'ffffff')
    stroke(eye,[(-s*.17,-.106,.065,.16),(-s*.085,-.13,.122),(s*.084,-.119,.17),
                (s*.232,-.029,.247,.01)],ink,.055 if not tiger else .068)
    if tiger:
        stroke(head,[(s*.656,-.163,.218,.93),(s*.594,-.34,.15),(s*.468,-.442,.103,.03)],ink,.068)
        stroke(head,[(s*.631,-.237,-.039),(s*.539,-.461,-.101,.025)],ink,.051)
        stroke(head,[(s*.41,-.18,.486),(s*.324,-.394,.381,.014)],ink,.071)
    oval(head,(s*.101,-.643,-.178),(.169,.123,.132),white)
    stroke(head,[(0,-.725,-.23),(.092*s,-.736,-.257),(.204*s,-.72,-.221,.04)],nose,.016)
oval(head,(0,-.75,-.1),(.118,.081,.065),nose)
oval(head,(0,-.77,-.122),(.073,.061,.064),nose)
if tiger:
    stroke(head,[(0,-.118,.646),(0,-.463,.44),(0,-.593,.218,.07)],ink,.066)
    for x,y,z in [(.196,-.452,.405),(.14,-.531,.314)]:
        stroke(head,[(-x,y+.032,z+.016,.02),(0,y-.015,z),(x,y+.032,z+.016,.02)],ink,.042)
# Banded brow, broad enough to read at board scale.
stroke(head,[(-w*.81,-.22,.31),(-w*.48,-.395,.388),(0,-.484,.411),
        (w*.48,-.395,.388),(w*.81,-.22,.31)],accent,.057)
# Circlet, jewel and crest
oval(head,(0,0,.636),(.345,.304,.09),brass)
oval(head,(0,-.01,.703),(.315,.29,.091),gold)
if panda:
    oval(head,(0,0,.817),(.272,.25,.213),ink)
    for x in [-.12,0,.12]:
        stroke(head,[(x,-.224,.794),(x,0,1.02),(x,.224,.794)],accent,.033)
else:
    for i in range(5):
        a=(i-2)*.68
        rod(head,(.241*sin(a),-.241*cos(a),.677),(.29*sin(a),-.29*cos(a),.884 if not i==2 else .94),.085,gold,.005,6)
oval(head,(0,-.307,.694),(.122,.074,.126),gold)
oval(head,(0,-.361,.696),(.076,.045,.086),accent)
if tiger:
    stroke(head,[(0,0,.785),(-.204,.193,1.127),(-.49,.434,1.084,1.2),
                 (-.716,.634,.689,.61),(-.95,.757,.61,.02)],accent,.146)
    stroke(head,[(0,.001,.85),(-.204,.13,1.162),(-.52,.386,1.146),
                 (-.789,.59,.764,.04)],trim,.053)
# Flowing cloth and fox tail
cape=joint(body,(0,.31,.79),'Silk')
for i in range(2 if fox else 5):
    a=(i-2)*.225
    stroke(cape,[(a*.35,0,0),(a*.85-.19,.347,-.263),
                (a*1.22-.356,.755,-.69),(a*1.5-.58,1.06,-.92+.092*cos(i*3.1),.12)],
                accent if i == 1 else silk,.107 if fox else .183)
if fox:
    stroke(cape,[(0,.14,-.57,.28),(-.387,.547,-.734),(-.753,.81,-.338,.865)],fur,.27)
    stroke(cape,[(-.753,.81,-.338),(-.769,.874,-.164,.73),(-.691,.96,.062,.012)],white,.234)
oval(body,(0,0,.862),(.513,.47,.163),accent)

arms=[]
for s in (-1,1):
    arm=joint(body,(s*.432,0,.658),'Shoulder')
    arms.append(arm)
    rod(arm,(0,0,0),(s*.19,-.147,-.345),.214,armor,.16)
    for z in (-.073,0,.051):
        oval(arm,(s*.098,-.052,z),(.257,.26,.144),gold if z==0 else armor)
    oval(arm,(s*.134,-.297,.03),(.086,.04,.098),gold)
    oval(arm,(s*.134,-.332,.03),(.045,.024,.059),trim)
    rod(arm,(s*.19,-.147,-.345),(s*.17,-.432,-.438),.163,brass,.133)
    rod(arm,(s*.19,-.195,-.364),(s*.17,-.395,-.42),.168,armor,.157)
    rod(arm,(s*.17,-.39,-.42),(s*.17,-.444,-.439),.178,gold)
    oval(arm,(s*.165,-.492,-.466),(.154,.164,.151),ink if panda else fur)
    for j in range(3):
        oval(arm,(s*.17+(j-1)*.071,-.604,-.481),(.062,.07,.071),ink if panda else white)
weapon=joint(arms[1],(.172,-.481,-.46),'Standard')
if fox:
    rod(weapon,(0,0,-.89),(0,0,1.339),.049,'572820')
    for z in (-.87,-.78,.17,1.15,1.264):
        rod(weapon,(0,0,z),(0,0,z+.051),.068,gold)
    oval(weapon,(0,0,1.266),(.098,.087,.088),gold)
    for i in range(5):
        stroke(weapon,[(0,0,1.215),(-.05-.026*i,.01*i,1.06),(-.182-.034*i,.021*i,.965,.55),
               (-.19-.042*i,.016*i,.821+.03*i,.01)],accent,.051)
    mesh(weapon,[(0,0,1.316),(-.154,0,1.583),(.154,0,1.583),(0,0,1.984),(0,-.082,1.58),(0,.082,1.58)],
        [(0,4,1),(1,4,3),(3,4,2),(2,4,0),(1,5,0),(3,5,1),(2,5,3),(0,5,2)],chrome,.012)
    rod(weapon,(0,-.041,1.35),(0,-.073,1.71),.026,gold,0,5)
if panda:
    for y,r,c in [(0,.598,brass),(-.039,.581,gold),(-.075,.51,accent),(-.098,.466,armor),(-.122,.266,brass),(-.15,.238,gold)]:
        rod(weapon,(0,y,0),(0,y-.05,0),r,c,facets=48)
    oval(weapon,(0,-.195,0),(.19,.103,.19),gold)
    for i in range(12):
        a=i*pi/6
        oval(weapon,(.544*sin(a),-.097,.544*cos(a)),(.026,.026,.026),brass)
        pt=joint(weapon,(0,-.152,0),'Inlay')
        pt.rotation_euler.y=a
        plate(pt,[(0,0,.274),(.045,0,.354),(0,0,.447),(-.045,0,.354)],gold,.03)
else:
    if tiger:
        for i in range(10):
            a=(i-4.5)*.173
            rib=joint(weapon,(0,-.07,0),'Fan')
            rib.rotation_euler.y=a
            plate(rib,[(-.022,0,.17),(-.093,0,.832),(.093,0,.832),(.022,0,.17)],lacquer)
            plate(rib,[(-.068,-.022,.769),(-.087,-.022,.82),(.087,-.022,.82),(.068,-.022,.769)],gold)
            rod(rib,(0,-.03,-.085),(0,-.03,.76),.021,gold,.011)
            oval(rib,(0,-.041,.565),(.041,.013,.084),gold)
        oval(weapon,(0,-.129,0),(.076,.055,.076),gold)
        stroke(weapon,[(0,0,-.06),(.083,0,-.264),(.132,0,-.368,.036)],accent,.04)

# Atlas cells 0..3 idle, 4..16 wind-up / strike / recovery, 17..20 recoil,
# 21..24 fall, 25..29 cast or brace. Poses move articulated parts in 3D.
def pose(i):
    idle=[0,.5,1,.5][i] if i<4 else 0
    pull,dash,swing,bounce,cast,fall=0,0,0,0,0,0
    if 4<=i<=16:
        k=i-4
        pull=[.25,.66,.96,1,.52,0,0,0,0,0,0,0,0][k]
        dash=[0,0,0,0,.16,.71,1,1,.9,.6,.32,.105,0][k]
        swing=[0,0,0,0,.28,.84,1,1,.96,.75,.44,.17,0][k]
    if 17<=i<=20:bounce=[.48,1,.73,.29][i-17]
    if 21<=i<=24:fall=[.18,.46,.78,1][i-21]
    if i>=25:cast=[.18,.45,.8,.965,1][i-25]
    root.rotation_euler.z=rad(17+27*dash-14*pull+9*cast)
    root.location=(-.052*dash,0,0)
    body.location=(-.121*bounce-.151*pull+.143*dash,0,.69+.041*idle-.14*pull-.092*dash-.07*bounce-.274*fall)
    body.rotation_euler=(rad(-6*pull-7*dash+12*bounce),rad(11*dash-9*pull-16*bounce-58*fall),0)
    head.rotation_euler=(rad(-7*pull-4*dash+9*bounce-4*cast),rad(-3*idle-6*dash+4*cast),rad(3+11*pull-4*dash))
    cape.rotation_euler=(rad(16*dash+7*idle-6*pull+8*cast),rad(10*dash),rad(8*idle))
    feet[1].location=(.302+.226*dash,-.11-.164*dash,.121*pull)
    feet[0].location=(-.302-.08*dash,.11+.04*dash,0)
    arms[0].rotation_euler=(rad(-29+50*dash-27*pull),rad(8+19*cast),0)
    arms[1].rotation_euler=(rad(-25-37*dash+13*pull-31*cast),rad(-10-14*swing),rad(18*swing))
    if fox:
        weapon.rotation_euler=(rad(20+128*swing-20*cast),rad(14+25*swing-20*pull+12*bounce),0)
        weapon.location=(.172,-.481,-.46)
    if panda:
        weapon.rotation_euler=(rad(20+40*dash+26*cast),rad(8),rad(2+20*swing))
        weapon.location=(-.34+.105*dash,-.758,-.492)
    if tiger:
        weapon.rotation_euler=(rad(22+78*swing+18*cast),rad(18+42*swing-38*pull-22*cast),rad(-12))
        weapon.location=(.112,-.519,-.438)

for frame in map(int,frames or range(30)):
    pose(frame)
    scene.render.filepath=os.path.join(out,'%s-%02d.png'%(role,frame))
    bpy.ops.render.render(write_still=True)
