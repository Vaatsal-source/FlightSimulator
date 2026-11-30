#!/usr/bin/env python3
"""Procedural single-seat fighter cockpit builder (GLB / glTF 2.0).

README / quick tweaks
---------------------
Run:       python make_cockpit.py
Requires:  Python 3.10+, numpy, trimesh, Pillow
Outputs:   fighter_cockpit.glb and cockpit_atlas.png beside this script.

All dimensions are metres. The origin is the pilot's eye point; +Y is up,
+X is the pilot's right and the pilot faces -Z. To resize the cockpit, begin
with PANEL_W / PANEL_H / PANEL_Z and TUB_* below. Display dimensions and
pivots are defined in the DISPLAY_LAYOUT and CONTROL_PIVOTS sections.

Assumptions: this is an original, F-16-inspired visualisation rather than a
copy of a real aircraft's proprietary panel. Screens and gauge faces are left
blank for live simulator rendering. THROTTLE_R is intentionally an empty node
for this single-engine layout. A single base-colour atlas is shared by the
opaque geometry; display glass and HUD combiner use two untextured materials.
"""

from __future__ import annotations

import json
import math
import os
import random
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFont
from trimesh.visual.texture import TextureVisuals
from trimesh.visual.material import PBRMaterial

# ---------------------------------------------------------------------------
# Global dimensions / layout (metres; edit these first when rescaling)
# ---------------------------------------------------------------------------
OUT_DIR = Path(__file__).resolve().parent
GLB_PATH = OUT_DIR / "fighter_cockpit.glb"
ATLAS_PATH = OUT_DIR / "cockpit_atlas.png"
ATLAS_SIZE = 2048

PANEL_W = 0.72
PANEL_H = 0.52
PANEL_TOP = -0.175
PANEL_BOTTOM = PANEL_TOP - PANEL_H
PANEL_CY = (PANEL_TOP + PANEL_BOTTOM) * 0.5
PANEL_Z = -0.685
PANEL_FACE_Z = PANEL_Z + 0.031

DISPLAY_LAYOUT = {
    "SCREEN_MFD_LEFT":  (-0.194, -0.430, -0.621, 0.100, 0.100),
    "SCREEN_MFD_RIGHT": ( 0.194, -0.430, -0.621, 0.100, 0.100),
    "SCREEN_DED":       ( 0.000, -0.113, -0.629, 0.200, 0.100),
    "GAUGE_AIRSPEED":   (-0.042, -0.548, -0.624, 0.075, 0.075),
    "GAUGE_ATTITUDE":   ( 0.042, -0.548, -0.624, 0.075, 0.075),
    "GAUGE_ALTIMETER":  (-0.042, -0.632, -0.624, 0.075, 0.075),
    "GAUGE_VSI":        ( 0.042, -0.632, -0.624, 0.075, 0.075),
}

HUD_CENTRE = (0.0, -0.040, -0.850)
HUD_SIZE = (0.160, 0.140)
STICK_PIVOT = (0.0, -0.940, -0.320)
THROTTLE_L_PIVOT = (-0.365, -0.690, -0.825)
THROTTLE_R_PIVOT = (0.365, -0.690, -0.825)
SEAT_ORIGIN = (0.0, -0.800, 0.170)

# Atlas regions. The large upper-left region has the same 3:2 aspect ratio as
# the main panel face. Remaining regions are 512x512 material patches.
PANEL_REGION = (0, 0, 1536, 1024)
TILES = {
    "tub":      (1536, 0, 2048, 512),
    "console":  (1536, 512, 2048, 1024),
    "metal":    (0, 1024, 512, 1536),
    "seat":     (512, 1024, 1024, 1536),
    "floor":    (1024, 1024, 1536, 1536),
    "hazard":   (1536, 1024, 2048, 1536),
    "rubber":   (0, 1536, 512, 2048),
    "dark":     (512, 1536, 1024, 2048),
    "leather":  (1024, 1536, 1536, 2048),
    "markings": (1536, 1536, 2048, 2048),
}

# ---------------------------------------------------------------------------
# Texture atlas generation (one base-colour image; no photographic noise)
# ---------------------------------------------------------------------------

def _font(size: int, bold: bool = False):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
        "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
        "/Library/Fonts/Arial Bold.ttf" if bold else "/Library/Fonts/Arial.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size=size)
        except Exception:
            pass
    return ImageFont.load_default()


def _subtle_grime(draw: ImageDraw.ImageDraw, rect, seed=0, count=140):
    rng = random.Random(seed)
    x0, y0, x1, y1 = rect
    w, h = x1 - x0, y1 - y0
    # sparse small scuffs and darker edge rubs, intentionally restrained
    for _ in range(count):
        x = rng.randint(x0 + 3, x1 - 4)
        y = rng.randint(y0 + 3, y1 - 4)
        length = rng.randint(3, max(4, int(w * 0.035)))
        shade = rng.choice([(48, 51, 48), (65, 67, 61), (30, 33, 31), (76, 75, 64)])
        draw.line((x, y, min(x1 - 2, x + length), y + rng.choice([-1, 0, 1])), fill=shade, width=1)
    # faint dark perimeter / contact wear
    for i in range(5):
        inset = i * 2
        col = (max(0, 28 - i * 2), max(0, 30 - i * 2), max(0, 28 - i * 2))
        draw.rectangle((x0 + inset, y0 + inset, x1 - inset, y1 - inset), outline=col, width=1)


