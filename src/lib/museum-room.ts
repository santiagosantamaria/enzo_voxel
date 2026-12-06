// Inside the museum: one gallery, seen in first person. A tall room with walls of red cloth over a dark
// dado, a black band and a gilt cornice under a cream frieze, a coffered ceiling with a skylight in the
// middle, and a herringbone parquet. Two gilt Louis XV benches face the side walls, and two Greek red-figure
// kraters stand on walnut stands either side of the Last Supper.
// The paintings (paintings.ts: the real ones, downscaled) hang on wires, in gilt frames, each with a little card
// beside it. The door out is in the middle of the front wall, under a medallion with a bust.
//
// It has its own renderer, a ray caster: the room is a box, so each column of the frame finds the wall its
// ray meets, and each row above or below it the ceiling or the floor at that distance. The benches and the
// columns are boxes drawn over that with a depth per pixel; the vases are round, found by marching the ray.
//
// Room units are the world's: the man is about 5.5 tall. x runs across the room, y from the back wall
// (y = 0) to the front wall with the door (y = RD). Forward is (sin yaw, −cos yaw), as outside.

import { PAINTINGS, loadWallPainting } from './paintings.ts'

export const ROOM_W = 44
export const ROOM_D = 30
const RW = ROOM_W
const RD = ROOM_D
const EYE = 4.4
const CEIL = 14
const DOOR_U = RW / 2 // the door is in the middle of the front wall …
const DOOR_HW = 1.7 // … this wide either side …
const DOOR_H = 6.8 // … and this tall
const BODY = 0.9 // how near a wall, a bench or a column the man can come
const WALK = 9
const TURN = 2.1

// walls: 0 the back (y = 0), 1 the right (x = RW), 2 the front with the door (y = RD), 3 the left (x = 0).
// u runs along each from left to right as seen from inside, facing it.
const WALL_LEN = [RW, RD, RW, RD]
const WALL_LIGHT = [1, 0.86, 0.8, 0.9]

// where each painting hangs: its wall, the middle of it along the wall, the height of its foot, how wide
const HANG = [
  { id: 'assumption', wall: 0, u: 7, z: 2.5, w: 5.76 },
  { id: 'supper', wall: 0, u: 22, z: 3.6, w: 13.2 },
  { id: 'annunciation', wall: 0, u: 37, z: 3.3, w: 7.2 },
  { id: 'adoration', wall: 1, u: 9, z: 3.2, w: 7.8 },
  { id: 'baptism', wall: 1, u: 21, z: 3.0, w: 4.8 },
  { id: 'pieta', wall: 2, u: 10, z: 3.4, w: 6.6 },
  { id: 'prayer', wall: 2, u: 34, z: 3.6, w: 3.84 },
  { id: 'madonna', wall: 3, u: 9, z: 3.0, w: 4.8 },
  { id: 'crucifixion', wall: 3, u: 21, z: 2.8, w: 4.8 },
]
// a canvas not yet come: dark, so the room never shows a blank where one is coming
const UNHUNG = [52, 40, 30]
const FRAME = 0.4
// The close view of a painting (ArtworkView.jsx) opens while he stands within ART_NEAR of its wall, facing the
// wall (ART_FACE: the cosine of how far off square), and looking at the painting: his gaze meets the wall
// no further than ART_SLACK past its sides. Leaving takes a little more, so it does not flicker at the edge.
const ART_NEAR = 7
const ART_FACE = 0.6
const ART_SLACK = 1
const ART_KEEP = 1 // how much further it stays open, once open
// each wall: the way out to it, as (x, y)
const WALL_OUT = [[0, -1], [1, 0], [0, 1], [-1, 0]]
/** (x, y) along wall w, as wallAt's u */
const wallU = (w, x, y) => (w === 0 ? x : w === 1 ? y : w === 2 ? RW - x : RD - y)

// the furniture, as boxes { x0, x1, y0, y1, z0 (its foot, 0 if left out), h (its top), c (side colour), top }
const MID_X = RW / 2
const MID_Y = RD / 2
const BOXES = []

