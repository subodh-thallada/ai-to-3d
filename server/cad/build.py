"""
Protoforge CAD build: compiles a Protoforge CadModel (shared/src/types.ts) into OpenCascade B-rep solids with
CadQuery and writes manufacturing files plus geometry checks. Runs inside a Boat sandbox (see server/src/fabricate.ts).

    python build.py model.json out/

Semantics match the web viewer (web/src/cad/geometry.ts, csg.ts): millimetres, Y up, every primitive centred on its
local origin, cylinder/cone/capsule/torus axis = local Y, extrude profiles are plan-view [x, z] points extruded along
+Y and centred, lathe profiles are [radius, y] revolved about Y, cuts are in the parent's local frame, rotations are
XYZ Euler in degrees (three.js order: R = Rx * Ry * Rz). Purchased components arrive as {type: "envelope"} boxes
(bottom-centre origin) that the server sized from the component catalog.

Outputs in out/: model.step (named, coloured assembly), parts-stl.zip (one STL per part), model.glb (mm, Y up),
report.json (per-part volume, bbox, mass, validity, pairwise interference). A part that fails is recorded, never fatal.
"""
import json
import math
import os
import sys
import time
import zipfile

import cadquery as cq
import numpy as np
import trimesh

T0 = time.time()

# g/cm3
DENSITY = {
    "aluminum": 2.70, "anodized_black": 2.70, "steel": 7.85, "stainless": 8.00, "titanium": 4.43, "brass": 8.50,
    "copper": 8.96, "gold": 19.3, "carbon_fiber": 1.60, "abs_plastic": 1.04, "pla": 1.24, "petg": 1.27,
    "nylon": 1.14, "rubber": 1.20, "silicone": 1.10, "glass": 2.50, "lens": 1.19, "screen": 2.50,
    "pcb_green": 1.85, "pcb_black": 1.85, "pcb_blue": 1.85, "ceramic": 3.90, "wood": 0.60, "fabric": 0.30,
    "foam": 0.05,
}
COLOR = {
    "aluminum": "#c8ccd2", "anodized_black": "#2a2b2e", "steel": "#9ea3a8", "stainless": "#b9bdc1",
    "titanium": "#a7a39a", "brass": "#c9a646", "copper": "#c06a3c", "gold": "#d4af37", "carbon_fiber": "#1b1b1d",
    "abs_plastic": "#e6e6e6", "pla": "#f0f0f0", "petg": "#dfe7ea", "nylon": "#ece8df", "rubber": "#1e1e1e",
    "silicone": "#d9d9d9", "glass": "#cfe8f0", "lens": "#d8eef7", "screen": "#0d1117", "pcb_green": "#1f6f3a",
    "pcb_black": "#151515", "pcb_blue": "#1c3f8a", "ceramic": "#f2f0ea", "wood": "#a0703c", "fabric": "#6b6f78",
    "foam": "#d8d2c4",
}
METAL = {"aluminum", "anodized_black", "steel", "stainless", "titanium", "brass", "copper", "gold"}
DEFAULT_DENSITY = 1.20  # unknown material: generic plastic

INTERFERENCE_TOL = 1.0  # mm3: overlaps below this are contact / tessellation noise
INTERFERENCE_BUDGET_S = float(os.environ.get("PF_INTERFERENCE_S", "45"))
INTERFERENCE_MAX_PAIRS = int(os.environ.get("PF_INTERFERENCE_PAIRS", "400"))


def log(msg):
    print("[%6.1fs] %s" % (time.time() - T0, msg), flush=True)


def num(v, d):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else float(d)


def pos(v, d, mn=0.01):
    return max(mn, abs(num(v, d)))


def vec3(v):
    if not isinstance(v, list):
        return (0.0, 0.0, 0.0)
    v = list(v) + [0, 0, 0]
    return (num(v[0], 0), num(v[1], 0), num(v[2], 0))


def pts2(lst):
    out = []
    for p in lst or []:
        if isinstance(p, list) and len(p) >= 2:
            q = (num(p[0], 0), num(p[1], 0))
            if not out or (out[-1][0] - q[0]) ** 2 + (out[-1][1] - q[1]) ** 2 > 1e-10:
                out.append(q)
    if len(out) > 2 and (out[0][0] - out[-1][0]) ** 2 + (out[0][1] - out[-1][1]) ** 2 < 1e-10:
        out.pop()
    return out