def create_atlas() -> Image.Image:
    img = Image.new("RGB", (ATLAS_SIZE, ATLAS_SIZE), (23, 27, 26))
    d = ImageDraw.Draw(img)
    font_sm = _font(20)
    font_md = _font(26, True)
    font_lg = _font(32, True)

    # Main instrument panel, proportion-matched to the panel geometry.
    x0, y0, x1, y1 = PANEL_REGION
    d.rectangle(PANEL_REGION, fill=(15, 19, 19))
    # soft, non-directional darkening at the panel perimeter
    for i in range(18):
        c = 17 + i
        d.rectangle((x0 + i * 2, y0 + i * 2, x1 - i * 2, y1 - i * 2), outline=(c, c + 2, c + 1), width=1)
    # panel seams and restrained painted edge wear
    for xx in (36, 286, 506, 1030, 1250, 1498):
        d.line((xx, 18, xx, 1006), fill=(31, 36, 35), width=3)
    for yy in (28, 995):
        d.line((24, yy, 1510, yy), fill=(48, 49, 44), width=3)
    _subtle_grime(d, PANEL_REGION, seed=13, count=360)

    def panel_xy(x, y):
        px = x0 + int((x + PANEL_W / 2) / PANEL_W * (x1 - x0))
        py = y0 + int((PANEL_TOP - y) / PANEL_H * (y1 - y0))
        return px, py

    def panel_rect(cx, cy, w, h):
        a = panel_xy(cx - w / 2, cy + h / 2)
        b = panel_xy(cx + w / 2, cy - h / 2)
        return (a[0], a[1], b[0], b[1])

    # Twin MFD bezels: black blank windows; surrounding button rows are painted.
    for side, cx in (("L", -0.194), ("R", 0.194)):
        bx = panel_rect(cx, -0.430, 0.174, 0.174)
        d.rounded_rectangle(bx, radius=13, fill=(8, 11, 11), outline=(67, 72, 69), width=7)
        inner = panel_rect(cx, -0.430, 0.104, 0.104)
        d.rectangle(inner, fill=(5, 8, 8), outline=(32, 38, 35), width=4)
        # Painted bezel keys along left and right margins, plus a lower row.
        for sx in (-1, 1):
            for k in range(5):
                ky = -0.430 + 0.061 - k * 0.0305
                kx = cx + sx * 0.073
                r = panel_rect(kx, ky, 0.014, 0.020)
                d.rounded_rectangle(r, radius=3, fill=(54, 59, 56), outline=(103, 106, 98), width=2)
        for k in range(5):
            kx = cx - 0.056 + k * 0.028
            r = panel_rect(kx, -0.514, 0.018, 0.010)
            d.rectangle(r, fill=(75, 78, 71), outline=(111, 110, 97), width=1)
        d.text(panel_xy(cx, -0.333), "MFD " + side, fill=(145, 151, 132), font=font_sm, anchor="mm")

    # Centre ICP keypad and the small DED readout. No screen symbols/readouts.
    icp = panel_rect(0.0, -0.265, 0.238, 0.158)
    d.rounded_rectangle(icp, radius=14, fill=(20, 24, 23), outline=(91, 94, 85), width=6)
    d.text(panel_xy(0, -0.202), "INTEGRATED CONTROL", fill=(173, 170, 147), font=font_sm, anchor="mm")
    # Printed keycaps and legends on the ICP face.
    for row in range(3):
        for col in range(4):
            cx = -0.078 + col * 0.052
            cy = -0.245 - row * 0.036
            r = panel_rect(cx, cy, 0.034, 0.024)
            d.rounded_rectangle(r, radius=4, fill=(62, 66, 62), outline=(120, 121, 108), width=2)
            d.text(panel_xy(cx, cy), str(row * 4 + col + 1), fill=(205, 202, 184), font=font_sm, anchor="mm")
    ded = panel_rect(0.0, -0.105, 0.210, 0.074)
    d.rounded_rectangle(ded, radius=8, fill=(6, 9, 9), outline=(76, 82, 75), width=5)
    d.text(panel_xy(0, -0.061), "DATA ENTRY DISPLAY", fill=(133, 143, 119), font=font_sm, anchor="mm")

    # Standby gauge bezels: blank dark faces only (no needles / numbers / horizon).
    for cx, cy in [(-0.042, -0.548), (0.042, -0.548), (-0.042, -0.632), (0.042, -0.632)]:
        px, py = panel_xy(cx, cy)
        r = int((0.075 / PANEL_W) * (x1 - x0) * 0.5)
        d.ellipse((px-r-5, py-r-5, px+r+5, py+r+5), fill=(8, 10, 10), outline=(91, 91, 82), width=5)
        d.ellipse((px-r, py-r, px+r, py+r), fill=(24, 28, 27), outline=(42, 47, 44), width=2)
    # Static panel labels away from live screen areas.
    labels = [
        (-0.300, -0.295, "MASTER ARM"), (0.300, -0.295, "AVIONICS"),
        (-0.298, -0.615, "FUEL"), (0.298, -0.615, "LIGHTS"),
        (-0.190, -0.675, "HYD"), (0.190, -0.675, "FLAPS"),
    ]
    for x, y, txt in labels:
        d.text(panel_xy(x, y), txt, fill=(154, 155, 135), font=font_sm, anchor="mm")

    # Console patch: printed switch legends, switch wells and panel divisions.
    rect = TILES["console"]
    d.rectangle(rect, fill=(28, 33, 31))
    for i in range(8):
        yy = rect[1] + 42 + i * 56
        d.line((rect[0] + 20, yy, rect[2] - 20, yy), fill=(49, 53, 48), width=2)
    console_labels = ["FUEL", "LIGHTS", "HYD", "ANTI-ICE", "FLIGHT CONTROLS", "TRIM", "RADIO", "FLAPS"]
    for i, txt in enumerate(console_labels):
        yy = rect[1] + 26 + i * 58
        d.text((rect[0] + 24, yy), txt, fill=(166, 163, 140), font=font_sm)
        for j in range(3):
            xx = rect[0] + 260 + j * 68
            d.rounded_rectangle((xx, yy - 2, xx + 32, yy + 25), radius=4,
                                fill=(48, 54, 51), outline=(100, 103, 91), width=2)

    # Material patches with restrained wear, no baked directional light.
    tile_specs = {
        "tub": ((43, 50, 47), (53, 60, 55)),
        "metal": ((35, 40, 40), (66, 69, 63)),
        "seat": ((34, 39, 36), (58, 61, 53)),
        "floor": ((22, 25, 24), (42, 45, 40)),
        "hazard": ((22, 24, 21), (207, 166, 51)),
        "rubber": ((18, 21, 21), (43, 48, 45)),
        "dark": ((16, 19, 19), (49, 53, 50)),
        "leather": ((40, 39, 32), (75, 70, 54)),
        "markings": ((33, 39, 35), (151, 157, 133)),
    }
    for idx, (name, (base, accent)) in enumerate(tile_specs.items()):
        tx0, ty0, tx1, ty1 = TILES[name]
        d.rectangle((tx0, ty0, tx1, ty1), fill=base)
        if name == "floor":
            for yy in range(ty0 + 15, ty1, 22):
                d.line((tx0 + 12, yy, tx1 - 12, yy), fill=(32, 36, 34), width=5)
                d.line((tx0 + 12, yy + 5, tx1 - 12, yy + 5), fill=(13, 16, 16), width=2)
        elif name == "hazard":
            # diagonal yellow/black safety stripe region
            for xx in range(tx0 - 512, tx1 + 512, 70):
                d.polygon([(xx, ty0), (xx + 34, ty0), (xx + 512, ty1), (xx + 478, ty1)], fill=accent)
            d.rectangle((tx0 + 8, ty0 + 8, tx1 - 8, ty1 - 8), outline=(105, 89, 48), width=5)
        elif name == "seat":
            for xx in range(tx0 + 8, tx1, 8):
                d.line((xx, ty0 + 10, xx, ty1 - 10), fill=(43, 48, 43), width=1)
            # harness straps / webbing graphic
            d.polygon([(tx0+65,ty0+60),(tx0+110,ty0+48),(tx1-70,ty1-75),(tx1-110,ty1-60)], fill=(82,75,57), outline=(113,103,77))
            d.polygon([(tx1-65,ty0+60),(tx1-110,ty0+48),(tx0+70,ty1-75),(tx0+110,ty1-60)], fill=(82,75,57), outline=(113,103,77))
            d.rectangle((tx0+210,ty0+210,tx0+300,ty0+300), outline=(120,111,82), width=8)
        elif name == "metal":
            for yy in range(ty0 + 10, ty1, 8):
                d.line((tx0 + 12, yy, tx1 - 12, yy), fill=(43, 48, 47), width=1)
            d.line((tx0+28,ty0+40,tx1-28,ty0+40), fill=(81,83,76), width=2)
        elif name == "tub":
            for i in range(14):
                off = 18 + i * 34
                d.line((tx0+off, ty0+18, tx0+off+7, ty1-18), fill=(48,55,50), width=1)
        elif name == "rubber":
            for i in range(12):
                yy = ty0 + 28 + i * 40
                d.line((tx0+20, yy, tx1-20, yy), fill=(31,36,34), width=6)
        elif name == "leather":
            d.line((tx0+20,ty0+90,tx1-20,ty0+90), fill=(66,63,50), width=8)
            d.line((tx0+20,ty1-90,tx1-20,ty1-90), fill=(28,29,26), width=7)
        else:
            for i in range(12):
                yy = ty0 + 18 + i * 40
                d.line((tx0+20, yy, tx1-20, yy), fill=(45,51,46), width=1)
        _subtle_grime(d, (tx0, ty0, tx1, ty1), seed=idx + 31, count=100)

    # Small markings patch contains restrained caution / service typography.
    mr = TILES["markings"]
    d.text((mr[0] + 28, mr[1] + 28), "CAUTION", fill=(211, 174, 78), font=font_lg)
    d.text((mr[0] + 28, mr[1] + 90), "EJECTION SEAT", fill=(180, 180, 153), font=font_md)
    d.text((mr[0] + 28, mr[1] + 145), "REMOVE BEFORE FLIGHT", fill=(173, 172, 145), font=font_sm)
    # A deep red painted patch at the tile centre feeds the master-warning cap
    # and ejection-handle grip without adding a fourth material.
    d.rounded_rectangle((mr[0]+210, mr[1]+210, mr[0]+302, mr[1]+302), radius=18,
                        fill=(146, 35, 26), outline=(75, 25, 22), width=7)
    d.line((mr[0] + 26, mr[1] + 188, mr[2] - 26, mr[1] + 188), fill=(101, 103, 87), width=3)
    _subtle_grime(d, mr, seed=81, count=80)
    return img