// Two benches in the manner of Louis XV, one either side of the room, long side to the side walls so you
// sit facing the paintings there. A seat stuffed high and buttoned, in a sage silk damask, on a gilt frame:
// serpentine rails with a carved shell in the middle of each, and four cabriole legs on scroll feet.
// A box may start above the floor (z0) and have its faces painted: paint(xFace, along, z) and
// topPaint(x, y) give a colour, or null where the face is open (the rails' shaped lower edge).
const GILT = [198, 160, 72]
const GILT_DK = [126, 90, 38]
const GILT_HI = [242, 214, 132]
const DAMASK = [132, 154, 118]
const DAMASK_DK = [100, 122, 88]
const DAMASK_HI = [168, 186, 150]
const BUTTON = [70, 88, 62]
const BENCH_X = [8.5, RW - 8.5] // where they stand across the room
const BENCH_HL = 2.3 // half the length, along the wall …
const BENCH_HW = 0.85 // … and half the depth
const RAIL_T = 0.12
const RAIL_Z0 = 0.78
const SEAT_Z = 1.28 // the top of the frame
const PAD_Z = 1.62 // the stuffed seat …
const DOME_Z = 1.74 // … and its crown
// the cabriole leg from the foot up: from, to, how far out from its line (towards the corner), half width
const LEG = [
  [0, 0.12, 0.05, 0.12], // the scroll foot
  [0.12, 0.3, -0.03, 0.07], // the ankle
  [0.3, 0.5, 0, 0.085],
  [0.5, 0.66, 0.05, 0.105],
  [0.66, RAIL_Z0 + 0.06, 0.1, 0.14], // the knee, swelling out under the rail
]
const LEG_IN = 0.26 // the leg's line, in from the corner
const PC = [0, 0, 0] // the colour a painted face gives back
const put = (c, k = 1) => {
  PC[0] = c[0] * k
  PC[1] = c[1] * k
  PC[2] = c[2] * k
  return PC
}
/** carved and gilded: little ripples of light and hollow */
function gilt(s, z) {
  const v = Math.sin(s * 11 + z * 17) + 0.6 * Math.sin(s * 23 - z * 9)
  return v > 0.95 ? GILT_HI : v < -0.95 ? GILT_DK : GILT
}
/** silk damask, a in one way along the face and b the other: lozenges with a flower, a sheen on alternate ones */
function damask(a, b, k = 1) {
  const p = a * 2.4
  const q = b * 2.4
  const i = Math.floor(p + q)
  const j = Math.floor(p - q)
  const fu = p + q - i - 0.5
  const fv = p - q - j - 0.5
  const r = Math.abs(fu) + Math.abs(fv)
  if (r > 0.44) return put(DAMASK_DK, k) // the lattice between the lozenges
  if (r < 0.16) return put((i + j) & 1 ? DAMASK_HI : DAMASK_DK, k) // the flower
  return put((i + j) & 1 ? DAMASK : DAMASK_HI, k * 0.97)
}
/** the lower edge of a rail, u from 0 to 1 along it: serpentine, dipping to a shell in the middle and to the knees */
function railEdge(u) {
  const mid = Math.exp(-(((u - 0.5) / 0.08) ** 2))
  const end = Math.exp(-((u / 0.07) ** 2)) + Math.exp(-(((1 - u) / 0.07) ** 2))
  return 1.04 - 0.22 * mid - 0.24 * end - 0.04 * Math.cos((u - 0.5) * Math.PI * 4)
}
const SHELL_Z = railEdge(0.5)
/** a rail's face: from and len its span along the face it shows (xFace says which way that face looks) */
function railPaint(xMain, from, len) {
  return (xFace, s, z) => {
    if (xFace !== xMain) return put(gilt(s, z), 0.9)
    const u = (s - from) / len
    const e = railEdge(u)
    if (z < e) return null
    // the shell: ribs fanning up from its foot, with a scalloped rim
    const m = (u - 0.5) * len
    const r = Math.hypot(m, z - SHELL_Z)
    const a = Math.atan2(m, z - SHELL_Z)
    if (r < 0.3 + 0.03 * Math.cos(a * 9)) {
      if (r > 0.25 + 0.03 * Math.cos(a * 9)) return put(GILT_DK)
      return put(Math.floor((a + 2) * 3.2) & 1 ? GILT_HI : GILT)
    }
    if (z > SEAT_Z - 0.06 || z < e + 0.05) return put(GILT_HI) // the beads along the top and the edge
    return put(gilt(s, z))
  }
}
function benchBoxes(cx) {
  const x0 = cx - BENCH_HW
  const x1 = cx + BENCH_HW
  const y0 = MID_Y - BENCH_HL
  const y1 = MID_Y + BENCH_HL
  const out = []
  // the rails: long ones under the sides, short ones at the ends
  out.push({ x0, x1: x0 + RAIL_T, y0, y1, z0: RAIL_Z0, h: SEAT_Z, c: GILT, top: GILT, paint: railPaint(true, y0, y1 - y0) })
  out.push({ x0: x1 - RAIL_T, x1, y0, y1, z0: RAIL_Z0, h: SEAT_Z, c: GILT, top: GILT, paint: railPaint(true, y0, y1 - y0) })
  out.push({ x0, x1, y0, y1: y0 + RAIL_T, z0: RAIL_Z0, h: SEAT_Z, c: GILT, top: GILT, paint: railPaint(false, x0, x1 - x0) })
  out.push({ x0, x1, y0: y1 - RAIL_T, y1, z0: RAIL_Z0, h: SEAT_Z, c: GILT, top: GILT, paint: railPaint(false, x0, x1 - x0) })
  // the seat: damask sides with a thin gold braid at the foot and a rolled edge, a buttoned crown
  const sides = (xFace, s, z) => {
    if (z < SEAT_Z + 0.05) return put(GILT, 0.95)
    if (z > PAD_Z - 0.06) return put(DAMASK_HI)
    return damask(s, z * 0.8, 0.94)
  }
  const crown = (x, y) => {
    // buttons in a diamond grid, and the creases running between them
    const bx = (x - cx) / 0.42
    const by = (y - MID_Y) / 0.5
    const rx = bx - Math.round(bx)
    const row = Math.round(by)
    const ox = row & 1 ? 0.5 : 0
    const ux = bx + ox - Math.round(bx + ox)
    const uy = by - row
    if (ux * ux + uy * uy * 0.7 < 0.03) return put(BUTTON)
    if (Math.abs(Math.abs(ux) - Math.abs(uy)) < 0.06 && rx * rx < 1) return put(DAMASK_DK, 0.95)
    // a sheen towards the middle, where it is stuffed highest
    const k = 1.08 - 0.12 * Math.min(1, Math.abs(x - cx) / BENCH_HW)
    return damask(x, y, k)
  }
  out.push({ x0, x1, y0, y1, z0: SEAT_Z, h: PAD_Z, c: DAMASK, top: DAMASK, paint: sides, topPaint: crown })
  out.push({ x0: x0 + 0.1, x1: x1 - 0.1, y0: y0 + 0.1, y1: y1 - 0.1, z0: PAD_Z, h: DOME_Z, c: DAMASK_HI, top: DAMASK, paint: () => put(DAMASK_HI, 0.98), topPaint: crown })
  // the legs, each a stack of short pieces, curving out at the knee and in at the ankle
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const lx = cx + sx * (BENCH_HW - LEG_IN)
      const ly = MID_Y + sy * (BENCH_HL - LEG_IN)
      for (const [z0, z1, o, hw] of LEG) {
        const px = lx + sx * o
        const py = ly + sy * o
        const foot = z0 === 0
        out.push({
          x0: px - hw, x1: px + hw, y0: py - hw, y1: py + hw, z0, h: z1, c: GILT, top: GILT_HI,
          paint: (xFace, s, z) => put(foot && z > 0.07 ? GILT_HI : gilt(s * 2, z), xFace === (sx > 0) ? 1 : 0.9),
        })
      }
    }
  }
  return out
}
BOXES.push(...benchBoxes(BENCH_X[0]), ...benchBoxes(BENCH_X[1]))

// Two Greek red-figure kraters, either side of the Last Supper against the back wall, so they are the first
// thing seen coming in: a calyx krater on the left and a bell krater on the right. Black glaze, the figures
// left in the orange of the clay with their folds drawn in dilute glaze, a laurel wreath under the lip and a
// meander under the figures. Each stands on a walnut stand. A krater is round, so it is not a box: each
// pixel marches its ray through the krater (its profile, radius by height, and its two handles) to find
// where it first meets it.
const VASE_X = [MID_X - 9.2, MID_X + 9.2]
const VASE_Y = 1.3
const PED_H = 2.1 // the stand's top, where the krater stands
const GLAZE = [30, 26, 25]
const CLAY = [198, 106, 60]
const CLAY_DK = [122, 60, 34] // dilute glaze: the lines drawn inside the figures, and their hair
const ADDED_WHITE = [228, 216, 192]
/**
 * Each krater: its height h; its profile from the foot (0) up to the lip (1), each point a height and a
 * radius, both parts of h; a handle either side, a loop (its middle out from the axis and up, its radius and
 * thickness, all parts of h) standing upright and taller than wide, or tilted up from flat by `tilt`; the bands, by height: the
 * wreath, the figures and the meander; and the figures, each at an angle round from the front.
 */