def solid_of(wp_or_shape):
    s = wp_or_shape.val() if isinstance(wp_or_shape, cq.Workplane) else wp_or_shape
    return s


def place(shape, rotation, position):
    """Apply three.js XYZ Euler (degrees) then translation: v' = T * Rx * Ry * Rz * v."""
    rx, ry, rz = vec3(rotation)
    o = cq.Vector(0, 0, 0)
    if rz:
        shape = shape.rotate(o, cq.Vector(0, 0, 1), rz)
    if ry:
        shape = shape.rotate(o, cq.Vector(0, 1, 0), ry)
    if rx:
        shape = shape.rotate(o, cq.Vector(1, 0, 0), rx)
    x, y, z = vec3(position)
    if x or y or z:
        shape = shape.translate(cq.Vector(x, y, z))
    return shape


def y_axis_solid(make, h):
    """Helper: solids along +Y starting at y = -h/2."""
    return make(cq.Vector(0, -h / 2, 0), cq.Vector(0, 1, 0))


def build_extrude(g):
    prof = pts2(g.get("profile"))
    if len(prof) < 3:
        raise ValueError("extrude profile needs at least 3 points")
    depth = pos(g.get("depth"), 1)
    bevel = min(max(0.0, num(g.get("bevel"), 0)), depth * 0.45)
    # Workplane "XZ": local x -> world X, local y -> world Z, extrusion along -Y
    wp = cq.Workplane("XZ").polyline(prof).close().extrude(depth)
    for h in g.get("holes") or []:
        hp = pts2(h)
        if len(hp) >= 3:
            try:
                tool = cq.Workplane("XZ").workplane(offset=-1).polyline(hp).close().extrude(depth + 2)
                wp = wp.cut(tool)
            except Exception as e:  # noqa: BLE001
                log("  hole skipped: %s" % e)
    s = solid_of(wp).translate(cq.Vector(0, depth / 2, 0))
    if bevel > 0.05:
        try:
            s = cq.Workplane().add(s).edges(">Y or <Y").fillet(bevel * 0.999).val()
        except Exception:  # noqa: BLE001
            try:
                s = cq.Workplane().add(s).edges(">Y or <Y").chamfer(bevel * 0.999).val()
            except Exception:  # noqa: BLE001
                pass
    return s


def build_lathe(g):
    prof = [(max(0.0, x), y) for x, y in pts2(g.get("profile"))]
    if len(prof) < 2:
        raise ValueError("lathe profile needs at least 2 points")
    # close the outline through the axis so the revolve is a solid
    if prof[-1][0] > 1e-6:
        prof.append((0.0, prof[-1][1]))
    if prof[0][0] > 1e-6:
        prof.insert(0, (0.0, prof[0][1]))
    clean = []
    for p in prof:
        if not clean or (clean[-1][0] - p[0]) ** 2 + (clean[-1][1] - p[1]) ** 2 > 1e-10:
            clean.append(p)
    if len(clean) < 3:
        raise ValueError("degenerate lathe profile")
    wp = cq.Workplane("XY").polyline(clean).close().revolve(360, (0, 0, 0), (0, 1, 0))
    return solid_of(wp)