# ---------------------------------------------------------------------------
# UV / mesh helpers
# ---------------------------------------------------------------------------

def tile_uv(name: str):
    x0, y0, x1, y1 = TILES[name]
    return ((x0 + x1) * 0.5 / ATLAS_SIZE, (y0 + y1) * 0.5 / ATLAS_SIZE)


def set_uniform_tile(mesh: trimesh.Trimesh, tile: str, material: PBRMaterial):
    uv = np.tile(np.array(tile_uv(tile), dtype=np.float64), (len(mesh.vertices), 1))
    mesh.visual = TextureVisuals(uv=uv, material=material)
    return mesh


def set_panel_uv(mesh: trimesh.Trimesh, material: PBRMaterial, panel_bounds=None):
    """Map a planar panel quad to its corresponding atlas-space rectangle."""
    x0, y0, x1, y1 = PANEL_REGION if panel_bounds is None else panel_bounds
    uv = np.zeros((len(mesh.vertices), 2), dtype=np.float64)
    # UVs are set from per-vertex XY world coordinates. PIL image origin is top-left.
    for i, (x, y, _z) in enumerate(mesh.vertices):
        uu = x0 + (x + PANEL_W / 2) / PANEL_W * (x1 - x0)
        vv = y0 + (PANEL_TOP - y) / PANEL_H * (y1 - y0)
        uv[i] = (uu / ATLAS_SIZE, vv / ATLAS_SIZE)
    mesh.visual = TextureVisuals(uv=uv, material=material)
    return mesh


def set_tile_full_uv(mesh: trimesh.Trimesh, tile: str, material: PBRMaterial):
    x0, y0, x1, y1 = TILES[tile]
    uv = np.zeros((len(mesh.vertices), 2), dtype=np.float64)
    bounds = mesh.bounds
    lo, hi = bounds[0], bounds[1]
    dx = max(1e-8, hi[0] - lo[0])
    dz = max(1e-8, hi[2] - lo[2])
    for i, (x, _y, z) in enumerate(mesh.vertices):
        u = (x - lo[0]) / dx
        v = 1.0 - (z - lo[2]) / dz
        uv[i] = ((x0 + u * (x1-x0)) / ATLAS_SIZE, (y0 + v * (y1-y0)) / ATLAS_SIZE)
    mesh.visual = TextureVisuals(uv=uv, material=material)
    return mesh


def _translate(mesh, p):
    mesh.apply_translation(np.array(p, dtype=float))
    return mesh


def _rotate(mesh, matrix):
    mesh.apply_transform(matrix)
    return mesh