const KRATERS = [
  {
    // the calyx krater: a stepped foot, a stem, a bowl, then walls flaring straight up to a wide lip; the
    // handles low on the bowl, turned up
    h: 2.5,
    profile: [[0, 0.2], [0.065, 0.2], [0.085, 0.16], [0.12, 0.14], [0.14, 0.075], [0.24, 0.07], [0.27, 0.12],
      [0.31, 0.2], [0.35, 0.235], [0.6, 0.285], [0.84, 0.33], [0.93, 0.39], [0.98, 0.415], [1, 0.41]],
    handle: { out: 0.32, up: 0.43, r: 0.1, t: 0.028, tilt: null },
    wreath: [0.86, 0.965],
    frieze: [0.375, 0.85],
    meander: [0.3, 0.365],
    clayFoot: false,
    // a youth, a woman with a staff, a woman in added white, a woman holding up a dish, a youth
    figures: [
      { a: -1.15, kind: 'nude', side: 1, arm: 'up' },
      { a: -0.55, kind: 'robe', side: 1, arm: 'out' },
      { a: 0.05, kind: 'robe', side: -1, arm: 'out', white: true },
      { a: 0.62, kind: 'robe', side: -1, arm: 'up' },
      { a: 1.2, kind: 'nude', side: -1, arm: 'out' },
    ],
  },
  {
    // the bell krater: a ring foot left in the clay, a short stem, a deep bowl opening like a bell; the handles
    // high up under the wreath, lying out and turned up
    h: 2.3,
    profile: [[0, 0.21], [0.06, 0.21], [0.075, 0.15], [0.11, 0.12], [0.15, 0.17], [0.24, 0.29], [0.36, 0.37],
      [0.52, 0.405], [0.72, 0.41], [0.86, 0.415], [0.95, 0.44], [1, 0.45]],
    handle: { out: 0.47, up: 0.8, r: 0.07, t: 0.026, tilt: 0.6 },
    wreath: [0.86, 0.95],
    frieze: [0.33, 0.85],
    meander: [0.265, 0.325],
    clayFoot: true,
    // a winged Victory and a youth on a rearing horse
    figures: [
      { a: -0.62, kind: 'robe', side: 1, arm: 'up', wings: true },
      { a: 0.22, kind: 'horse', side: 1 },
    ],
  },
]
/** the krater's radius at height u (0 to 1), from its profile */
function profileR(K, u) {
  const P = K.profile
  if (u <= 0) return P[0][1] * K.h
  for (let i = 1; i < P.length; i++) {
    if (u <= P[i][0]) {
      const f = (u - P[i - 1][0]) / (P[i][0] - P[i - 1][0])
      const s = (1 - Math.cos(f * Math.PI)) / 2 // eased, so the curve has no corners
      return (P[i - 1][1] + (P[i][1] - P[i - 1][1]) * s) * K.h
    }
  }
  return P[P.length - 1][1] * K.h
}

// Drawing them is the dearest thing in the room, so what can be is worked out once: the radius at each
// height and how it slopes (for the light); a bound round each handle, so only rays that pass near one look
// for it; the light, which falls on each from where it stands; and, as each bit of it is first seen, its
// colour, kept by height and angle round (K.tex, an index into KPAL, 0 not yet worked out).
const LUT_N = 1024
const TEX_U = 640 // the colours kept: heights …
const TEX_A = 1280 // … by angles round
const WHITE_FOLD = [176, 160, 132] // a fold on a figure in added white
const KPAL = [GLAZE, CLAY, CLAY_DK, ADDED_WHITE, WHITE_FOLD]
KRATERS.forEach((K, i) => {
  const hd = K.handle
  K.lut = new Float32Array(LUT_N + 2)
  K.slope = new Float32Array(LUT_N + 1)
  for (let j = 0; j <= LUT_N + 1; j++) K.lut[j] = profileR(K, Math.min(1, j / LUT_N))
  for (let j = 0; j <= LUT_N; j++) {
    const u = j / LUT_N
    K.slope[j] = (profileR(K, Math.min(1, u + 0.01)) - profileR(K, Math.max(0, u - 0.01))) / 0.02 / K.h
  }
  K.rMax = Math.max(...K.profile.map((p) => p[1])) * K.h
  K.hx = hd.out * K.h // each handle's middle: out from the axis …
  K.hzc = hd.up * K.h // … and up from the foot
  K.hR = hd.r * K.h
  K.hT = hd.t * K.h
  K.tc = hd.tilt === null ? 1 : Math.cos(hd.tilt)
  K.ts = hd.tilt === null ? 0 : Math.sin(hd.tilt)
  K.hb = (hd.r + 2 * hd.t) * K.h // how far across a handle reaches from its middle …
  K.hz = (hd.tilt === null ? (hd.r + hd.t) / 0.72 : hd.r + 2 * hd.t) * K.h // … and up or down
  // the light from the skylight, high over the middle of the room
  const lx = (MID_X - VASE_X[i]) * 0.05
  const ll = Math.hypot(lx, 0.55, 1)
  K.L = [lx / ll, 0.55 / ll, 1 / ll]
  K.tex = null
})
/** the krater's radius at height u (0 to 1) */
function kraterR(K, u) {
  if (u <= 0) return K.lut[0]
  if (u >= 1) return K.lut[LUT_N]
  const f = u * LUT_N
  const i = f | 0
  return K.lut[i] + (K.lut[i + 1] - K.lut[i]) * (f - i)
}
/** whether (x, y) at height u is inside the krater's body */
function inBody(K, x, y, u) {
  if (u < 0 || u > 1) return false
  const r = kraterR(K, u)
  return x * x + y * y <= r * r
}
/** how far (x, y, z) is from the core of the nearer handle, less its thickness (≤ 0 inside it); z up from the foot */
function handleGap(K, x, y, z) {
  const ax = Math.abs(x) - K.hx
  const az = z - K.hzc
  if (K.handle.tilt === null) return Math.hypot(Math.hypot(ax, az * 0.72) - K.hR, y) - K.hT
  // a loop lying out from the side, tipped up by tilt
  const p1 = ax * K.tc + az * K.ts
  const pn = -ax * K.ts + az * K.tc
  return Math.hypot(Math.hypot(p1, y) - K.hR, pn) - K.hT
}
/** the krater's colour at height u and angle a round it (0 facing the room), from K.tex or worked out now */
function kraterAt(K, u, a) {
  if (!K.tex) K.tex = new Uint8Array(TEX_U * TEX_A)
  const iu = u <= 0 ? 0 : u >= 1 ? TEX_U - 1 : (u * TEX_U) | 0
  const fa = (a + Math.PI) * (TEX_A / (2 * Math.PI))
  const ia = fa <= 0 ? 0 : fa >= TEX_A ? TEX_A - 1 : fa | 0
  const o = iu * TEX_A + ia
  let ci = K.tex[o]
  if (!ci) {
    const uu = (iu + 0.5) / TEX_U
    const aa = ((ia + 0.5) * 2 * Math.PI) / TEX_A - Math.PI
    ci = KPAL.indexOf(kraterColour(K, uu, aa, kraterR(K, uu))) + 1 || 1
    K.tex[o] = ci
  }
  return KPAL[ci - 1]
}
// a ray's stretches near the kraters (span sets S0 and S1), and the samples along them
let S0 = 0
let S1 = 0
/** where the ray from (ox, oy) along (dx, dy) passes within r of (cx, 0): sets S0 and S1; false if it does not, or behind */
function span(ox, oy, dx, dy, cx, r) {
  const qx = ox - cx
  const a2 = dx * dx + dy * dy
  const b = qx * dx + oy * dy
  const disc = b * b - a2 * (qx * qx + oy * oy - r * r)
  if (disc <= 0) return false
  const sq = Math.sqrt(disc)
  S0 = (-b - sq) / a2
  S1 = (-b + sq) / a2
  return S1 > 0.1
}
const BODY_STEPS = 40 // fine enough not to step over the rim of the lip
const HANDLE_STEPS = 14 // a handle is thin, but the stretch near it short
const bodyT = new Float64Array(BODY_STEPS + 1) // each sample's depth …
const bodyD = new Float64Array(BODY_STEPS + 1) // … and how far it is from the axis, squared
const handleT0 = new Float64Array(2)
const handleT1 = new Float64Array(2)
/** how near (px, pz) is to the segment from (ax, az) to (bx, bz) */
function segD(px, pz, ax, az, bx, bz) {
  const vx = bx - ax
  const vz = bz - az
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz), 0, 1)
  return Math.hypot(px - ax - vx * t, pz - az - vz * t)
}
const inEll = (px, pz, cx, cz, rx, rz) => ((px - cx) / rx) ** 2 + ((pz - cz) / rz) ** 2 <= 1
/**
 * a figure in the frieze, s across from its middle and z up from its feet, H its height: a colour, or null
 * where the black shows through
 */