def catmull_rom_tangents(pts):
    """Tangent directions of three.js's centripetal CatmullRomCurve3 (open) at each point. Interpolating the points
    with these tangents follows the viewer's curve without the overshoot of a natural spline, and keeps the B-spline
    (and so the STEP file) small."""
    n = len(pts)

    def coeffs(x0, x1, x2, x3, dt0, dt1, dt2):
        t1 = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1
        t2 = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1
        return (x1, t1, -3 * x1 + 3 * x2 - 2 * t1 - t2, 2 * x1 - 2 * x2 + t1 + t2)

    tangents = []
    for i in range(n - 1):
        p1, p2 = pts[i], pts[i + 1]
        p0 = pts[i - 1] if i > 0 else p1 * 2 - p2
        p3 = pts[i + 2] if i + 2 < n else p2 * 2 - p1
        dt1 = ((p2 - p1).Length ** 2) ** 0.25
        dt0 = ((p1 - p0).Length ** 2) ** 0.25
        dt2 = ((p3 - p2).Length ** 2) ** 0.25
        if dt1 < 1e-4:
            dt1 = 1.0
        if dt0 < 1e-4:
            dt0 = dt1
        if dt2 < 1e-4:
            dt2 = dt1
        cs = [coeffs(getattr(p0, a), getattr(p1, a), getattr(p2, a), getattr(p3, a), dt0, dt1, dt2) for a in ("x", "y", "z")]
        tangents.append(cq.Vector(*[c[1] for c in cs]))  # d/dt at t = 0
        if i == n - 2:
            tangents.append(cq.Vector(*[c[1] + 2 * c[2] + 3 * c[3] for c in cs]))  # d/dt at t = 1
    return [t.normalized() if t.Length > 1e-9 else (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i, t in enumerate(tangents)]


def build_tube(g):
    r = pos(g.get("radius"), 1)
    pts = []
    for p in g.get("path") or []:
        if isinstance(p, list) and len(p) >= 3:
            v = cq.Vector(*vec3(p))
            if not pts or (pts[-1] - v).Length > 1e-4:
                pts.append(v)
    if len(pts) < 2:
        return cq.Solid.makeSphere(r, pts[0] if pts else cq.Vector(0, 0, 0), cq.Vector(0, 0, 1), -90, 90, 360)
    try:
        path = cq.Wire.assembleEdges([cq.Edge.makeSpline(pts, tangents=catmull_rom_tangents(pts), scale=True)])
        t0 = path.tangentAt(0)
        prof = cq.Wire.makeCircle(r, pts[0], t0)
        s = cq.Solid.sweep(prof, [], path, True, False)
        if s.isValid() and s.Volume() > 0:
            return s
    except Exception as e:  # noqa: BLE001
        log("  tube sweep failed (%s); using segments" % e)
    # fallback: cylinders between the points, spheres at the joints
    segs = []
    for a, b in zip(pts, pts[1:]):
        d = b - a
        if d.Length > 1e-6:
            segs.append(cq.Solid.makeCylinder(r, d.Length, a, d.normalized()))
    for p in pts[1:-1]:
        segs.append(cq.Solid.makeSphere(r, p, cq.Vector(0, 0, 1), -90, 90, 360))
    return cq.Compound.makeCompound(segs)


def build_primitive(g):
    t = g.get("type")
    if t == "box":
        s = g.get("size") if isinstance(g.get("size"), list) else [10, 10, 10]
        s = list(s) + [10, 10, 10]
        x, y, z = pos(s[0], 10), pos(s[1], 10), pos(s[2], 10)
        r = min(max(0.0, num(g.get("radius"), 0)), min(x, y, z) / 2 - 1e-3)
        box = cq.Workplane().box(x, y, z)
        if r > 0.01:
            try:
                return box.edges().fillet(r).val()
            except Exception:  # noqa: BLE001
                pass
        return box.val()
    if t == "envelope":  # purchased component: bounding box (or cylinder), centred at (0, centerY, 0)
        s = list(g.get("size") or [10, 10, 10]) + [10, 10, 10]
        x, y, z = pos(s[0], 10), pos(s[1], 10), pos(s[2], 10)
        cy = num(g.get("centerY"), y / 2)
        if g.get("round") == "y":
            r = min(x, z) / 2
            return cq.Solid.makeCylinder(r, y, cq.Vector(0, cy - y / 2, 0), cq.Vector(0, 1, 0))
        if g.get("round") == "x":
            r = min(y, z) / 2
            return cq.Solid.makeCylinder(r, x, cq.Vector(-x / 2, cy, 0), cq.Vector(1, 0, 0))
        return cq.Solid.makeBox(x, y, z, cq.Vector(-x / 2, cy - y / 2, -z / 2))
    if t == "cylinder":
        rb = pos(g.get("radius"), 5)
        rt = rb if g.get("radiusTop") is None else max(0.0, num(g.get("radiusTop"), rb))
        h = pos(g.get("height"), 10)
        if abs(rt - rb) < 1e-6:
            return y_axis_solid(lambda p, d: cq.Solid.makeCylinder(rb, h, p, d), h)
        return y_axis_solid(lambda p, d: cq.Solid.makeCone(rb, rt, h, p, d), h)
    if t == "cone":
        rb = pos(g.get("radius"), 5)
        h = pos(g.get("height"), 10)
        return y_axis_solid(lambda p, d: cq.Solid.makeCone(rb, 0, h, p, d), h)
    if t == "sphere":
        return cq.Solid.makeSphere(pos(g.get("radius"), 5), cq.Vector(0, 0, 0), cq.Vector(0, 0, 1), -90, 90, 360)
    if t == "torus":
        R = pos(g.get("radius"), 10)
        tr = min(pos(g.get("tube"), 2), R * 0.999)
        return cq.Solid.makeTorus(R, tr, cq.Vector(0, 0, 0), cq.Vector(0, 1, 0))
    if t == "capsule":
        r = pos(g.get("radius"), 5)
        L = max(0.0, num(g.get("length"), 10))
        if L < 1e-3:
            return cq.Solid.makeSphere(r, cq.Vector(0, 0, 0), cq.Vector(0, 0, 1), -90, 90, 360)
        body = cq.Solid.makeCylinder(r, L, cq.Vector(0, -L / 2, 0), cq.Vector(0, 1, 0))
        top = cq.Solid.makeSphere(r, cq.Vector(0, L / 2, 0), cq.Vector(0, 0, 1), -90, 90, 360)
        bot = cq.Solid.makeSphere(r, cq.Vector(0, -L / 2, 0), cq.Vector(0, 0, 1), -90, 90, 360)
        return body.fuse(top, bot).clean()
    if t == "extrude":
        return build_extrude(g)
    if t == "lathe":
        return build_lathe(g)
    if t == "tube":
        return build_tube(g)
    raise ValueError("unknown geometry type %r" % t)


def hex_rgb(h, fallback="#b0b4ba"):
    h = (h if isinstance(h, str) else fallback).lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    try:
        return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    except ValueError:
        return hex_rgb(fallback)


def material_of(part):
    m = part.get("material") or {}
    preset = m.get("preset") if isinstance(m.get("preset"), str) else None
    rgb = hex_rgb(m.get("color") or COLOR.get(preset or "", "#b0b4ba"))
    op = m.get("opacity")
    alpha = max(0.05, min(1.0, float(op))) if isinstance(op, (int, float)) else 1.0
    metal = m.get("metalness")
    rough = m.get("roughness")
    return {
        "preset": preset,
        "rgb": rgb,
        "alpha": alpha,
        "metalness": float(metal) if isinstance(metal, (int, float)) else (0.9 if preset in METAL else 0.0),
        "roughness": float(rough) if isinstance(rough, (int, float)) else (0.35 if preset in METAL else 0.6),
    }


def build_part(part):
    g = part.get("geometry") or {}
    shape = build_primitive(g)
    cut_errors = 0
    for c in part.get("cuts") or []:
        cg = (c or {}).get("geometry") or {}
        if cg.get("type") in ("component", "tube", "envelope", None):
            continue
        try:
            tool = place(build_primitive(cg), c.get("rotation"), c.get("position"))
            shape = shape.cut(tool)
        except Exception as e:  # noqa: BLE001
            cut_errors += 1
            log("  %s: cut skipped (%s)" % (part.get("id"), e))
    shape = place(shape, part.get("rotation"), part.get("position"))
    return shape, cut_errors


def bbox_of(shape):
    b = shape.BoundingBox()
    return [b.xmin, b.ymin, b.zmin], [b.xmax, b.ymax, b.zmax]


def overlap(a, b, tol=0.05):
    (amin, amax), (bmin, bmax) = a, b
    d = [min(amax[i], bmax[i]) - max(amin[i], bmin[i]) for i in range(3)]
    if min(d) <= tol:
        return 0.0
    return d[0] * d[1] * d[2]


def mesh_of(shape, diag):
    # ~0.4% of the part size, angular 0.5 rad: printable STLs that keep the whole assembly a few MB
    tol = max(0.05, min(1.0, diag * 0.004))
    verts, tris = shape.tessellate(tol, 0.5)
    if not tris:
        return None
    v = np.array([[p.x, p.y, p.z] for p in verts], dtype=np.float64)
    f = np.array(tris, dtype=np.int64)
    return trimesh.Trimesh(vertices=v, faces=f, process=False)


def safe_name(s):
    out = "".join(ch if ch.isalnum() or ch in "-_." else "_" for ch in str(s))
    return out[:80] or "part"


def main():
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    with open(src, "r", encoding="utf-8") as fh:
        model = json.load(fh)
    parts = [p for p in model.get("parts") or [] if isinstance(p, dict) and p.get("id")]
    joints = model.get("joints") or []
    joined = {}
    for j in joints:
        if isinstance(j, dict) and j.get("partA") and j.get("partB"):
            joined[frozenset((j["partA"], j["partB"]))] = j.get("type") or "fastened"
    log("building %d parts with CadQuery %s" % (len(parts), cq.__version__))

    built = []  # (part, shape, material, info)
    infos = []
    t_build = time.time()
    for part in parts:
        info = {"id": part["id"], "name": part.get("name") or part["id"], "subsystem": part.get("subsystem"),
                "type": (part.get("geometry") or {}).get("type"), "ok": False}
        try:
            shape, cut_errors = build_part(part)
            vol = abs(shape.Volume())
            bmin, bmax = bbox_of(shape)
            mat = material_of(part)
            info.update({
                "ok": True,
                "valid": bool(shape.isValid()),
                "volume": round(vol, 3),
                "bbox": {"min": [round(x, 3) for x in bmin], "max": [round(x, 3) for x in bmax]},
                "material": mat["preset"],
                "envelope": info["type"] == "envelope",
                "cutErrors": cut_errors,
            })
            spec_mass = part.get("massG")
            if isinstance(spec_mass, (int, float)) and spec_mass > 0:
                info["massG"], info["massSource"] = round(float(spec_mass), 2), "spec"
            elif info["envelope"]:
                info["massG"], info["massSource"] = None, None  # a bounding box says nothing about mass
            else:
                info["massG"] = round(vol / 1000.0 * DENSITY.get(mat["preset"] or "", DEFAULT_DENSITY), 2)
                info["massSource"] = "density"
            built.append((part, shape, mat, info))
        except Exception as e:  # noqa: BLE001
            info["error"] = ("%s: %s" % (type(e).__name__, e))[:300]
            log("  %s failed: %s" % (part["id"], info["error"]))
        infos.append(info)
    t_build = time.time() - t_build
    log("built %d/%d solids in %.1fs" % (len(built), len(parts), t_build))

    # ---- interference (bbox prefilter, largest overlaps first, time/pair capped) ----
    t_int = time.time()
    cands = []
    solids = [(p, s, i) for (p, s, _m, i) in built if i["type"] != "tube"]
    for a in range(len(solids)):
        for b in range(a + 1, len(solids)):
            ia, ib = solids[a][2], solids[b][2]
            ov = overlap((ia["bbox"]["min"], ia["bbox"]["max"]), (ib["bbox"]["min"], ib["bbox"]["max"]))
            if ov > INTERFERENCE_TOL:
                cands.append((ov, a, b))
    cands.sort(reverse=True)
    interferences = []
    checked = 0
    for ov, a, b in cands:
        if checked >= INTERFERENCE_MAX_PAIRS or time.time() - t_int > INTERFERENCE_BUDGET_S:
            break
        checked += 1
        pa, sa, ia = solids[a]
        pb, sb, ib = solids[b]
        try:
            v = abs(sa.intersect(sb).Volume())
        except Exception:  # noqa: BLE001
            continue
        if v > INTERFERENCE_TOL:
            item = {"a": ia["id"], "b": ib["id"], "volume": round(v, 2)}
            jt = joined.get(frozenset((ia["id"], ib["id"])))
            if jt:
                item["joint"] = jt
            interferences.append(item)
    interferences.sort(key=lambda x: -x["volume"])
    t_int = time.time() - t_int
    log("interference: %d/%d candidate pairs checked, %d overlaps (%.1fs)" % (checked, len(cands), len(interferences), t_int))

    # ---- exports ----
    t_exp = time.time()
    files = []
    assy = cq.Assembly(name="protoforge")
    for part, shape, mat, info in built:
        r, g, b = mat["rgb"]
        try:
            assy.add(shape, name=safe_name("%s__%s" % (part["id"], info["name"])), color=cq.Color(r, g, b, mat["alpha"]))
        except Exception as e:  # noqa: BLE001
            log("  assembly add %s failed: %s" % (part["id"], e))
    step_path = os.path.join(out, "model.step")
    try:
        if hasattr(assy, "export"):
            assy.export(step_path)
        else:
            assy.save(step_path)
    except Exception as e:  # noqa: BLE001
        log("assembly STEP export failed (%s); exporting a plain compound" % e)
        cq.exporters.export(cq.Compound.makeCompound([s for _p, s, _m, _i in built]), step_path)
    files.append("model.step")
    log("STEP written (%.1f MB)" % (os.path.getsize(step_path) / 1e6))

    scene = trimesh.Scene()
    zpath = os.path.join(out, "parts-stl.zip")
    used = set()
    with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for part, shape, mat, info in built:
            bmin, bmax = info["bbox"]["min"], info["bbox"]["max"]
            diag = math.dist(bmin, bmax)
            try:
                m = mesh_of(shape, diag)
            except Exception as e:  # noqa: BLE001
                log("  tessellation of %s failed: %s" % (part["id"], e))
                m = None
            if m is None:
                continue
            fname = safe_name("%s-%s" % (part["id"], info["name"]))
            while fname in used:
                fname += "_"
            used.add(fname)
            zf.writestr("parts/%s.stl" % fname, m.export(file_type="stl"))
            r, g, b = mat["rgb"]
            m.visual = trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(
                name=safe_name(mat["preset"] or "default"),
                baseColorFactor=[int(r * 255), int(g * 255), int(b * 255), int(mat["alpha"] * 255)],
                metallicFactor=mat["metalness"],
                roughnessFactor=mat["roughness"],
                alphaMode="BLEND" if mat["alpha"] < 0.999 else "OPAQUE",
            ))
            scene.add_geometry(m, node_name=str(part["id"]), geom_name=str(part["id"]))
    files.append("parts-stl.zip")
    glb_path = os.path.join(out, "model.glb")
    with open(glb_path, "wb") as fh:
        fh.write(scene.export(file_type="glb"))
    files.append("model.glb")
    t_exp = time.time() - t_exp
    log("exports done in %.1fs" % t_exp)

    ok = [i for i in infos if i.get("ok")]
    if ok:
        gmin = [min(i["bbox"]["min"][k] for i in ok) for k in range(3)]
        gmax = [max(i["bbox"]["max"][k] for i in ok) for k in range(3)]
    else:
        gmin = gmax = [0, 0, 0]
    report = {
        "units": "mm",
        "cadquery": cq.__version__,
        "parts": len(parts),
        "built": len(built),
        "failed": len(parts) - len(built),
        "invalid": sum(1 for i in ok if not i.get("valid")),
        "envelopes": sum(1 for i in ok if i.get("envelope")),
        "totalVolume": round(sum(i["volume"] for i in ok), 1),
        "totalMassG": round(sum(i["massG"] for i in ok if i.get("massG")), 1),
        "massUnknown": sum(1 for i in ok if i.get("massG") is None),
        "bbox": {"min": [round(x, 2) for x in gmin], "max": [round(x, 2) for x in gmax]},
        "interferences": interferences,
        "interferenceCount": len(interferences),
        "unexpectedCount": sum(1 for i in interferences if "joint" not in i),
        "pairsChecked": checked,
        "pairsSkipped": len(cands) - checked,
        "timings": {"buildS": round(t_build, 2), "interferenceS": round(t_int, 2), "exportS": round(t_exp, 2),
                    "totalS": round(time.time() - T0, 2)},
        "files": files,
        "partsDetail": infos,
    }
    with open(os.path.join(out, "report.json"), "w", encoding="utf-8") as fh:
        json.dump(report, fh)
    log("done: %d/%d parts, %d invalid, %d interferences" % (len(built), len(parts), report["invalid"], len(interferences)))


if __name__ == "__main__":
    main()