def box_mesh(size, center, tile, material, bevel=0.0):
    size = np.asarray(size, dtype=float)
    if bevel > 0:
        hx, hy, hz = size / 2.0
        b = min(float(bevel), hx * 0.45, hy * 0.45, hz * 0.45)
        pts = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    c = np.array([sx*hx, sy*hy, sz*hz], dtype=float)
                    for axis in range(3):
                        q = c.copy()
                        q[axis] -= np.sign(q[axis]) * b
                        pts.append(q)
        mesh = trimesh.convex.convex_hull(np.asarray(pts))
    else:
        mesh = trimesh.creation.box(extents=size)
    _translate(mesh, center)
    return set_uniform_tile(mesh, tile, material)


def cylinder_between(a, b, radius, tile, material, sections=12):
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    vec = b - a
    length = float(np.linalg.norm(vec))
    if length < 1e-7:
        return box_mesh((radius*2, radius*2, radius*2), a, tile, material)
    mesh = trimesh.creation.cylinder(radius=radius, height=length, sections=sections)
    rot = trimesh.geometry.align_vectors([0, 0, 1], vec / length)
    if rot is None:
        rot = np.eye(4)
    mesh.apply_transform(rot)
    mesh.apply_translation((a + b) * 0.5)
    return set_uniform_tile(mesh, tile, material)


def sphere_mesh(center, radius, tile, material, subdivisions=1):
    mesh = trimesh.creation.icosphere(subdivisions=subdivisions, radius=radius)
    _translate(mesh, center)
    return set_uniform_tile(mesh, tile, material)


def torus_mesh(center, major, minor, tile, material, major_sections=32, minor_sections=8):
    mesh = trimesh.creation.torus(major_radius=major, minor_radius=minor,
                                  major_sections=major_sections, minor_sections=minor_sections)
    _translate(mesh, center)
    return set_uniform_tile(mesh, tile, material)


def plane_xy(center, width, height, z, material, uv_rect=None, normal_positive_z=True):
    cx, cy = center
    verts = np.array([
        [cx - width/2, cy - height/2, z],
        [cx + width/2, cy - height/2, z],
        [cx + width/2, cy + height/2, z],
        [cx - width/2, cy + height/2, z],
    ], dtype=float)
    faces = np.array([[0, 1, 2], [0, 2, 3]], dtype=np.int64)
    if not normal_positive_z:
        faces = np.array([[0, 2, 1], [0, 3, 2]], dtype=np.int64)
    mesh = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
    if uv_rect is not None:
        u0, v0, u1, v1 = uv_rect
        # bottom-left, bottom-right, top-right, top-left (image top maps to v0)
        uv = np.array([[u0,v1],[u1,v1],[u1,v0],[u0,v0]], dtype=float)
        mesh.visual = TextureVisuals(uv=uv, material=material)
    else:
        uv = np.zeros((4,2), dtype=float)
        uv[:] = tile_uv("dark")
        mesh.visual = TextureVisuals(uv=uv, material=material)
    return mesh


def panel_quad(x0, y0, x1, y1, z, material):
    # world-space rect mapped to precisely the matching patch on the panel atlas.
    verts = np.array([[x0,y0,z],[x1,y0,z],[x1,y1,z],[x0,y1,z]], dtype=float)
    faces = np.array([[0,1,2],[0,2,3]], dtype=np.int64)
    mesh = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
    uv = np.zeros((4,2), dtype=float)
    for i,(x,y,_z) in enumerate(verts):
        uv[i] = (x / PANEL_W + 0.5) * (PANEL_REGION[2]-PANEL_REGION[0]) / ATLAS_SIZE, (PANEL_TOP-y)/PANEL_H * (PANEL_REGION[3]-PANEL_REGION[1]) / ATLAS_SIZE
    mesh.visual = TextureVisuals(uv=uv, material=material)
    return mesh


def horizontal_quad(center_x, center_y, center_z, width, depth, material, tile="console"):
    # Top-facing quad (+Y) for the sloped side console working surfaces.
    x0, x1 = center_x - width/2, center_x + width/2
    z0, z1 = center_z - depth/2, center_z + depth/2
    verts = np.array([[x0,center_y,z0],[x0,center_y,z1],[x1,center_y,z1],[x1,center_y,z0]], dtype=float)
    faces = np.array([[0,1,2],[0,2,3]], dtype=np.int64)  # +Y normal
    mesh = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
    tx0,ty0,tx1,ty1=TILES[tile]
    uv=np.array([[tx0,ty0],[tx0,ty1],[tx1,ty1],[tx1,ty0]],dtype=float)/ATLAS_SIZE
    mesh.visual=TextureVisuals(uv=uv, material=material)
    return mesh


def combine(parts, material):
    if not parts:
        return trimesh.Trimesh()
    mesh = trimesh.util.concatenate(parts)
    # concatenate preserves per-vertex UV but the common material is made explicit.
    uv = getattr(mesh.visual, "uv", None)
    if uv is None or len(uv) != len(mesh.vertices):
        uv = np.tile(np.array(tile_uv("dark")), (len(mesh.vertices),1))
    mesh.visual = TextureVisuals(uv=uv, material=material)
    mesh.remove_unreferenced_vertices()
    return mesh


def translation_matrix(p):
    return trimesh.transformations.translation_matrix(np.asarray(p, dtype=float))


def rotation_x(angle_degrees):
    return trimesh.transformations.rotation_matrix(math.radians(angle_degrees), [1,0,0])

# ---------------------------------------------------------------------------
# Geometry builders
# ---------------------------------------------------------------------------