function vaseFigure(f, s, z, H) {
  const side = f.side
  if (f.kind === 'horse') {
    // the horse rearing, the youth on its back in a short tunic, his cloak flying
    const q = (x, zz) => [side * x * H, zz * H]
    const near = (a, b, w) => segD(s, z, ...q(...a), ...q(...b)) < w * H
    // the rider first, so his outline shows on the horse in dilute glaze
    if (inEll(s, z, ...q(0.07, 0.93), 0.045 * H, 0.05 * H)) return z > 0.95 * H ? CLAY_DK : CLAY
    if (near([0.03, 0.62], [0.06, 0.86], 0.05)) return near([0.03, 0.62], [0.06, 0.86], 0.035) ? CLAY : CLAY_DK
    if (near([0.06, 0.8], [0.22, 0.74], 0.022)) return CLAY // his arm, reaching forward
    if (near([0.03, 0.62], [0.13, 0.42], 0.03)) return near([0.03, 0.62], [0.13, 0.42], 0.018) ? CLAY : CLAY_DK
    if (near([0.04, 0.84], [-0.16, 0.7], 0.035)) return CLAY // the cloak
    // the horse
    if (inEll(s, z, ...q(0, 0.5), 0.3 * H, 0.13 * H)) return Math.abs(z - 0.42 * H) < 0.008 * H ? CLAY_DK : CLAY
    if (near([0.22, 0.55], [0.36, 0.8], 0.06)) return CLAY // the neck
    if (inEll(s, z, ...q(0.42, 0.81), 0.09 * H, 0.05 * H) || near([0.42, 0.8], [0.5, 0.71], 0.035)) return CLAY
    for (const [a, b, c] of [
      [[0.22, 0.45], [0.34, 0.31], [0.3, 0.2]], // the forelegs, raised
      [[0.17, 0.43], [0.26, 0.28], [0.27, 0.14]],
      [[-0.2, 0.43], [-0.22, 0.24], [-0.25, 0.04]], // the hind legs, on the ground
      [[-0.25, 0.46], [-0.3, 0.25], [-0.34, 0.06]],
    ]) {
      if (near(a, b, 0.03) || near(b, c, 0.022)) return CLAY
    }
    if (near([-0.3, 0.56], [-0.42, 0.33], 0.025)) return CLAY // the tail
    return null
  }
  const hr = H * 0.075 // the head
  const hz = H - hr
  if (inEll(s, z, side * hr * 0.1, hz, hr, hr)) return z > hz + hr * 0.15 || s * side < -hr * 0.3 ? CLAY_DK : CLAY
  const sh = H * 0.78 // the shoulders
  if (z > sh && z < hz - hr * 0.7 && Math.abs(s) < hr * 0.42) return CLAY
  const body = f.white ? ADDED_WHITE : CLAY
  // the arm, raised (holding up a dish) or held out
  const shx = side * H * 0.12
  const hand = f.arm === 'up' ? [side * H * 0.27, sh + H * 0.17] : [side * H * 0.33, sh - H * 0.1]
  if (segD(s, z, shx, sh - H * 0.02, hand[0], hand[1]) < H * 0.032) return CLAY
  if (f.arm === 'up' && !f.wings && inEll(s, z, hand[0], hand[1] + H * 0.03, H * 0.08, H * 0.022)) return CLAY // the dish
  if (f.wings && inEll(s, z, -side * H * 0.2, H * 0.68, H * 0.13, H * 0.26)) {
    // a wing behind her, its feathers in lines
    return Math.abs(((z / (H * 0.06)) % 1) - 0.5) < 0.12 ? CLAY_DK : CLAY
  }
  if (z < 0 || z > sh) return null
  if (f.kind === 'nude') {
    // a youth: shoulders, a waist, two legs, a cloak over one arm; the lines of his body in dilute glaze
    const t = z / sh
    const half = H * (t > 0.55 ? 0.08 + 0.06 * (t - 0.55) : 0.07)
    if (t < 0.55 && Math.abs(s) < H * 0.022) return null // between the legs
    if (Math.abs(s) > half) return null
    if (Math.abs(z - sh * 0.56) < H * 0.008 || (t > 0.62 && Math.abs(s) < H * 0.006)) return CLAY_DK
    return body
  }
  // a woman in a long chiton and a mantle: wider at the hem, folds down it in dilute glaze
  const t = z / sh
  const half = H * (0.15 - 0.045 * t)
  if (Math.abs(s) > half) return null
  const fold = Math.abs((((s / (H * 0.05)) % 1) + 1) % 1 - 0.5) < 0.1 && t < 0.86
  if (Math.abs(z - sh * 0.62) < H * 0.012 && Math.abs(s) < half * 0.9) return CLAY_DK // the mantle's edge
  return fold ? (f.white ? WHITE_FOLD : CLAY_DK) : body
}
/** the krater's colour at height u, angle a round it (0 facing the room) and radius r there, before light */
function kraterColour(K, u, a, r) {
  const z = u * K.h
  const s = a * r // along the surface round from the front
  const [w0, w1] = K.wreath
  const [f0, f1] = K.frieze
  const [m0, m1] = K.meander
  if (u > 0.985) return GLAZE // the lip
  if (u > w1 && u < w1 + 0.012) return CLAY // a line under it
  if (u >= w0 && u <= w1) {
    // a laurel wreath, its leaves in the clay on the black, in pairs along a stem
    const v = (u - w0) / (w1 - w0)
    const P = 0.2
    const i = Math.floor(s / P)
    const l = s / P - i - 0.5
    if (Math.abs(v - 0.5) < 0.05) return CLAY
    if (inEll(l, v, 0.05, 0.74 + l * 0.18, 0.42, 0.17)) return CLAY
    const l2 = l + (l < 0 ? 0.5 : -0.5)
    if (inEll(l2, v, 0.05, 0.26 - l2 * 0.18, 0.42, 0.17)) return CLAY
    return GLAZE
  }
  if (u > w0 - 0.012 && u < w0) return CLAY
  if (u >= m0 && u <= m1) {
    // the meander: a key in black on the clay, a square of checks after every second one
    const v = (u - m0) / (m1 - m0)
    if (v < 0.1 || v > 0.9) return GLAZE
    const cell = ((m1 - m0) * K.h * 0.8) / 5
    const col = Math.floor(s / cell)
    const row = Math.floor(((v - 0.1) / 0.8) * 5)
    const unit = Math.floor(col / 6)
    const c = ((col % 6) + 6) % 6
    if (((unit % 3) + 3) % 3 === 2) return c === 5 || (((c >> 1) + (row >> 1)) & 1) === 1 ? CLAY : GLAZE
    return MEANDER[row][c] === '#' ? GLAZE : CLAY
  }
  if (u >= f0 && u <= f1) {
    // the figures, each at its angle, as tall as the frieze
    const zH = (f1 - f0) * K.h
    const H = zH * 0.88
    const z0 = f0 * K.h + zH * 0.05
    for (const f of K.figures) {
      const c = vaseFigure(f, (a - f.a) * r, z - z0, H)
      if (c) return c
    }
    // a ground line under them
    return z - f0 * K.h < zH * 0.025 && Math.abs(a) < 1.7 ? CLAY : GLAZE
  }
  if (K.clayFoot && u < 0.06) return CLAY
  if ((u > 0.065 && u < 0.075) || u < 0.01) return CLAY // lines round the foot
  return GLAZE
}
// the meander's key, five rows a repeat of six columns
const MEANDER = ['#####.', '#...#.', '#.#.#.', '#.#...', '#.####']

// The stands: walnut, a plinth, a shaft with a sunk panel on each face, a moulding and a top a little wider
const WOOD = [118, 76, 42]
const WOOD_DK = [78, 48, 26]
const WOOD_HI = [154, 104, 62]
function standBoxes(cx) {
  // the grain runs up the wood, wandering a little
  const grain = (s, z, k = 1) => {
    const v = Math.sin(s * 26 + Math.sin(z * 1.3 + s * 4) * 0.9 + Math.sin(s * 7) * 1.6)
    return put(v > 0.9 ? WOOD_HI : v < -0.93 ? WOOD_DK : WOOD, k)
  }
  const shaft = (xFace, s, z) => {
    const e = Math.abs(s - (xFace ? VASE_Y : cx))
    // the panel's edges: in shade along the top and the far side, lit along the foot
    if (e < 0.46 && z > 0.48 && z < 1.68) {
      if (e > 0.41) return put(WOOD_DK)
      if (z > 1.63) return put(WOOD_DK)
      if (z < 0.53) return put(WOOD_HI)
      return grain(s, z, 0.94)
    }
    return grain(s, z)
  }
  const edge = (lit) => (xFace, s, z) => (lit(z) ? put(WOOD_HI) : grain(s, z, 0.9))
  const box = (hw, z0, h, paint) => ({
    x0: cx - hw, x1: cx + hw, y0: VASE_Y - hw, y1: VASE_Y + hw, z0, h, c: WOOD, top: WOOD, paint,
    topPaint: (x, y) => grain(x * 0.4 + y, x * 2, 1.04),
  })
  return [
    box(0.82, 0, 0.24, edge((z) => z > 0.19)), // the plinth, its top edge catching the light
    box(0.6, 0.24, 1.86, shaft),
    box(0.72, 1.86, 1.98, edge((z) => z > 1.94)), // the moulding under the top
    box(0.8, 1.98, PED_H, edge((z) => z > PED_H - 0.03)),
  ]
}
BOXES.push(...standBoxes(VASE_X[0]), ...standBoxes(VASE_X[1]))

// what the man walks round
const SOLID = [
  ...BENCH_X.map((cx) => ({ x0: cx - BENCH_HW, x1: cx + BENCH_HW, y0: MID_Y - BENCH_HL, y1: MID_Y + BENCH_HL })),
  ...VASE_X.map((cx) => ({ x0: cx - 0.82, x1: cx + 0.82, y0: VASE_Y - 0.82, y1: VASE_Y + 0.82 })),
]
/** how much light reaches the floor at (x, y): a soft shadow under and round the seats */
function floorShade(x, y) {
  let k = 1
  for (const r of SOLID) {
    const ex = Math.max(r.x0 - x, 0, x - r.x1)
    const ey = Math.max(r.y0 - y, 0, y - r.y1)
    const d = Math.hypot(ex, ey)
    if (d < 0.7) k = Math.min(k, 0.62 + 0.38 * (d / 0.7))
  }
  return k
}