def build_static(base_mat):
    p = []
    add = p.append

    # Composite tub floor and sidewalls.
    add(box_mesh((1.16, 0.085, 2.12), (0, -1.020, -0.70), "floor", base_mat, bevel=0.018))
    for side in (-1, 1):
        x = side * 0.575
        sidewall = box_mesh((0.085, 0.53, 2.02), (x, -0.755, -0.69), "tub", base_mat, bevel=0.025)
        sidewall.apply_transform(trimesh.transformations.rotation_matrix(math.radians(side * -4), [0,0,1]))
        add(sidewall)
        # inner reinforcement lip and sill
        add(box_mesh((0.105, 0.055, 2.08), (side*0.575, -0.49, -0.69), "metal", base_mat, bevel=0.012))
        add(box_mesh((0.13, 0.07, 1.98), (side*0.515, -0.93, -0.72), "rubber", base_mat, bevel=0.012))

    # Forward footwell bulkhead and heel plates.
    add(box_mesh((0.94, 0.34, 0.07), (0, -0.84, -1.665), "tub", base_mat, bevel=0.018))
    for side in (-1, 1):
        add(box_mesh((0.22, 0.035, 0.25), (side*0.17, -0.925, -1.48), "metal", base_mat, bevel=0.008))
        add(cylinder_between((side*0.17,-0.90,-1.46),(side*0.17,-0.76,-1.55),0.014,"metal",base_mat,sections=10))
        add(box_mesh((0.15, 0.12, 0.045), (side*0.17, -0.775, -1.555), "rubber", base_mat, bevel=0.01))

    # Lower centre console pedestal and side structural panels.
    add(box_mesh((0.40, 0.18, 0.54), (0, -0.84, -0.60), "tub", base_mat, bevel=0.035))
    add(box_mesh((0.26, 0.08, 0.36), (0, -0.75, -0.60), "dark", base_mat, bevel=0.018))

    # Main panel shell and its atlas-mapped face.
    add(box_mesh((PANEL_W, PANEL_H, 0.060), (0, PANEL_CY, PANEL_Z), "dark", base_mat, bevel=0.012))
    add(panel_quad(-PANEL_W/2, PANEL_BOTTOM, PANEL_W/2, PANEL_TOP, PANEL_FACE_Z, base_mat))

    # Raised side MFD bodies and thin atlas-mapped bezel rails (switches are painted).
    for cx in (-0.194, 0.194):
        cy = -0.430
        add(box_mesh((0.184, 0.184, 0.050), (cx, cy, -0.644), "metal", base_mat, bevel=0.009))
        # The four bars are real bezel structure; their face texture is sampled from
        # the same panel region so the printed edge keys stay aligned with the panel.
        z_front = -0.616
        t = 0.010
        # top and bottom bars
        add(panel_quad(cx-0.087, cy+0.087-t/2, cx+0.087, cy+0.087+t/2, z_front, base_mat))
        add(panel_quad(cx-0.087, cy-0.087-t/2, cx+0.087, cy-0.087+t/2, z_front, base_mat))
        # left and right bars
        add(panel_quad(cx-0.087-t/2, cy-0.077, cx-0.087+t/2, cy+0.077, z_front, base_mat))
        add(panel_quad(cx+0.087-t/2, cy-0.077, cx+0.087+t/2, cy+0.077, z_front, base_mat))
        # small outer shoulders to create a layered, chamfered frame
        add(box_mesh((0.012,0.184,0.022),(cx-0.096,cy,-0.638),"dark",base_mat,bevel=0.003))
        add(box_mesh((0.012,0.184,0.022),(cx+0.096,cy,-0.638),"dark",base_mat,bevel=0.003))

    # Centre ICP housing and atlas-mapped face. Keycaps, legends and seam lines
    # are painted into the same atlas patch, avoiding per-key geometry.
    add(box_mesh((0.250, 0.172, 0.040), (0, -0.265, -0.644), "metal", base_mat, bevel=0.010))
    add(panel_quad(-0.119, -0.344, 0.119, -0.186, -0.621, base_mat))

    # DED housing sits on a small raised bridge above the main panel.
    add(box_mesh((0.224,0.118,0.044),(0,-0.113,-0.647),"metal",base_mat,bevel=0.009))
    add(box_mesh((0.245,0.035,0.10),(0,-0.165,-0.675),"tub",base_mat,bevel=0.010))

    # Dark gauge bezels around the four blank, separately named gauge quads.
    for name,(gx,gy,gz,gw,gh) in DISPLAY_LAYOUT.items():
        if name.startswith("GAUGE_"):
            add(torus_mesh((gx,gy,-0.617),0.040,0.005,"metal",base_mat,major_sections=32,minor_sections=8))
            # small inset ring/retaining lip
            add(torus_mesh((gx,gy,-0.619),0.034,0.0018,"dark",base_mat,major_sections=32,minor_sections=6))

    # Glare shield: dark padded brow with a sloped forward lip and small side cheeks.
    add(box_mesh((0.84,0.085,0.265),(0,-0.192,-0.565),"rubber",base_mat,bevel=0.028))
    add(box_mesh((0.80,0.035,0.15),(0,-0.145,-0.590),"dark",base_mat,bevel=0.016))
    for side in (-1,1):
        add(box_mesh((0.06,0.095,0.19),(side*0.405,-0.205,-0.62),"leather",base_mat,bevel=0.015))

    # HUD projector unit / eyebrow housing and mounting arms (glass is separate).
    add(box_mesh((0.31,0.095,0.18),(0,0.155,-0.895),"dark",base_mat,bevel=0.018))
    add(box_mesh((0.24,0.04,0.08),(0,0.095,-0.875),"metal",base_mat,bevel=0.010))
    for side in (-1,1):
        add(cylinder_between((side*0.085,0.035,-0.855),(side*0.085,0.105,-0.88),0.012,"metal",base_mat,sections=10))
    # HUD lower frame is a thin U-shaped metal surround.
    add(box_mesh((0.19,0.012,0.018),(0,-0.116,-0.842),"metal",base_mat,bevel=0.004))
    for side in (-1,1):
        add(box_mesh((0.012,0.145,0.018),(side*0.089,-0.045,-0.842),"metal",base_mat,bevel=0.004))

    # Side consoles: raised housings, top work surfaces with printed switch rows.
    for side in (-1,1):
        cx = side*0.425
        add(box_mesh((0.285,0.135,0.69),(cx,-0.795,-0.825),"tub",base_mat,bevel=0.025))
        add(horizontal_quad(cx,-0.724,-0.825,0.275,0.675,base_mat,"console"))
        # inner sloping console fascia
        add(box_mesh((0.25,0.055,0.52),(cx-side*0.018,-0.685,-0.80),"dark",base_mat,bevel=0.012))
        # chunky raised rails along outside edge
        add(box_mesh((0.035,0.085,0.58),(side*0.57,-0.696,-0.83),"metal",base_mat,bevel=0.010))
        # Three larger guarded switches per side; the dense rows remain atlas-painted.
        for j in range(3):
            z = -1.035 + j*0.18
            x = cx - side*0.055
            add(cylinder_between((x,-0.713,z),(x,-0.665,z-0.006),0.010,"metal",base_mat,sections=10))
            add(sphere_mesh((x,-0.663,z-0.006),0.014,"dark",base_mat,subdivisions=1))
        # a couple of chunky control knobs
        for j in range(2):
            z=-0.92+j*0.20
            x=cx+side*0.052
            add(cylinder_between((x,-0.724,z),(x,-0.684,z),0.018,"metal",base_mat,sections=12))
            add(sphere_mesh((x,-0.680,z),0.019,"rubber",base_mat,subdivisions=1))

    # Red master-warning cap and guarded handles on the panel edges.
    add(cylinder_between((-0.282,-0.300,-0.638),(-0.282,-0.273,-0.638),0.013,"dark",base_mat,sections=12))
    add(sphere_mesh((-0.282,-0.269,-0.638),0.018,"markings",base_mat,subdivisions=2))
    # Side-mounted chunky guarded levers and pull handles.
    for side in (-1,1):
        add(box_mesh((0.045,0.115,0.075),(side*0.515,-0.60,-0.51),"dark",base_mat,bevel=0.010))
        add(cylinder_between((side*0.515,-0.60,-0.51),(side*0.515,-0.55,-0.51),0.009,"metal",base_mat,sections=10))
        add(sphere_mesh((side*0.515,-0.545,-0.51),0.014,"hazard",base_mat,subdivisions=1))

    # Footwell warning stripe decal plate.
    add(box_mesh((0.105,0.008,0.38),(-0.43,-0.984,-1.37),"hazard",base_mat,bevel=0.004))
    return combine(p, base_mat)