function hash(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

export function createMuseumRoom() {
  let hung = []
  const me = { x: RW / 2, y: RD - 2, yaw: 0 }
  // the colour being worked out, and the light of this frame
  let R = 0, G = 0, B = 0
  let dark = 0
  let skyC = [200, 222, 240]
  let zb = new Float32Array(0)

  /** hang the paintings: laid out at once from their sizes, each canvas filled in when its picture comes */
  function paint() {
    if (hung.length) return
    hung = HANG.map((h) => {
      const d = PAINTINGS.find((q) => q.id === h.id)
      const k = h.w / d.wall[0]
      const ht = d.wall[1] * k
      return { ...h, p: null, k, ht, u0: h.u - h.w / 2, top: h.z + ht, arch: !!d.arch }
    })
    for (const h of hung) {
      loadWallPainting(h.id).then((p) => {
        if (!p) return
        h.k = h.w / p.w
        h.ht = p.h * h.k
        h.top = h.z + h.ht
        h.arch = !!p.mask
        h.p = p
      })
    }
  }
  // fetched a little after the game starts, so they are on the walls before he first walks in
  if (typeof window !== 'undefined') window.setTimeout(paint, 2000)

  /** come in by the door, facing into the room */
  function enter() {
    paint()
    me.x = DOOR_U
    me.y = RD - 1.6
    me.yaw = 0
    nearArt = null
  }

  let nearArt = null // the painting he stands before, looking at it: its id
  /** the painting he is before and looking at, if any (keeping the one open while he is near enough still) */
  function lookingAt() {
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    let best = null
    let bestOff = Infinity
    for (const h of hung) {
      const keep = h.id === nearArt ? ART_KEEP : 0
      const [wx, wy] = WALL_OUT[h.wall]
      const face = fx * wx + fy * wy
      if (face < ART_FACE - keep * 0.15) continue
      const dist = h.wall === 0 ? me.y : h.wall === 1 ? RW - me.x : h.wall === 2 ? RD - me.y : me.x
      if (dist > ART_NEAR + keep) continue
      // where his gaze meets the wall, and how far that is past the painting's sides
      const t = dist / face
      const off = Math.abs(wallU(h.wall, me.x + fx * t, me.y + fy * t) - h.u) - h.w / 2
      if (off > ART_SLACK + keep || off >= bestOff) continue
      best = h.id
      bestOff = off
    }
    return best
  }

  /** walk: turn and move from -1 to 1. True when the man has walked out through the door. */
  function step(dt, turn, move, side = 0) {
    me.yaw += turn * TURN * dt
    nearArt = hung.length ? lookingAt() : null
    if (move === 0 && side === 0) return false
    const sn = Math.sin(me.yaw)
    const cs = Math.cos(me.yaw)
    const k = (WALK * dt) / Math.max(1, Math.hypot(move, side))
    const nx = me.x + (sn * move + cs * side) * k
    const ny = me.y + (-cs * move + sn * side) * k
    if (ny > RD - BODY && Math.abs(nx - DOOR_U) < DOOR_HW - 0.2) return true
    const inBlock = (x, y) => SOLID.some((b) => x > b.x0 - BODY && x < b.x1 + BODY && y > b.y0 - BODY && y < b.y1 + BODY)
    const cx = clamp(nx, BODY, RW - BODY)
    const cy = clamp(ny, BODY, RD - BODY)
    // slide along what is in the way
    if (!inBlock(cx, cy)) { me.x = cx; me.y = cy } else if (!inBlock(cx, me.y)) me.x = cx
    else if (!inBlock(me.x, cy)) me.y = cy
    return false
  }

  // ── colours of the room's surfaces: each sets R, G, B

  function set(c, k = 1) {
    R = c[0] * k
    G = c[1] * k
    B = c[2] * k
  }

  function floorAt(x, y, dist) {
    // a herringbone of oak: cells of 0.4 on the diagonal, planks two cells long, turning at each step
    const s = 0.4
    const u = (x + y) * 0.7071 / s
    const v = (x - y) * 0.7071 / s
    const i = Math.floor(u)
    const j = Math.floor(v)
    const fx = u - i
    const fy = v - j
    const d = (((i - j) % 4) + 4) % 4
    let ai, aj, edge
    if (d < 2) { ai = i - d; aj = j; edge = fy < 0.12 || (d === 0 && fx < 0.1) }
    else { ai = i; aj = d === 2 ? j - 1 : j; edge = fx < 0.12 || (d === 3 && fy < 0.1) }
    const h = hash(ai * 2 + (d < 2 ? 0 : 1), aj)
    let r = 196 + (h - 0.5) * 34
    let g = 150 + (h - 0.5) * 28
    let b = 92 + (h - 0.5) * 20
    if (edge) { r -= 44; g -= 38; b -= 28 }
    // far off the grain is too fine to see: it goes to the floor's own colour
    const t = clamp((dist - 9) / 12, 0, 1)
    R = r + (194 - r) * t
    G = g + (148 - g) * t
    B = b + (90 - b) * t
    // a little brighter under the skylight
    const k = 1.06 - Math.min(0.16, Math.hypot(x - RW / 2, y - RD / 2) * 0.01)
    R *= k; G *= k; B *= k
  }

  function ceilingAt(x, y) {
    const edge = Math.min(x, y, RW - x, RD - y)
    if (edge < 1.2) {
      // the cove over the frieze: cream, picked out in gold
      set(edge < 0.25 || (edge > 1.0 && edge < 1.2) ? [176, 140, 72] : [222, 212, 186])
      return
    }
    const sx = x - RW / 2
    const sy = y - RD / 2
    if (Math.abs(sx) < 10 && Math.abs(sy) < 8) {
      if (Math.abs(sx) > 9.5 || Math.abs(sy) > 7.5) { set([150, 118, 66]); return }
      const mull = Math.abs(sx / 1.4 - Math.round(sx / 1.4)) < 0.07 || Math.abs(sy / 1.4 - Math.round(sy / 1.4)) < 0.07
      const day = [226, 234, 238]
      const night = [34, 44, 74]
      const g = [day[0] + (night[0] - day[0]) * dark, day[1] + (night[1] - day[1]) * dark, day[2] + (night[2] - day[2]) * dark]
      set(mull ? [140, 146, 152] : g, mull ? 1 - dark * 0.6 : 1)
      return
    }
    // coffers round the skylight, each with a gilt rosette
    const cx = x / 2.4 - Math.floor(x / 2.4)
    const cy = y / 2.4 - Math.floor(y / 2.4)
    if (cx < 0.1 || cy < 0.1) set([200, 186, 154])
    else if (Math.hypot(cx - 0.55, cy - 0.55) < 0.14) set([206, 168, 90])
    else set([234, 224, 198], cx < 0.2 || cy < 0.2 ? 0.9 : 1)
  }

  function wallAt(w, u, z, px) {
    // the door, and the medallion over it
    if (w === 2) {
      const du = Math.abs(u - DOOR_U)
      if (du < DOOR_HW && z < DOOR_H) {
        // the day outside: sky over the trees, the paved forecourt below
        if (z > 3.3) { set(skyC, 1); return }
        if (z > 2.4) { set([110, 140, 92], 1 - dark * 0.8); return }
        set([200, 192, 172], 1 - dark * 0.75)
        return
      }
      if (du < DOOR_HW + 0.6 && z < DOOR_H + 0.6) {
        set(du < DOOR_HW + 0.1 && z < DOOR_H + 0.1 ? [176, 140, 70] : [44, 34, 30])
        return
      }
      if (du < DOOR_HW + 1.0 && z >= DOOR_H + 0.6 && z < DOOR_H + 1.4) {
        set(z > DOOR_H + 1.28 ? [176, 140, 70] : [36, 28, 26])
        return
      }
      const mz = DOOR_H + 2.5
      const dm = Math.hypot(u - DOOR_U, z - mz)
      if (dm < 0.85) {
        if (dm > 0.66) set([30, 26, 26])
        else if (((u - DOOR_U) / 0.28) ** 2 + ((z - mz - 0.12) / 0.34) ** 2 <= 1 || (z < mz - 0.2 && z > mz - 0.55 && du < 0.45)) set([226, 224, 218])
        else set([60, 64, 72])
        return
      }
    }
    // the paintings, their frames, wires and cards
    for (const h of hung) {
      if (h.wall !== w || u < h.u0 - FRAME - 1 || u > h.u0 + h.w + FRAME + 1.2) continue
      const r = h.u0 + h.w
      // the wire it hangs from
      if (z > h.top + FRAME && z < 12) {
        const wires = h.arch ? [h.u] : [h.u0 + 0.35, r - 0.35]
        for (const wu of wires) if (Math.abs(u - wu) < Math.max(0.03, px * 0.55)) { set([66, 40, 34]); return }
      }
      // its card
      if (u > r + 0.5 && u < r + 1.0 && z > 3.0 && z < 3.35) { set([232, 226, 210]); return }
      // the canvas
      if (u >= h.u0 && u < r && z >= h.z && z < h.top) {
        if (!h.p) {
          const zc = h.top - h.w / 2
          if (!h.arch || z <= zc || Math.hypot(u - h.u, z - zc) < h.w / 2) { set(UNHUNG); return }
        } else {
          const ix = Math.floor((u - h.u0) / h.k)
          const iy = Math.floor((h.top - z) / h.k)
          const o = iy * h.p.w + ix
          if (!h.arch || h.p.mask[o]) {
            const c = h.p.px[o]
            R = c & 255
            G = (c >> 8) & 255
            B = (c >> 16) & 255
            return
          }
        }
      }
      // the frame: how far out from the canvas, round the arch where there is one
      let d = Math.max(h.u0 - u, u - r, h.z - z, z - h.top)
      const zc = h.top - h.w / 2
      if (h.arch && z > zc) d = Math.max(h.u0 - u, u - r, h.z - z, Math.hypot(u - h.u, z - zc) - h.w / 2)
      if (d > 0 && d <= FRAME) {
        const t = d / FRAME
        if (t > 0.82) set([150, 112, 48]) // the outer edge, a deeper gold
        else if (t < 0.15) set([70, 52, 28])
        else if (t > 0.4 && t < 0.55) set([226, 190, 104])
        else set([184, 144, 64])
        return
      }
    }
    // the wall: a dark dado, the red cloth, a black band, gilt dentils, a cream frieze
    if (z < 2.3) {
      if (z < 0.3) set([24, 20, 20])
      else if (z >= 2.0) set([74, 58, 46])
      else set(u / 3 - Math.floor(u / 3) < 0.03 ? [60, 50, 46] : [38, 32, 32])
      return
    }
    if (z < 12) {
      const seam = Math.abs(u / 2.4 - Math.round(u / 2.4)) * 2.4 < Math.max(0.03, px * 0.5)
      set(seam ? [166, 60, 44] : [186, 72, 52], z > 9.5 ? 1 - (z - 9.5) * 0.05 : 1)
      return
    }
    if (z < 12.35) { set([26, 22, 22]); return }
    if (z < 12.8) { set(u / 0.4 - Math.floor(u / 0.4) < 0.55 ? [176, 140, 66] : [60, 46, 30]); return }
    if (z > 13.88) { set([176, 140, 72]); return }
    const hh = hash(Math.floor(u * 5), Math.floor(z * 5))
    set(hh < 0.3 ? [246, 240, 222] : hh > 0.85 ? [176, 160, 124] : [226, 216, 190])
  }

  /** draw the room into the frame (packed 0xAABBGGRR, W by H); night from 0 (day) to 1 */
  function render(fb, W, H, night) {
    paint()
    dark = clamp(night, 0, 1)
    skyC = [200 + (24 - 200) * dark, 222 + (34 - 222) * dark, 240 + (70 - 240) * dark]
    if (zb.length !== W * H) zb = new Float32Array(W * H)
    const focal = Math.max(W, H * 0.75) / 2 / Math.tan(0.62)
    const cy = H * 0.54
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    const plane = W / 2 / focal
    const rx = Math.cos(me.yaw) * plane
    const ry = Math.sin(me.yaw) * plane
    // the lamps at night: a little dimmer and warmer
    const lr = 1 - dark * 0.12
    const lg = 1 - dark * 0.18
    const lb = 1 - dark * 0.3
    for (let col = 0; col < W; col++) {
      const cam = (2 * (col + 0.5)) / W - 1
      const dx = fx + rx * cam
      const dy = fy + ry * cam
      // the wall this column's ray meets, and how far
      let t = 1e9
      let w = 0
      if (dx > 1e-6) { t = (RW - me.x) / dx; w = 1 } else if (dx < -1e-6) { t = -me.x / dx; w = 3 }
      if (dy > 1e-6) { const ty = (RD - me.y) / dy; if (ty < t) { t = ty; w = 2 } } else if (dy < -1e-6) { const ty = -me.y / dy; if (ty < t) { t = ty; w = 0 } }
      const hx = me.x + dx * t
      const hy = me.y + dy * t
      const u = w === 0 ? hx : w === 1 ? hy : w === 2 ? RW - hx : RD - hy
      const top = cy - ((CEIL - EYE) * focal) / t
      const bot = cy + (EYE * focal) / t
      const px = t / focal
      const fade = 1 - Math.min(0.22, t * 0.007)
      for (let row = 0; row < H; row++) {
        let d
        let k = fade
        if (row < top) {
          d = ((CEIL - EYE) * focal) / (cy - row - 0.5)
          ceilingAt(me.x + dx * d, me.y + dy * d)
          k = 1 - Math.min(0.22, d * 0.007)
        } else if (row >= bot) {
          d = (EYE * focal) / (row + 0.5 - cy)
          const gx = me.x + dx * d
          const gy = me.y + dy * d
          floorAt(gx, gy, d)
          k = (1 - Math.min(0.22, d * 0.007)) * floorShade(gx, gy)
        } else {
          d = t
          wallAt(w, u, EYE + ((cy - row - 0.5) * t) / focal, px)
          k *= WALL_LIGHT[w]
        }
        const o = row * W + col
        zb[o] = d
        fb[o] = (255 << 24 | (clamp(B * k * lb, 0, 255) << 16) | (clamp(G * k * lg, 0, 255) << 8) | clamp(R * k * lr, 0, 255)) >>> 0
      }
      // the benches and the vases' columns
      for (const b of BOXES) {
        let tn = -1e9, tf = 1e9, xFace = false
        if (Math.abs(dx) < 1e-9) { if (me.x < b.x0 || me.x > b.x1) continue } else {
          const a1 = (b.x0 - me.x) / dx
          const a2 = (b.x1 - me.x) / dx
          tn = Math.min(a1, a2); tf = Math.max(a1, a2); xFace = true
        }
        if (Math.abs(dy) < 1e-9) { if (me.y < b.y0 || me.y > b.y1) continue } else {
          const a1 = (b.y0 - me.y) / dy
          const a2 = (b.y1 - me.y) / dy
          const n = Math.min(a1, a2)
          if (n > tn) { tn = n; xFace = false }
          tf = Math.min(tf, Math.max(a1, a2))
        }
        if (tn >= tf || tf <= 0.05 || tn <= 0.05) continue
        const shade = (xFace ? 0.8 : 0.92) * (1 - Math.min(0.22, tn * 0.007))
        // the side it shows
        const rTop = Math.max(0, Math.ceil(cy - ((b.h - EYE) * focal) / tn - 0.5))
        const rBot = Math.min(H, Math.ceil(cy + ((EYE - (b.z0 || 0)) * focal) / tn - 0.5))
        const along = xFace ? me.y + dy * tn : me.x + dx * tn
        for (let row = rTop; row < rBot; row++) {
          const o = row * W + col
          if (zb[o] <= tn) continue
          const z = EYE + ((cy - row - 0.5) * tn) / focal
          let c = b.c
          if (b.paint) {
            c = b.paint(xFace, along, z)
            if (!c) continue
          }
          zb[o] = tn
          fb[o] = (255 << 24 | (clamp(c[2] * shade * lb, 0, 255) << 16) | (clamp(c[1] * shade * lg, 0, 255) << 8) | clamp(c[0] * shade * lr, 0, 255)) >>> 0
        }
        // its top, seen from above
        if (EYE > b.h) {
          const e = EYE - b.h
          const r0 = Math.max(0, Math.ceil(cy + (e * focal) / tf - 0.5))
          const r1 = Math.min(H, Math.ceil(cy + (e * focal) / tn - 0.5))
          const k = 1.06 * (1 - Math.min(0.22, tn * 0.007))
          for (let row = r0; row < r1; row++) {
            const tt = (e * focal) / (row + 0.5 - cy)
            const o = row * W + col
            if (tt < tn || tt > tf || zb[o] <= tt) continue
            const c = b.topPaint ? b.topPaint(me.x + dx * tt, me.y + dy * tt) : b.top
            zb[o] = tt
            fb[o] = (255 << 24 | (clamp(c[2] * k * lb, 0, 255) << 16) | (clamp(c[1] * k * lg, 0, 255) << 8) | clamp(c[0] * k * lr, 0, 255)) >>> 0
          }
        }
      }
      // the kraters: the stretches of this column's ray that pass near the body or a handle are sampled once,
      // then each row looks along them for the first point inside, and closes in on the edge
      for (let vi = 0; vi < VASE_X.length; vi++) {
        const K = KRATERS[vi]
        const ox = me.x - VASE_X[vi]
        const oy = me.y - VASE_Y
        let tA = 1e9
        let tB = -1e9
        const body = span(ox, oy, dx, dy, 0, K.rMax)
        if (body) {
          const t0 = Math.max(0.1, S0)
          const st = (S1 - t0) / BODY_STEPS
          for (let i = 0; i <= BODY_STEPS; i++) {
            const tt = t0 + i * st
            const px = ox + dx * tt
            const py = oy + dy * tt
            bodyT[i] = tt
            bodyD[i] = px * px + py * py
          }
          tA = t0
          tB = S1
        }
        let nh = 0
        for (let side = -1; side <= 1; side += 2) {
          if (!span(ox, oy, dx, dy, side * K.hx, K.hb)) continue
          handleT0[nh] = Math.max(0.1, S0)
          handleT1[nh] = S1
          tA = Math.min(tA, handleT0[nh])
          tB = Math.max(tB, S1)
          nh++
        }
        if (!body && !nh) continue
        const kh = K.h
        const z0 = PED_H
        const z1 = PED_H + kh
        const rA = Math.max(0, Math.floor(cy - ((z1 - EYE) * focal) / (z1 > EYE ? tA : tB)))
        const rB = Math.min(H, Math.ceil(cy - ((z0 - EYE) * focal) / (z0 > EYE ? tB : tA)))
        const fade = 1 - Math.min(0.22, tA * 0.007)
        const zE = EYE - z0 // the eye, up from the krater's foot
        for (let row = rA; row < rB; row++) {
          const o = row * W + col
          const zo = zb[o]
          if (zo <= tA) continue
          const sl = (cy - row - 0.5) / focal // the height the ray gains for each unit of depth
          let hit = 1e9
          let part = 0 // 1 the body, 2 a handle
          if (body) {
            const tTop = sl !== 0 ? (kh - zE) / sl : -1 // where the ray crosses the top of the lip
            for (let i = 0; i <= BODY_STEPS; i++) {
              const tt = bodyT[i]
              if (tt >= zo) break
              let lo = i > 0 ? bodyT[i - 1] : tt
              let hi
              if (i > 0 && tTop > lo && tTop <= tt && inBody(K, ox + dx * tTop, oy + dy * tTop, 1)) {
                // across the top between these two: down onto it, or up out through it, having just clipped the
                // rim, too little for the samples to catch
                if (sl < 0) { hit = tTop; part = 1; break }
                hi = tTop
              } else {
                const u = (zE + sl * tt) / kh
                if (u < 0 || u > 1) continue
                const r = kraterR(K, u)
                if (bodyD[i] > r * r) continue
                hi = tt
              }
              // close in on the edge, so the outline is smooth
              if (i > 0) {
                for (let j = 0; j < 6; j++) {
                  const mid = (lo + hi) / 2
                  if (inBody(K, ox + dx * mid, oy + dy * mid, (zE + sl * mid) / kh)) hi = mid
                  else lo = mid
                }
              }
              hit = hi
              part = 1
              break
            }
          }
          for (let j = 0; j < nh; j++) {
            const t0 = handleT0[j]
            const t1 = handleT1[j]
            if (t0 >= hit || t0 >= zo) continue
            // only where the ray is at the handle's height somewhere along the stretch
            const za = zE + sl * t0
            const zz = zE + sl * t1
            if (Math.max(za, zz) < K.hzc - K.hz || Math.min(za, zz) > K.hzc + K.hz) continue
            const st = (t1 - t0) / HANDLE_STEPS
            for (let i = 0; i <= HANDLE_STEPS; i++) {
              const tt = t0 + i * st
              if (tt >= hit || tt >= zo) break
              if (handleGap(K, ox + dx * tt, oy + dy * tt, zE + sl * tt) > 0) continue
              let hi = tt
              if (i > 0) {
                let lo = tt - st
                for (let q = 0; q < 5; q++) {
                  const mid = (lo + hi) / 2
                  if (handleGap(K, ox + dx * mid, oy + dy * mid, zE + sl * mid) <= 0) hi = mid
                  else lo = mid
                }
              }
              hit = hi
              part = 2
              break
            }
          }
          if (!part || zo <= hit) continue
          const z = zE + sl * hit
          const u = z / kh
          const px = ox + dx * hit
          const py = oy + dy * hit
          let nx, ny, nz
          if (part === 1) {
            // the surface's normal: out from the axis, tipped by how the profile slopes
            const h = Math.hypot(px, py) || 1e-6
            nx = px / h
            ny = py / h
            nz = -K.slope[u <= 0 ? 0 : u >= 1 ? LUT_N : (u * LUT_N + 0.5) | 0]
          } else {
            const e = 0.01
            nx = handleGap(K, px + e, py, z) - handleGap(K, px - e, py, z)
            ny = handleGap(K, px, py + e, z) - handleGap(K, px, py - e, z)
            nz = handleGap(K, px, py, z + e) - handleGap(K, px, py, z - e)
          }
          const nl = Math.hypot(nx, ny, nz) || 1
          nx /= nl; ny /= nl; nz /= nl
          // light from the skylight; the glaze shines where it reflects to the eye
          const lx = K.L[0]
          const ly = K.L[1]
          const lz = K.L[2]
          const diff = Math.max(0, nx * lx + ny * ly + nz * lz)
          const hx = lx - dx
          const hy = ly - dy
          const hz = lz - sl
          const hl = Math.hypot(hx, hy, hz)
          const spec = Math.max(0, (nx * hx + ny * hy + nz * hz) / hl) ** 30
          const c = part === 1 ? kraterAt(K, u, Math.atan2(px, py)) : GLAZE
          const k = (0.42 + 0.68 * diff) * fade
          const g = spec * (c === GLAZE ? 150 : 70)
          zb[o] = hit
          fb[o] = (255 << 24 | (clamp((c[2] * k + g) * lb, 0, 255) << 16) | (clamp((c[1] * k + g) * lg, 0, 255) << 8) | clamp((c[0] * k + g) * lr, 0, 255)) >>> 0
        }
      }
    }
  }

  return {
    enter,
    step,
    render,
    me,
    /** the id of the painting he stands before, looking at it (paintings.ts), or null */
    get nearArt() { return nearArt },
  }
}