def build_stick(base_mat):
    p=[]
    # Local origin is the floor pivot. Grip rises to about 0.39 m above it.
    p.append(cylinder_between((0,0,0),(0,0.315,0.018),0.020,"metal",base_mat,sections=16))
    p.append(sphere_mesh((0,0.315,0.018),0.030,"dark",base_mat,subdivisions=2))
    p.append(box_mesh((0.070,0.145,0.065),(0,0.385,0.020),"leather",base_mat,bevel=0.018))
    # Palm swell / angled grip spine.
    p.append(cylinder_between((0,0.34,0.015),(0,0.445,0.035),0.026,"dark",base_mat,sections=16))
    p.append(sphere_mesh((0,0.445,0.035),0.024,"leather",base_mat,subdivisions=2))
    # Red trigger, hat-switch cap and a pair of chunky buttons.
    p.append(sphere_mesh((0.020,0.405,0.050),0.012,"hazard",base_mat,subdivisions=2))
    p.append(cylinder_between((-0.025,0.405,0.046),(0.025,0.405,0.046),0.008,"metal",base_mat,sections=10))
    p.append(sphere_mesh((-0.020,0.365,0.053),0.009,"markings",base_mat,subdivisions=1))
    p.append(sphere_mesh((0.020,0.365,0.053),0.009,"markings",base_mat,subdivisions=1))
    return combine(p, base_mat)


def build_throttle(base_mat):
    p=[]
    # Hinge-local geometry; lever sweeps aft/up from the left side console.
    p.append(cylinder_between((0,0,0),(0,0.105,0.020),0.018,"metal",base_mat,sections=14))
    p.append(sphere_mesh((0,0,0),0.026,"dark",base_mat,subdivisions=2))
    p.append(cylinder_between((0,0.085,0.015),(0.0,0.245,-0.015),0.021,"metal",base_mat,sections=14))
    p.append(box_mesh((0.070,0.115,0.070),(0,0.270,-0.020),"leather",base_mat,bevel=0.018))
    p.append(sphere_mesh((0,0.318,-0.020),0.026,"dark",base_mat,subdivisions=2))
    p.append(sphere_mesh((0.023,0.275,0.020),0.010,"hazard",base_mat,subdivisions=1))
    return combine(p, base_mat)


def build_canopy_frame(base_mat):
    p=[]
    # Long side canopy rails. Kept near the cockpit sides to preserve the 40-degree forward view.
    for side in (-1,1):
        pts=[
            (side*0.735,-0.235,-1.86),
            (side*0.755,-0.090,-1.34),
            (side*0.765,-0.045,-0.78),
            (side*0.755,-0.045,-0.22),
            (side*0.735,-0.005,0.40),
        ]
        for a,b in zip(pts[:-1],pts[1:]):
            p.append(cylinder_between(a,b,0.021,"metal",base_mat,sections=14))
        for q in pts:
            p.append(sphere_mesh(q,0.021,"dark",base_mat,subdivisions=1))
        # Side rail inner gasket / thin parallel strip.
        p.append(cylinder_between((side*0.704,-0.19,-1.82),(side*0.704,-0.01,0.37),0.009,"rubber",base_mat,sections=10))

    # Forward windscreen arch, placed above the eye line and ahead of the HUD.
    arch=[(-0.735,0.225,-1.86),(-0.55,0.275,-1.86),(-0.28,0.300,-1.86),(0,0.310,-1.86),(0.28,0.300,-1.86),(0.55,0.275,-1.86),(0.735,0.225,-1.86)]
    for a,b in zip(arch[:-1],arch[1:]):
        p.append(cylinder_between(a,b,0.018,"metal",base_mat,sections=14))
    # Rear arch behind the seat.
    rear=[(-0.735,0.12,0.40),(-0.55,0.205,0.40),(-0.28,0.245,0.40),(0,0.255,0.40),(0.28,0.245,0.40),(0.55,0.205,0.40),(0.735,0.12,0.40)]
    for a,b in zip(rear[:-1],rear[1:]):
        p.append(cylinder_between(a,b,0.020,"metal",base_mat,sections=14))
    # Short side brackets below the arch, still outside the pilot's forward cone.
    for side in (-1,1):
        p.append(cylinder_between((side*0.735,0.225,-1.86),(side*0.735,0.12,0.40),0.016,"metal",base_mat,sections=12))
    return combine(p, base_mat)


def build_seat(base_mat):
    p=[]
    # Seat geometry is local to its own centre. The highest point remains below -0.35 m.
    p.append(box_mesh((0.50,0.48,0.18),(0,0.10,0.00),"seat",base_mat,bevel=0.045))
    p.append(box_mesh((0.30,0.15,0.18),(0,0.285,0.025),"leather",base_mat,bevel=0.035))
    p.append(box_mesh((0.47,0.12,0.36),(0,-0.20,0.095),"seat",base_mat,bevel=0.045))
    p.append(box_mesh((0.44,0.06,0.17),(0,-0.24,0.02),"dark",base_mat,bevel=0.018))
    # Front-facing atlas plane on the backrest (normal -Z, facing the pilot).
    # It gives the seat a restrained textile / painted harness finish.
    face=trimesh.Trimesh(
        vertices=np.array([[-0.225,-0.14,-0.094],[0.225,-0.14,-0.094],[0.225,0.32,-0.094],[-0.225,0.32,-0.094]],float),
        faces=np.array([[0,2,1],[0,3,2]],dtype=np.int64),process=False)
    tx0,ty0,tx1,ty1=TILES["seat"]
    uv=np.array([[tx0,ty1],[tx1,ty1],[tx1,ty0],[tx0,ty0]],float)/ATLAS_SIZE
    face.visual=TextureVisuals(uv=uv,material=base_mat)
    p.append(face)
    # Shoulder and lap harness straps are simple broad ribbons/cylinders, no tiny rivets.
    p.append(cylinder_between((-0.16,0.30,-0.105),(0.11,-0.20,-0.105),0.018,"leather",base_mat,sections=10))
    p.append(cylinder_between((0.16,0.30,-0.105),(-0.11,-0.20,-0.105),0.018,"leather",base_mat,sections=10))
    p.append(box_mesh((0.09,0.09,0.025),(0,0.02,-0.125),"metal",base_mat,bevel=0.012))
    p.append(box_mesh((0.27,0.045,0.025),(0,-0.18,-0.11),"leather",base_mat,bevel=0.012))
    # Headrest side supports and seat-pan rails.
    for side in (-1,1):
        p.append(cylinder_between((side*0.19,0.20,0.04),(side*0.19,0.30,0.035),0.018,"metal",base_mat,sections=10))
        p.append(box_mesh((0.035,0.045,0.34),(side*0.225,-0.20,0.12),"metal",base_mat,bevel=0.008))
    # Red/yellow ejection handle loop is part of the independently named seat node.
    p.append(cylinder_between((-0.10,-0.20,-0.15),(0.10,-0.20,-0.15),0.012,"markings",base_mat,sections=12))
    p.append(cylinder_between((-0.10,-0.20,-0.15),(-0.10,-0.155,-0.15),0.012,"markings",base_mat,sections=12))
    p.append(cylinder_between((0.10,-0.20,-0.15),(0.10,-0.155,-0.15),0.012,"markings",base_mat,sections=12))
    return combine(p, base_mat)


def build_hud_quad(hud_mat):
    # Local quad with normal +Z, tilted 10 degrees back around the X axis.
    w,h=HUD_SIZE
    mesh=plane_xy((0,0),w,h,0,hud_mat,uv_rect=(0,0,1,1),normal_positive_z=True)
    return mesh


def add_named_geometry(scene, name, mesh, transform=None):
    if transform is None:
        transform=np.eye(4)
    scene.add_geometry(mesh, geom_name=name, node_name=name, transform=transform)

# ---------------------------------------------------------------------------
# Scene / manifest / checks
# ---------------------------------------------------------------------------

def build_scene(atlas: Image.Image):
    base_mat=PBRMaterial(
        name="cockpit_atlas_material",
        baseColorTexture=atlas,
        baseColorFactor=[255,255,255,255],
        metallicFactor=0.16,
        roughnessFactor=0.78,
        doubleSided=False,
    )
    screen_mat=PBRMaterial(
        name="screen_glass",
        baseColorFactor=[10,13,13,255],
        metallicFactor=0.08,
        roughnessFactor=0.72,
        doubleSided=False,
    )
    hud_mat=PBRMaterial(
        name="hud_glass",
        baseColorFactor=[150,188,181,31],
        metallicFactor=0.0,
        roughnessFactor=0.28,
        alphaMode="BLEND",
        doubleSided=True,
    )

    scene=trimesh.Scene(base_frame="world")
    static_mesh=build_static(base_mat)
    add_named_geometry(scene,"COCKPIT_STATIC",static_mesh)

    # Live MFD / DED screen quads (2 triangles each; UV 0..1; normals +Z).
    for name,(x,y,z,w,h) in DISPLAY_LAYOUT.items():
        if name.startswith("SCREEN_"):
            m=plane_xy((0,0),w,h,0,screen_mat,uv_rect=(0,0,1,1),normal_positive_z=True)
            add_named_geometry(scene,name,m,translation_matrix((x,y,z)))
        elif name.startswith("GAUGE_"):
            m=plane_xy((0,0),w,h,0,screen_mat,uv_rect=(0,0,1,1),normal_positive_z=True)
            add_named_geometry(scene,name,m,translation_matrix((x,y,z)))

    # HUD glass, its local origin is its centre.
    hud_mesh=build_hud_quad(hud_mat)
    hud_transform=translation_matrix(HUD_CENTRE) @ rotation_x(10.0)
    add_named_geometry(scene,"HUD_GLASS",hud_mesh,hud_transform)

    # Independent control nodes with local origins at their real pivots.
    add_named_geometry(scene,"STICK",build_stick(base_mat),translation_matrix(STICK_PIVOT))
    add_named_geometry(scene,"THROTTLE_L",build_throttle(base_mat),translation_matrix(THROTTLE_L_PIVOT))
    scene.graph.update(frame_to="THROTTLE_R",matrix=translation_matrix(THROTTLE_R_PIVOT))

    # Canopy frame and seat are independent scene nodes.
    add_named_geometry(scene,"CANOPY_FRAME",build_canopy_frame(base_mat))
    add_named_geometry(scene,"SEAT",build_seat(base_mat),translation_matrix(SEAT_ORIGIN))

    return scene


def world_vertices(scene: trimesh.Scene):
    all_v=[]
    for node in scene.graph.nodes_geometry:
        matrix, geom_name=scene.graph.get(frame_to=node)
        mesh=scene.geometry[geom_name]
        v=trimesh.transform_points(mesh.vertices,matrix)
        if len(v):
            all_v.append(v)
    if not all_v:
        return np.zeros((0,3))
    return np.vstack(all_v)


def node_world_centre(scene, node_name):
    matrix, geom_name=scene.graph.get(frame_to=node_name)
    if geom_name is None:
        return matrix[:3,3].tolist()
    mesh=scene.geometry[geom_name]
    verts=trimesh.transform_points(mesh.vertices,matrix)
    return ((verts.min(axis=0)+verts.max(axis=0))*0.5).tolist()


def triangle_count(scene):
    return int(sum(len(scene.geometry[g].faces) for g in scene.geometry))


def check_scene(scene):
    required=[
        "COCKPIT_STATIC","SCREEN_MFD_LEFT","SCREEN_MFD_RIGHT","SCREEN_DED",
        "GAUGE_AIRSPEED","GAUGE_ATTITUDE","GAUGE_ALTIMETER","GAUGE_VSI",
        "HUD_GLASS","STICK","THROTTLE_L","THROTTLE_R","CANOPY_FRAME","SEAT",
    ]
    missing=[n for n in required if n not in scene.graph.nodes]
    if missing:
        raise RuntimeError(f"Missing required nodes: {missing}")

    tris=triangle_count(scene)
    if tris>22000:
        raise RuntimeError(f"Triangle budget exceeded: {tris:,} > 22,000")

    verts=world_vertices(scene)
    if len(verts)==0:
        raise RuntimeError("Scene contains no geometry")
    distances=np.linalg.norm(verts,axis=1)
    min_dist=float(distances.min())
    if min_dist < 0.45:
        raise RuntimeError(f"Geometry is too close to the eye origin: {min_dist:.4f} m < 0.45 m")

    bounds=np.vstack([verts.min(axis=0),verts.max(axis=0)])
    dims=bounds[1]-bounds[0]
    limits=np.array([1.60,1.40,2.40])
    if np.any(dims > limits + 1e-4):
        raise RuntimeError(f"Bounding box too large: {dims.tolist()} (limits {limits.tolist()})")

    # Screen/gauge normals must point toward the pilot (+Z).
    for name in required:
        if name.startswith("SCREEN_") or name.startswith("GAUGE_"):
            mesh=scene.geometry[scene.graph.get(frame_to=name)[1]]
            if len(mesh.faces)!=2:
                raise RuntimeError(f"{name} must be a 2-triangle quad")
            if float(np.mean(mesh.face_normals[:,2])) < 0.999:
                raise RuntimeError(f"{name} quad normal does not face +Z")
            if len(mesh.visual.uv)!=4 or not np.allclose(mesh.visual.uv.min(axis=0),[0,0],atol=1e-6) or not np.allclose(mesh.visual.uv.max(axis=0),[1,1],atol=1e-6):
                raise RuntimeError(f"{name} UVs must cover the full 0..1 square")

    # Confirm the mandatory screen/gauge face sizes, and geometry/material caps.
    expected_sizes={
        "SCREEN_MFD_LEFT":(0.100,0.100), "SCREEN_MFD_RIGHT":(0.100,0.100),
        "SCREEN_DED":(0.200,0.100),
        "GAUGE_AIRSPEED":(0.075,0.075), "GAUGE_ATTITUDE":(0.075,0.075),
        "GAUGE_ALTIMETER":(0.075,0.075), "GAUGE_VSI":(0.075,0.075),
    }
    for name,(expected_w,expected_h) in expected_sizes.items():
        _x,_y,_z,w,h=DISPLAY_LAYOUT[name]
        if abs(w-expected_w)>1e-7 or abs(h-expected_h)>1e-7:
            raise RuntimeError(f"Unexpected face size for {name}: {(w,h)}")
    if len(scene.geometry)>30:
        raise RuntimeError("Unexpectedly fragmented geometry")

    # Geometry-node count and unique PBR materials. Each opaque node shares one atlas.
    material_ids=set()
    for g in scene.geometry.values():
        mat=getattr(g.visual,"material",None)
        if mat is not None:
            material_ids.add(getattr(mat,"name",str(id(mat))))
    if len(material_ids)>6:
        raise RuntimeError(f"Material cap exceeded: {len(material_ids)} > 6")

    return {
        "triangle_count":tris,
        "material_count":len(material_ids),
        "bounds_min":bounds[0].tolist(),
        "bounds_max":bounds[1].tolist(),
        "bounds_size_w_h_l":dims.tolist(),
        "minimum_vertex_distance_from_eye_m":min_dist,
    }


def make_manifest(scene, checks):
    nodes={}
    for name in [
        "COCKPIT_STATIC","SCREEN_MFD_LEFT","SCREEN_MFD_RIGHT","SCREEN_DED",
        "GAUGE_AIRSPEED","GAUGE_ATTITUDE","GAUGE_ALTIMETER","GAUGE_VSI",
        "HUD_GLASS","STICK","THROTTLE_L","THROTTLE_R","CANOPY_FRAME","SEAT",
    ]:
        centre=node_world_centre(scene,name)
        entry={"centre_m": [round(float(v),5) for v in centre]}
        if name in DISPLAY_LAYOUT:
            _,_,_,w,h=DISPLAY_LAYOUT[name]
            entry["size_m"]={"width":w,"height":h}
        elif name=="HUD_GLASS":
            entry["size_m"]={"width":HUD_SIZE[0],"height":HUD_SIZE[1]}
        if name=="STICK":
            entry["pivot_m"]=[float(v) for v in STICK_PIVOT]
        elif name=="THROTTLE_L":
            entry["pivot_m"]=[float(v) for v in THROTTLE_L_PIVOT]
        elif name=="THROTTLE_R":
            entry["pivot_m"]=[float(v) for v in THROTTLE_R_PIVOT]
        nodes[name]=entry
    return {
        "coordinate_system":"metres; +Y up; +X pilot-right; pilot faces -Z; origin at design eye point",
        "nodes":nodes,
        "triangle_count":checks["triangle_count"],
        "material_count":checks["material_count"],
        "atlas":{"base_colour":"2048x2048 PNG embedded in GLB","metallic_roughness":"not used"},
        "bounds":{"min_m":checks["bounds_min"],"max_m":checks["bounds_max"],"size_w_h_l_m":checks["bounds_size_w_h_l"]},
        "minimum_vertex_distance_from_eye_m":checks["minimum_vertex_distance_from_eye_m"],
    }


def main():
    atlas=create_atlas()
    atlas.save(ATLAS_PATH)
    scene=build_scene(atlas)
    checks=check_scene(scene)
    glb=scene.export(file_type="glb")
    with open(GLB_PATH,"wb") as f:
        f.write(glb)
    manifest=make_manifest(scene,checks)
    print("\nCOCKPIT MANIFEST")
    print(json.dumps(manifest,indent=2))
    print(f"\nWrote: {GLB_PATH}")
    print(f"Wrote: {ATLAS_PATH}")


if __name__=="__main__":
    main()
