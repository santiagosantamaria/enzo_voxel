import { clamp, frac, hash, hitCell, len, march, noise, smooth, Vox } from './voxels.ts'
import { PHOTO, photograph } from './photos.ts'

// Inside the loggia villa: the salon on the upper floor, seen in first person, after the stuccoed rooms of
// the villas on Lake Como. The wall towards the lake has three deep openings: in the middle a tall French
// window stands open on a balcony, and either side is a casement with arched panes. Rocaille stucco over
// each, panels of pale blue between them, and on the piers two marble consoles on carved brackets with a
// Chinese vase on each, small porcelain figures on one and a pair of white dogs on the other. Two long grey
// sofas face each other, with a pair of buttoned stools between them and the light, and a little oval-backed
// chair stands under each casement. The floor is Venetian terrazzo. The afternoon sun falls in through the
// windows by day; by night there is the chandelier. He can walk out on to the balcony: the garden is below,
// then the lake and the mountains on its far shore. The way out is the door behind him as he comes in.
//
// It has its own renderer, a ray tracer like the crypt's: the room is a box, and a ray that leaves it by an
// opening goes on into the window's recess and then out of doors. The furniture is voxels (voxels.ts).
//
// Room units are the world's: the man is about 5.5 tall. x runs across, y from the lake wall (y = 0) to the
// door wall (y = LD); the balcony is at y < 0. Forward is (sin yaw, −cos yaw), as outside.

const HX = 13 // half the room's width
const LD = 20
const H = 14
const DEEP = 1.6 // how thick the lake wall is
const OW = 2.5 // half the width of an opening in it …
const OZ = 10.3 // … and its height
const SIDE = 8 // the casements are this far either side of the middle …
const SILL = 2.6 // … and start this high
const DW = 1.72 // half the width of the French window …
const DZ = 9.7 // … and its height
const BX = 5 // half the balcony's width …
const BY = -5.6 // … and its outer edge
const RAIL = 2.6 // the top of its balustrade
const DOOR_HW = 1.7
const DOOR_H = 7.4
const DOWN = -8 // the garden, below the balcony's floor
const EYE = 4.4
const BODY = 0.85
const WALK = 9
const TURN = 2.1
// towards the afternoon sun: out of the window, up and a little to the left, for each unit out
const SX = -0.42
const SZ = 0.82

const CREAM = [226, 208, 172]
const CREAM_HI = [246, 234, 206]
const CREAM_DK = [176, 152, 114]
const BLUE = [170, 184, 184]
const STUCCO = [236, 222, 190]
const GOLD = [206, 160, 84]
const GOLD_DK = [138, 98, 46]
const OAK = [122, 78, 48]
const PAINT = [238, 196, 138]
const LEAF = [66, 116, 56]
const LEAF_DK = [40, 80, 44]
const BLOOM = [214, 196, 246]
const CHIPS = [[112, 96, 82], [138, 116, 96], [174, 150, 120], [206, 188, 154], [150, 104, 78], [92, 82, 76], [184, 152, 110]]

// what the voxels are made of
const LEATHER = 1
const LEATHER_DK = 2
const WOOD = 3
const GILT = 4
const STONE = 5
const SLAB = 6
const BUTTON = 7
const PORCELAIN = 8
const VERT = 9
const ROSE = 10
const COBALT = 11
const RUST = 12
const SAGE = 13
const TAPESTRY = 14
const BALUSTER = 15
const GLOBE = 16
const PURPLE = 17
const EBONY = 18
const MAHOGANY = 19
const MAHOGANY_HI = 20
const BRASS = 21
const RECORD = 22 // the record, which turns while it plays, …
const LABEL = 23 // … and the label in the middle of it
const IVORY = 24
const HORNWOOD = 25
const TABLETOP = 26
const VC = [
  null, [150, 144, 128], [106, 100, 90], [110, 72, 44], GOLD, STUCCO, [54, 46, 44], [122, 116, 106], [236, 236, 226],
  [84, 144, 98], [208, 104, 108], [62, 92, 156], [170, 88, 52], [126, 146, 118], [188, 134, 92], [226, 214, 186], [255, 236, 186], [112, 64, 104],
  [44, 34, 34], [112, 46, 32], [150, 72, 46], [176, 146, 92], [34, 32, 38], [182, 52, 44], [232, 222, 196], [132, 56, 38], [104, 58, 38],
]

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

// ── the furniture ──
/** a turned leg at (cx, cy), from the floor to h: how thick it is at z, tapering to the foot */
const legR = (z, h) => (z > h - 0.22 ? 0.17 : z > h - 0.32 ? 0.11 : 0.07 + (0.08 * z) / h)

/** fill, a few layers at a time */
function* pour(V, x0, x1, y0, y1, z0, z1, at) {
  for (let z = z0; z < z1; z += 0.4) { V.fill(x0, x1, y0, y1, z, Math.min(z1, z + 0.4), at); yield }
}

/** a sofa against the side sg: high back and arms, two deep seat cushions, a gilded wooden frame */
function* sofa(sg) {
  const x0 = sg > 0 ? 8.1 : -11.1
  const V = new Vox(1 / 12, x0, x0 + 3, 7.4, 14.2, 0, 3.9)
  const in0 = (x) => (sg > 0 ? x - 8.1 : -8.1 - x) // from its front edge, back
  const at = (x, y, z) => {
    const d = in0(x)
    const s = y - 10.8
    const S = Math.abs(s)
    if (d < 0.02 || d > 2.9 || S > 3.3) return 0
    if (z < 0.95) {
      for (const [ld, ls] of [[0.25, 3.1], [2.6, 3.1], [0.25, 0]]) if (len(d - ld, S - ls) < legR(z, 0.95)) return z > 0.75 ? GILT : WOOD
      return 0
    }
    if (z < 1.2) return Math.abs(z - 1.07) < 0.05 && (d < 0.12 || S > 3.2) ? GILT : WOOD
    const arm = S > 2.85
    const back = d > 2.35 - (z - 1.2) * -0.08
    if (arm || back) {
      const top = 3.75 - (arm && d < 0.5 ? (0.5 - d) * 0.5 : 0)
      if (z > top) return 0
      if (arm && d < 0.1) return S < 2.95 || S > 3.2 || z > top - 0.12 ? LEATHER_DK : LEATHER
      // welts along the edges, and the seams of the back's cushions
      if (z > top - 0.1) return LEATHER_DK
      return back && !arm && Math.abs(frac(s / 2.85) - 0.02) < 0.02 ? LEATHER_DK : LEATHER
    }
    if (z < 2.05) {
      const seam = Math.abs(s) < 0.06
      const puff = 2.0 - 0.1 * ((s < 0 ? s + 1.4 : s - 1.4) / 1.4) ** 2 - (d < 0.18 ? 0.14 : 0)
      return z > puff ? 0 : seam || Math.abs(z - 1.6) < 0.05 ? LEATHER_DK : LEATHER
    }
    return 0
  }
  yield* pour(V, -12, 12, 7, 15, 0, 4, at)
  yield* V.done()
  return V
}

/** an oval stool at (cx, cy) on four turned legs, its top buttoned */
function* stool(cx, cy) {
  const V = new Vox(1 / 12, cx - 1.5, cx + 1.5, cy - 1.2, cy + 1.2, 0, 2.2)
  yield* pour(V, cx - 1.5, cx + 1.5, cy - 1.2, cy + 1.2, 0, 2.2, (x, y, z) => {
    const a = x - cx
    const b = y - cy
    const r = len(a / 1.42, b / 1.08)
    if (z < 1.3) {
      if (len(Math.abs(a) - 0.92, Math.abs(b) - 0.6) < legR(z, 1.3)) return z > 1.0 && z < 1.1 ? GILT : WOOD
      return 0
    }
    if (z < 1.5) return r < 1 ? (r > 0.9 && z > 1.42 ? GILT : WOOD) : 0
    // buttons in diamonds, the leather swelling between them
    const p = frac((a + b) / 0.62) - 0.5
    const q = frac((a - b) / 0.62) - 0.5
    const e = Math.max(Math.abs(p), Math.abs(q))
    const top = 1.5 + 0.5 * Math.sqrt(Math.max(0, 1 - r ** 4)) - (e > 0.4 ? 0.1 : 0)
    if (r > 1 || z > top) return 0
    return e > 0.41 ? (Math.abs(p) > 0.4 && Math.abs(q) > 0.4 ? LEATHER_DK : BUTTON) : LEATHER
  })
  yield
  yield* V.done()
  return V
}

const VASE = [[0, 0.3], [0.12, 0.34], [0.5, 0.4], [1.0, 0.5], [1.3, 0.47], [1.5, 0.3], [1.62, 0.23], [1.85, 0.24], [2.0, 0.34], [2.06, 0.34]]
function profile(p, h) {
  for (let i = 1; i < p.length; i++) if (h < p[i][0]) return p[i - 1][1] + ((h - p[i - 1][0]) / (p[i][0] - p[i - 1][0])) * (p[i][1] - p[i - 1][1])
  return 0
}
/** a console on the pier at x = cx: a dark slab on a carved bracket, a vase on it and a small figure either side */
function* consoleTable(cx, dogs) {
  const V = new Vox(1 / 14, cx - 1.6, cx + 1.6, 0, 1.4, 0.3, 5)
  const T = 2.62
  // the bracket: two scrolled legs drawing in to a point on the wall, a shell between them
  yield* pour(V, cx - 1.6, cx + 1.6, 0, 1.4, 0.3, T - 0.16, (x, y, z) => {
    const A = Math.abs(x - cx)
    const t = (z - 0.45) / (T - 0.6)
    if (t < 0) return len(A, z - 0.5) < 0.16 && y < 0.2 ? STONE : 0
    const at = 0.14 + 1.0 * smooth(clamp(t, 0, 1)) + 0.12 * Math.sin(t * 7)
    const deep = 0.18 + 0.95 * t * t
    if (Math.abs(A - at) < 0.17 && y < deep) return STONE
    // a scroll at each knee, and the shell under the slab
    if (Math.abs(len(A - 0.62, z - 1.32) - 0.17) < 0.07 && y < 0.55) return STONE
    if (z > T - 0.42 && A < 1.36 && y < 1.15) return STONE
    const r = len(A, z - 1.62)
    return r < 0.55 && z > 1.5 && y < 0.62 + 0.09 * Math.cos(Math.atan2(A, z - 1.5) * 9) ? STONE : 0
  })
  yield
  yield* pour(V, cx - 1.6, cx + 1.6, 0, 1.4, T - 0.16, T, (x, y) => (Math.abs(x - cx) < 1.52 && y < 1.3 - 0.25 * ((x - cx) / 1.52) ** 4 ? SLAB : 0))
  yield* pour(V, cx - 0.6, cx + 0.6, 0, 1.4, T, 5, (x, y, z) => {
    const h = z - T
    const r = len(x - cx, y - 0.66)
    if (r > profile(VASE, h)) return 0
    if (h > 1.98 || h < 0.1) return RUST
    if (h > 1.42 && h < 1.5) return RUST
    // sprays of flowers, birds and leaves over the white
    const th = Math.atan2(x - cx, y - 0.66)
    const n = noise(th * 2.6 + 9 + cx, h * 3.2)
    const m = noise(th * 5 + 3, h * 6 + cx)
    if (n > 0.64) return m > 0.62 ? ROSE : m < 0.3 ? COBALT : VERT
    return Math.abs(n - 0.5) < 0.03 ? VERT : PORCELAIN
  })
  yield
  for (const s of [-1, 1]) {
    const fx = cx + s * 1.02
    yield* pour(V, fx - 0.35, fx + 0.35, 0.3, 1.1, T, T + 1.3, (x, y, z) => {
      const h = z - T
      const a = (x - fx) * -s // towards the vase
      const b = y - 0.7
      if (dogs) {
        // a seated dog, its head turned to the room
        if (h < 0.1) return Math.abs(a) < 0.28 && Math.abs(b) < 0.24 ? COBALT : 0
        if (len(a + 0.04, b) < 0.2 - (h - 0.1) * 0.1 && h < 0.62) return PORCELAIN
        if (len(len(a - 0.04, b - 0.04), h - 0.76) < 0.19) return PORCELAIN
        return Math.abs(Math.abs(a - 0.04) - 0.13) < 0.05 && Math.abs(b) < 0.07 && h > 0.85 && h < 1.0 ? RUST : 0
      }
      // a lady in a long robe with a parasol
      if (h < 0.85 && len(a, b) < 0.21 - h * 0.11) return h < 0.4 ? PURPLE : h < 0.5 ? GILT : PORCELAIN
      if (len(len(a, b), h - 0.93) < 0.1) return h > 0.95 ? SLAB : PORCELAIN
      if (len(a + 0.2, b) < 0.04 && h > 0.45 && h < 1.2) return WOOD
      return h > 1.1 && h < 1.24 && len(a + 0.16, b) < 0.25 - (h - 1.1) * 1.4 ? RUST : 0
    })
  }
  yield
  yield* V.done()
  return V
}

/** a chair at x = cx with its back to the wall: an oval of tapestry in a painted frame with a gilt line */
function* chair(cx) {
  const V = new Vox(1 / 14, cx - 0.95, cx + 0.95, 0.15, 1.95, 0, 3.7)
  yield* pour(V, cx - 0.95, cx + 0.95, 0.15, 1.95, 0, 3.7, (x, y, z) => {
    const a = x - cx
    const A = Math.abs(a)
    if (z < 1.35) return len(A - 0.66, Math.abs(y - 1.05) - 0.62) < legR(z, 1.35) * 0.9 ? SAGE : 0
    if (z < 1.62) return A < 0.8 && y > 0.32 && y < 1.82 ? (z > 1.5 ? TAPESTRY : y > 1.75 && z > 1.42 ? GILT : SAGE) : 0
    if (z < 1.74) return A < 0.72 && y > 0.45 && y < 1.74 ? TAPESTRY : 0
    const lean = 0.45 - (z - 1.7) * 0.1
    if (Math.abs(y - lean) > 0.1) return 0
    const r = len(a / 0.8, (z - 2.75) / 0.88)
    if (r > 1) return z < 2.1 && Math.abs(A - 0.5) < 0.07 ? SAGE : 0
    if (r > 0.8) return r < 0.86 ? GILT : SAGE
    const h = len(a, z - 2.75)
    return h < 0.3 ? RUST : noise(a * 4 + 5, z * 4) > 0.62 ? ROSE : h > 0.5 && noise(a * 5, z * 5 + 3) > 0.6 ? VERT : TAPESTRY
  })
  yield
  yield* V.done()
  return V
}

// ── the gramophone ──
// in the corner to the left of the lake wall: a table with a shelf of records, and on it a machine of the
// 1920s, its mahogany horn turned to the room
const GX = -11.1
const GY = 3
const GT = 2.3 // the top of its table …
const GD = GT + 0.86 // … and of its case, where the record lies
const GH = [0.94, 0.34] // the way the horn points, across and down the room …
const GUP = 0.5 // … and how it rises, in radians
const HORN = [[0, 0.11], [0.35, 0.15], [0.9, 0.24], [1.5, 0.4], [2.0, 0.6], [2.35, 0.84], [2.6, 1.14], [2.7, 1.24]]
function* gramStand() {
  const V = new Vox(1 / 14, GX - 1.1, GX + 1.1, GY - 1.1, GY + 1.1, 0, GT)
  yield* pour(V, GX - 1.1, GX + 1.1, GY - 1.1, GY + 1.1, 0, GT, (x, y, z) => {
    const a = Math.abs(x - GX)
    const b = Math.abs(y - GY)
    const m = Math.max(a, b)
    if (z > GT - 0.16) return m < 1.06 ? MAHOGANY : 0
    if (len(a - 0.84, b - 0.84) < legR(z, GT - 0.16) * 1.15) return z > GT - 0.36 ? GILT : MAHOGANY
    if (z > GT - 0.46) return m > 0.8 && m < 0.9 ? MAHOGANY_HI : 0
    if (z > 0.5 && z < 0.62) return m < 0.86 ? MAHOGANY : 0
    // records in their sleeves, stood on the shelf, one or two leaning out
    if (z > 0.62 && z < 1.62 && b < 0.7) {
      const i = Math.floor((y - GY + 0.7) / 0.11)
      const out = hash(i, 5) * 0.16
      if (a > 0.5 + out || z > 1.45 + out * 0.8) return 0
      return [RUST, SAGE, EBONY, TAPESTRY, COBALT, MAHOGANY_HI][(hash(i, 9) * 6) | 0]
    }
    return 0
  })
  yield* V.done()
  return V
}
/** which way the horn's skin faces at (x, y, z), into N: from its curve, as its thin shell is too rough to tell; false off it */
function hornFacing(x, y, z, N) {
  const [hx, hy] = GH
  const cu = Math.cos(GUP)
  const su = Math.sin(GUP)
  const fo = (x - GX) * hx + (y - GY) * hy + 0.7
  const s = -(x - GX) * hy + (y - GY) * hx
  const fz = z - GD - 0.92
  const l = fo * cu + fz * su
  if (l < 0.25 || l > 2.66) return false
  const n = fz * cu - fo * su
  const q = len(n, s)
  const wide = profile(HORN, l)
  if (q > wide + 0.2 || q < wide - 0.25) return false
  const slope = (profile(HORN, Math.min(2.69, l + 0.12)) - profile(HORN, l - 0.12)) / Math.min(0.24, 2.81 - l)
  // each petal bows a little between its seams
  const th = Math.atan2(n, s) / (Math.PI / 5)
  const bow = (th - Math.round(th)) * 0.7
  const side = q < wide - 0.005 ? -1 : 1 // inside it, or out
  const rn = (n / q) * side
  const rs = (s / q) * side
  const en = rn + (-s / q) * bow
  const es = rs + (n / q) * bow
  const el = -slope * side
  const k = 1 / Math.sqrt(en * en + es * es + el * el)
  // back from along, up and across the horn to the room's own ways
  const f = el * cu - en * su
  N[0] = (f * hx - es * hy) * k
  N[1] = (f * hy + es * hx) * k
  N[2] = (el * su + en * cu) * k
  return true
}
function* gramophone() {
  const V = new Vox(1 / 16, GX - 1.2, GX + 2.4, GY - 1.4, GY + 2.2, GT, GT + 4.1)
  const [hx, hy] = GH
  const cu = Math.cos(GUP)
  const su = Math.sin(GUP)
  yield* pour(V, GX - 1.2, GX + 2.4, GY - 1.4, GY + 2.2, GT, GT + 4.1, (x, y, z) => {
    const a = x - GX
    const b = y - GY
    const m = Math.max(Math.abs(a), Math.abs(b))
    // the case: a stepped foot, mahogany panels between ebony corners, a thin overhanging lid
    if (z < GD) {
      const h = z - GT
      if (h < 0.12) return m < 1.0 ? EBONY : 0
      if (h < 0.2) return m < 0.93 ? EBONY : 0
      if (h > 0.78) return m < 0.95 ? EBONY : 0
      if (m > 0.86) return 0
      const w = Math.min(Math.abs(a), Math.abs(b))
      if (w > 0.7) return Math.abs(frac(h * 7) - 0.5) < 0.2 ? MAHOGANY : EBONY
      if (a > 0.8 && Math.abs(b) < 0.17 && Math.abs(h - 0.42) < 0.09) return IVORY // the maker's plate
      return w > 0.62 || h < 0.27 || h > 0.71 ? EBONY : noise(x * 3 + y * 3, z * 9) > 0.55 ? MAHOGANY_HI : MAHOGANY
    }
    const up = z - GD
    const r = len(a, b)
    if (up < 0.07) return r < 0.72 ? BRASS : 0
    if (up < 0.15) return r < 0.2 ? LABEL : r < 0.68 ? RECORD : 0
    if (r < 0.035 && up < 0.24) return BRASS
    const f = a * hx + b * hy // along the horn's way
    const s = -a * hy + b * hx // and across it
    // the winding handle, on the side towards the room
    if (Math.abs(a - 0.72) < 0.045 && b > 0.78 && b < 0.84 && up < 0.24) return BRASS
    if (Math.abs(a - 0.72) < 0.05 && b > 0.78 && b < 1.12 && Math.abs(up - 0.24) < 0.04) return BRASS
    if (len(a - 0.72, b - 1.08) < 0.07 && up > 0.24 && up < 0.48) return MAHOGANY
    // the bracket behind, the bent pipe up from it, and the arm down to the needle
    if (len(f + 0.88, s) < 0.1 && up < 0.8) return BRASS
    const bend = len(f + 0.68, up - 0.72)
    if (f < -0.66 && up > 0.6 && len(bend - 0.2, s) < 0.12) return BRASS
    const t = (f + 0.88) / 1.25
    if (t > 0 && t < 1 && len(s - 0.24 * t, up - 0.46 + 0.1 * t) < 0.075) return BRASS
    if (Math.abs(f - 0.38) < 0.06 && len(s - 0.26, up - 0.36) < 0.17) return len(s - 0.26, up - 0.36) < 0.1 ? IVORY : BRASS
    if (len(f - 0.38, s - 0.26) < 0.035 && up < 0.24) return BRASS
    // the horn
    const fz = up - 0.92
    const fo = f + 0.7
    const l = fo * cu + fz * su
    if (l < 0 || l > 2.7) return 0
    const n = fz * cu - fo * su
    const q = len(n, s)
    const th = Math.atan2(n, s) / (Math.PI / 5)
    const e = Math.abs(th - Math.round(th)) // ten petals, a seam between each two, their edges a little rounded
    const wide = profile(HORN, l) * (1 - (l > 1 ? 0.035 * (l - 1) * (1 - Math.min(1, (0.5 - e) * -2 + 1)) : 0))
    if (q > wide + 0.05 || q < wide - 0.06) return 0
    if (l < 0.22) return BRASS
    if (l > 2.63 - 0.12 * e) return l > 2.68 - 0.12 * e ? 0 : EBONY
    if (l > 0.9 && (0.5 - e) * q * 0.63 < 0.032) return EBONY
    return HORNWOOD
  })
  yield* V.done()
  V.facing = hornFacing
  return V
}

// ── the side table and its photographs ──
// in the other corner, to the right of the lake wall: a small round walnut table with family pictures on
// it, black and white, in standing frames. A frame is not made of voxels, which would step where it leans
// and turns, but is a thin leaning board the ray meets on its own; the table's block is tall enough to hold them.
const TX = 11.35
const TY = 3
const TT = 2.9 // the top of the table, high enough that the pictures are in his view from close by
const TR = 1.45 // its radius
const TF = [-0.77, 0.638] // the way the pictures look, into the room; and to the right of one looking at them:
const TS = [0.638, 0.77]
const SILVER = [186, 188, 192]
const WALNUT = [74, 44, 30]
const GILDED = [196, 152, 82]
const JET = [38, 34, 34]
// each: its print, how far to the right and to the front it stands, how it is turned, its width and height, its frame, and whether it is oval
const FRAMES = [
  { of: 'gentleman', a: -0.56, b: -0.62, turn: 0.1, w: 1.14, h: 1.5, rim: 0.11, metal: WALNUT },
  { of: 'wedding', a: 0.62, b: -0.66, turn: -0.12, w: 1.16, h: 1.58, rim: 0.11, metal: SILVER },
  { of: 'lady', a: -1.02, b: 0.12, turn: 0.32, w: 0.76, h: 0.98, rim: 0.09, metal: GILDED, oval: 1 },
  { of: 'biplane', a: -0.14, b: 0.46, turn: 0.06, w: 1.06, h: 0.78, rim: 0.065, metal: JET },
  { of: 'child', a: 1.06, b: 0.14, turn: -0.34, w: 0.68, h: 0.86, rim: 0.08, metal: SILVER, oval: 1 },
  { of: 'lake', a: 0.66, b: 0.78, turn: -0.2, w: 0.76, h: 0.57, rim: 0.055, metal: GILDED },
].map((f) => {
  const c = Math.cos(f.turn)
  const s = Math.sin(f.turn)
  const lean = 0.17
  const fx = TF[0] * c + TS[0] * s
  const fy = TF[1] * c + TS[1] * s
  return {
    ...f,
    x: TX + TS[0] * f.a + TF[0] * f.b, // the middle of its foot
    y: TY + TS[1] * f.a + TF[1] * f.b,
    r: [TS[0] * c - TF[0] * s, TS[1] * c - TF[1] * s], // to the right along it,
    u: [-fx * Math.sin(lean), -fy * Math.sin(lean), Math.cos(lean)], // up it,
    n: [fx * Math.cos(lean), fy * Math.cos(lean), Math.sin(lean)], // and out of its face
    print: null,
  }
})
const THICK = 0.05
function* sideTable() {
  const V = new Vox(1 / 14, TX - 1.6, TX + 1.6, TY - 1.6, TY + 1.6, 0, TT + 1.62)
  yield* pour(V, TX - 1.6, TX + 1.6, TY - 1.6, TY + 1.6, 0, TT, (x, y, z) => {
    const a = x - TX
    const b = y - TY
    const r = len(a, b)
    if (z > TT - 0.13) return r < TR ? (r > TR - 0.09 ? MAHOGANY : TABLETOP) : 0
    if (z > TT - 0.34) return r < TR - 0.14 ? (z < TT - 0.27 ? GILT : MAHOGANY) : 0
    // a turned pillar on three curled feet
    if (z > 0.55 && r < profile(PILLAR, z)) return Math.abs(z - 1.12) < 0.05 || Math.abs(z - 2.31) < 0.05 ? GILT : MAHOGANY
    const th = Math.atan2(b, a) + 0.7
    const e = (frac((th / (2 * Math.PI)) * 3 + 0.5) - 0.5) * ((2 * Math.PI) / 3)
    const mid = 0.72 - 0.6 * smooth(clamp(r / 0.85, 0, 1)) + (r > 0.85 ? (r - 0.85) * 0.15 : 0)
    return r < 1.08 && Math.abs(e) * r < 0.1 && Math.abs(z - mid) < (r > 0.9 ? 0.12 : 0.14) ? (r > 0.97 ? GILT : MAHOGANY) : 0
  })
  yield* V.done()
  for (const f of FRAMES) {
    const m = f.rim * 2
    f.print = yield* photograph(f.of, (f.w - m) / (f.h - m))
    yield
  }
  V.frames = FRAMES
  return V
}
const PILLAR = [[0.5, 0.2], [0.7, 0.26], [0.95, 0.24], [1.12, 0.15], [1.3, 0.17], [1.7, 0.26], [2.1, 0.17], [2.31, 0.14], [2.45, 0.2], [2.6, 0.36]]
/** how dark the table top is at (x, y) from the frames that stand on it, 1 for not at all */
function underFrames(x, y) {
  let k = 1
  for (const f of FRAMES) {
    const u = Math.abs((x - f.x) * f.r[0] + (y - f.y) * f.r[1]) - f.w / 2
    const v = (x - f.x) * f.n[0] + (y - f.y) * f.n[1]
    const d = len(Math.max(0, u), v > 0 ? v * 1.7 : Math.max(0, -v - 0.22))
    if (d < 0.3) k *= 0.55 + 0.45 * (d / 0.3)
  }
  return k
}

const CH = { x: 0, y: 11.5, z: 10.6 } // the chandelier
const CANDLES = Array.from({ length: 8 }, (_, i) => [1.35 * Math.cos((i * Math.PI) / 4), 1.35 * Math.sin((i * Math.PI) / 4)])
function* chandelier() {
  const V = new Vox(1 / 12, -1.7, 1.7, CH.y - 1.7, CH.y + 1.7, 9.4, H)
  yield* pour(V, -1.7, 1.7, CH.y - 1.7, CH.y + 1.7, 9.4, H, (x, y0, z) => {
    const y = y0 - CH.y
    const r = len(x, y)
    const h = z - CH.z
    if (r < 0.06 && h > 0.6) return GILT
    if (r < 0.1 + 0.16 * Math.max(0, Math.cos(h * 4.6)) && h > -1 && h < 0.7) return GILT
    // eight arms curling up to a cup, a candle and its flame
    const th = Math.atan2(y, x) / (Math.PI / 4)
    const off = Math.abs(th - Math.round(th)) * (Math.PI / 4) * r
    if (off < 0.06 && r < 1.4 && Math.abs(h - (-0.55 + 0.42 * (r - 0.55) ** 2 - 0.2 * Math.cos(r * 3))) < 0.07) return GILT
    for (const [cx, cy] of CANDLES) {
      const d = len(x - cx, y - cy)
      if (d < 0.17 && h > -0.5 && h < -0.38) return GILT
      if (d < 0.07 && h >= -0.38 && h < 0.02) return PORCELAIN
      if (d < 0.09 - Math.abs(h - 0.14) * 0.5 && h >= 0.02 && h < 0.3) return GLOBE
    }
    return 0
  })
  yield
  yield* V.done()
  return V
}

const POST = [[0, 0.17], [0.12, 0.17], [0.2, 0.09], [0.5, 0.19], [0.75, 0.16], [1.15, 0.07], [1.35, 0.12], [1.5, 0.17], [1.7, 0.17]]
/** the balcony's balustrade: turned balusters between a base and a broad rail, with piers at the corners and in the middle */
function* balustrade() {
  const V = new Vox(1 / 12, -BX - 0.5, BX + 0.5, BY, -DEEP, 0, RAIL)
  const at = (x, y, z) => {
    const A = Math.abs(x)
    const front = y < BY + 0.5
    if (!front && A < BX) return 0
    const u = front ? x : y
    const q = front ? y - BY - 0.25 : A - BX - 0.25 // across it
    if (z > RAIL - 0.28) return z < RAIL - 0.2 && Math.abs(q) > 0.2 ? 0 : BALUSTER
    if (Math.abs(q) > 0.22) return 0
    if (z < 0.4) return BALUSTER
    if (front ? A > BX - 0.1 || Math.abs(A - 1.05) < 0.34 : y > -DEEP - 0.3 || y < BY + 0.6) return BALUSTER // the piers
    const w = frac(u / 0.56) * 0.56 - 0.28
    return len(w, q) < profile(POST, z - 0.4) ? BALUSTER : 0
  }
  yield* pour(V, -6, 6, -6, 0, 0, RAIL, at)
  yield* V.done()
  return V
}

// ── the floor ──
const CG = 20 // the chips of the terrazzo are kept on a grid of this many cells a unit
const CNX = 2 * HX * CG
const CNY = LD * CG
let chips = null
const CEMENT = [128, 110, 92]
const TERRA = [CEMENT, [186, 166, 134]] // the cement, and in the border; then each kind of chip in three shades; then the border's chips
for (const c of CHIPS) for (const k of [0.94, 1, 1.06]) TERRA.push(c.map((v, i) => (v * 0.72 + CEMENT[i] * 0.28) * k))
for (let i = 0; i < 4; i++) TERRA.push(CHIPS[3].map((v, j) => v + ((CHIPS[2][j] - v) * i) / 5))
/** which chip is at (x, y): the nearest of the points strewn one to a cell, or the cement between two */
function chipAt(x, y) {
  const e = Math.min(HX - Math.abs(x), y, LD - y)
  const band = e > 1.2 && e < 1.6
  const px = x * 2.9
  const py = y * 2.9
  const i = Math.floor(px)
  const j = Math.floor(py)
  let near = 9
  let next = 9
  let id = 0
  for (let b = -1; b <= 1; b++) {
    for (let a = -1; a <= 1; a++) {
      const h = hash(i + a, j + b)
      const dx = i + a + h - px
      const dy = j + b + frac(h * 57) - py
      const d = dx * dx + dy * dy
      if (d < near) { next = near; near = d; id = h } else if (d < next) next = d
    }
  }
  if (next - near < 0.1) return band ? 1 : 0
  if (band) return 23 + ((id * 4) | 0)
  return 2 + ((frac(id * 13) * CHIPS.length) | 0) * 3 + ((frac(id * 31) * 3) | 0)
}

// ── the light ──
/** inside the outline of an opening in the lake wall, w across from its middle: a flat arch with round shoulders */
function opening(w, z) {
  const W = Math.abs(w)
  return W < OW && z < OZ - (W > 1.6 ? (W - 1.6) ** 2 * 0.85 : 0)
}
/** a casement at (w, z): 0 glass, 1 the frame, 2 the leading between the panes */
function casement(w, z) {
  const W = Math.abs(w)
  if (W > 2.0 || z < SILL + 0.35 || z > DZ + 0.1) return 1
  const u = Math.abs(W - 1.08) // out from the middle of a leaf
  if (u > 0.82) return 1
  // the panes end in an arch with ears, above and below
  const top = DZ - 0.25 - (u > 0.42 ? 0.36 : 0.36 * (u / 0.42) ** 4)
  const foot = SILL + 0.6 + (u > 0.42 ? 0.3 : 0.3 * (u / 0.42) ** 4)
  if (z > top || z < foot) return 1
  return u < 0.035 || Math.abs(frac((z - SILL) / 0.92) - 0.5) < 0.04 ? 2 : 0
}
/** whether the sun reaches (x, y, z) in the room through one of the windows */
function sunAt(x, y, z) {
  const xa = x + SX * y
  const za = z + SZ * y
  const xb = xa + SX * DEEP
  const zb = za + SZ * DEEP
  if (opening(xa, za)) return Math.abs(xb) < DW && zb < DZ
  const w = Math.abs(xa) - SIDE
  return za > SILL && opening(w, za) && casement(Math.abs(xb) - SIDE, zb) === 0
}

let things = null // the furniture, and the balustrade last
let floorDay = null
let floorNight = null
const FG = 0.125 // the floor's light is kept on a grid this fine
const FNX = Math.ceil((2 * HX) / FG) + 1
const FNY = Math.ceil(LD / FG) + 1

/** whether anything in the room is in the way from a point along (dx, dy, dz) */
function hidden(x, y, z, dx, dy, dz, tm) {
  for (let i = 0; i < things.length - 1; i++) if (march(things[i], x, y, z, dx, dy, dz, 0.01, tm) >= 0) return true
  return false
}
/** daylight from the three windows on a surface facing (nx, ny, nz), with nothing in the way */
function windowLight(x, y, z, nx, ny, nz) {
  let e = 0
  if (ny === 1 && y <= 0) return 0 // on the wall they are in
  for (let i = -1; i <= 1; i++) {
    const lx = i * SIDE - x
    const ly = -0.4 - y
    const lz = (i ? 6.4 : 5) - z
    const d2 = lx * lx + ly * ly + lz * lz
    const n = (lx * nx + ly * ny + lz * nz) / Math.sqrt(d2)
    if (n > 0) e += (n * (i ? 0.42 : 0.55)) / (1 + d2 / 110)
  }
  return e
}
/** the chandelier's */
function lampLight(x, y, z, nx, ny, nz) {
  const lx = CH.x - x
  const ly = CH.y - y
  const lz = CH.z - z
  const d2 = lx * lx + ly * ly + lz * lz
  const n = (lx * nx + ly * ny + lz * nz) / Math.sqrt(d2)
  return n > 0 ? (n * 1.15) / (1 + d2 / 120) : 0
}

const NORMAL = [0, 0, 0]
/** the light on cell o of V, by day and by night: kept in V.light and V.lamp */
function voxLight(V, o) {
  const { nx, ny, nz, d, g } = V
  const i = o % nx
  const j = ((o / nx) | 0) % ny
  const k = (o / (nx * ny)) | 0
  let ax = 0
  let ay = 0
  let az = 0
  let open = 0
  for (let c = -2; c <= 2; c++) {
    for (let b = -2; b <= 2; b++) {
      for (let a = -2; a <= 2; a++) {
        const x = i + a
        const y = j + b
        const z = k + c
        if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz && d[(z * ny + y) * nx + x]) continue
        ax += a
        ay += b
        az += c
        open++
      }
    }
  }
  const l = Math.sqrt(ax * ax + ay * ay + az * az) || 1
  ax /= l
  ay /= l
  az /= l
  const x = V.x0 + (i + 0.5) * g
  const y = V.y0 + (j + 0.5) * g
  const z = V.z0 + (k + 0.5) * g
  let ao = clamp(0.35 + (open / 125) * 1.2, 0.4, 1.1)
  const s = g * 2.4
  let gleam = 0
  if (V.facing && d[o] === HORNWOOD && V.facing(x, y, z, NORMAL)) {
    ax = NORMAL[0]
    ay = NORMAL[1]
    az = NORMAL[2]
    // darker down its throat; the varnish gleams towards the middle of the room
    ao = clamp(0.35 + len(len(x - GX + 0.6, y - GY + 0.2), z - GD - 0.9) * 0.27, 0.45, 1)
    gleam = 0.9 * Math.max(0, ax * 0.62 + ay * 0.36 + az * 0.7) ** 14
  }
  if (y < -DEEP) {
    // out on the balcony: the sky, and the sun over the lake
    const n = Math.max(0, (SX * ax - ay + SZ * az) / 1.36)
    V.light[o] = clamp(Math.round((0.55 + 0.12 * az + 0.55 * n) * ao * 110), 1, 255)
    V.lamp[o] = clamp(Math.round((0.3 + 0.1 * Math.max(0, ay)) * ao * 110), 1, 255)
    return
  }
  let e = (0.46 + 0.08 * az) * ao + windowLight(x, y, z, ax, ay, az) * ao + gleam
  const n = (SX * ax - ay + SZ * az) / 1.36
  if (n > 0.05 && sunAt(x, y, z) && !hidden(x + ax * s, y + ay * s, z + az * s, SX, -1, SZ, y)) e += n * 0.8
  V.light[o] = clamp(Math.round(e * 110), 1, 255)
  let q = lampLight(x, y, z, ax, ay, az)
  if (q > 0.04 && V !== things[0] && hidden(x + ax * s, y + ay * s, z + az * s, CH.x - x, CH.y - y, CH.z - 1.1 - z, 0.9)) q = 0
  V.lamp[o] = clamp(Math.round(((0.3 + 0.05 * az) * ao + q + gleam * 0.7) * 110), 1, 255)
}

/** all that is built before anyone can walk in, in pieces of a few milliseconds */
function* building() {
  const list = []
  for (const make of [
    chandelier(), consoleTable(-4, false), consoleTable(4, true), chair(-7.8), chair(7.8),
    stool(-3.9, 5.6), stool(3.9, 5.6), sofa(-1), sofa(1), gramStand(), gramophone(), sideTable(), balustrade(),
  ]) {
    const V = yield* make
    V.lamp = new Uint8Array(V.d.length)
    list.push(V)
    yield
  }
  things = list
  const ch = new Uint8Array(CNX * CNY)
  for (let j = 0; j < CNY; j++) {
    for (let i = 0; i < CNX; i++) ch[j * CNX + i] = chipAt((i + 0.5) / CG - HX, (j + 0.5) / CG)
    if (j % 24 === 23) yield
  }
  chips = ch
  const day = new Float32Array(FNX * FNY)
  const night = new Float32Array(FNX * FNY)
  for (let j = 0; j < FNY; j++) {
    const y = j * FG
    for (let i = 0; i < FNX; i++) {
      const x = i * FG - HX
      const wall = Math.min(1, 0.72 + 0.28 * Math.min(HX - Math.abs(x), y, LD - y)) // dimmer into the corners
      const sun = sunAt(x, y, 0) && !hidden(x, y, 0.02, SX, -1, SZ, y)
      // under the furniture it is dark: how low it hangs there
      const over = hidden(x, y, 0.02, 0.03, -0.02, 1, 3.8) ? 0.6 : 1
      day[j * FNX + i] = (0.5 + windowLight(x, y, 0, 0, 0, 1) * 1.1) * wall * over + (sun ? 0.95 : 0)
      const q = lampLight(x, y, 0, 0, 0, 1)
      night[j * FNX + i] = 0.26 * wall * over + (over < 1 || hidden(x, y, 0.02, CH.x - x, CH.y - y, CH.z - 1.1, 0.9) ? 0.12 : q)
    }
    if (j % 6 === 5) yield
  }
  floorDay = day
  floorNight = night
}
const work = building()
let ready = false
/** the next piece of the building; true once all of it is done */
function prepare() {
  if (!ready) ready = work.next().done === true
  return ready
}

// where he cannot stand: [x0, x1, y0, y1]
const BLOCKS = [
  [-11.2, -8.0, 7.4, 14.2], [8.0, 11.2, 7.4, 14.2], [-5.6, -2.4, 0, 1.3], [2.4, 5.6, 0, 1.3],
  [GX - 1.1, GX + 1.5, GY - 1.1, GY + 1.3], [TX - TR, TX + TR, TY - TR, TY + TR],
  [-8.7, -6.9, 0, 1.9], [6.9, 8.7, 0, 1.9], [-5.2, -2.6, 4.6, 6.6], [2.6, 5.2, 4.6, 6.6],
]

// colours the room paints with, made once
const C_0_0_0 = [0, 0, 0]
const C_104_98_52 = [104, 98, 52]
const C_112_172_76 = [112, 172, 76]
const C_124_184_82 = [124, 184, 82]
const C_132_190_88 = [132, 190, 88]
const C_134_146_124 = [134, 146, 124]
const C_136_178_156 = [136, 178, 156]
const C_142_192_232 = [142, 192, 232]
const C_150_160_158 = [150, 160, 158]
const C_150_170_178 = [150, 170, 178]
const C_150_182_200 = [150, 182, 200]
const C_158_206_220 = [158, 206, 220]
const C_168_154_128 = [168, 154, 128]
const C_172_128_108 = [172, 128, 108]
const C_172_202_222 = [172, 202, 222]
const C_188_172_144 = [188, 172, 144]
const C_190_218_236 = [190, 218, 236]
const C_196_120_88 = [196, 120, 88]
const C_196_190_176 = [196, 190, 176]
const C_204_194_170 = [204, 194, 170]
const C_206_194_168 = [206, 194, 168]
const C_206_208_196 = [206, 208, 196]
const C_214_192_146 = [214, 192, 146]
const C_214_200_172 = [214, 200, 172]
const C_222_196_150 = [222, 196, 150]
const C_222_196_176 = [222, 196, 176]
const C_222_212_188 = [222, 212, 188]
const C_226_206_156 = [226, 206, 156]
const C_226_216_192 = [226, 216, 192]
const C_226_236_240 = [226, 236, 240]
const C_232_212_168 = [232, 212, 168]
const C_236_246_252 = [236, 246, 252]
const C_238_222_180 = [238, 222, 180]
const C_240_224_196 = [240, 224, 196]
const C_240_226_204 = [240, 226, 204]
const C_42_96_48 = [42, 96, 48]
const C_44_36_32 = [44, 36, 32]
const C_44_96_104 = [44, 96, 104]
const C_48_58_34 = [48, 58, 34]
const C_54_142_158 = [54, 142, 158]
const C_66_128_60 = [66, 128, 60]
const C_66_74_40 = [66, 74, 40]
const C_92_128_150 = [92, 128, 150]
const C_92_92_46 = [92, 92, 46]
const C_96_116_112 = [96, 116, 112]
const C_96_160_66 = [96, 160, 66]
const C_98_176_196 = [98, 176, 196]

export function createVillaRoom() {
  const me = { x: 0, y: LD - 2, yaw: 0 }
  const P = new Float64Array(3) // the colour the paint functions hand back
  const HIT = new Float64Array(2) // how far the ray went, and the light where it ended
  const LIT = 0 // HIT[1] is the light on it, of the room
  const GLOW = 1 // it is as bright as it is painted: out of doors, or a flame
  let clock = 0
  let day = 1
  let wet = false // the ray ended on the lake
  let grey = false // the ray ended on a photograph
  let disc = 0 // the ray ended on the record: its angle there, 1 to 2, or on its label, 3 to 4; 0 if not
  let playing = false
  function set(c, k = 1) {
    P[0] = c[0] * k
    P[1] = c[1] * k
    P[2] = c[2] * k
  }
  function mix(c, d, t) {
    P[0] = c[0] + (d[0] - c[0]) * t
    P[1] = c[1] + (d[1] - c[1]) * t
    P[2] = c[2] + (d[2] - c[2]) * t
  }

  function enter() {
    while (!prepare()) { /* whatever the warm-up had not got to */ }
    me.x = 0
    me.y = LD - 1.8
    me.yaw = 0
  }

  /** where the man may stand: the room round its furniture, the French window and the balcony */
  function free(x, y) {
    if (y < BODY) {
      if (y > -DEEP - BODY) return Math.abs(x) <= DW - 0.6
      return Math.abs(x) <= BX - BODY && y >= BY + 0.5 + BODY
    }
    if (Math.abs(x) > HX - BODY || y > LD - BODY) return false
    const m = BODY * 0.7
    for (const b of BLOCKS) if (x > b[0] - m && x < b[1] + m && y > b[2] - m && y < b[3] + m) return false
    return true
  }
  /** walk: turn and move from -1 to 1. True when the man has walked out through the door. */
  function step(dt, turn, move, side = 0) {
    clock += dt
    me.yaw += turn * TURN * dt
    if (move === 0 && side === 0) return false
    const sn = Math.sin(me.yaw)
    const cs = Math.cos(me.yaw)
    const k = (WALK * dt) / Math.max(1, Math.hypot(move, side))
    const nx = me.x + (sn * move + cs * side) * k
    const ny = me.y + (-cs * move + sn * side) * k
    if (ny > LD - BODY && Math.abs(nx) < DOOR_HW) return true
    if (free(nx, ny)) { me.x = nx; me.y = ny } else if (free(nx, me.y)) me.x = nx
    else if (free(me.x, ny)) me.y = ny
    // he is drawn in to the middle of the French window rather than caught on its jamb
    else if (ny < BODY + 0.5 && ny > -DEEP - BODY - 0.5 && Math.abs(nx) < OW) me.x -= Math.sign(me.x) * Math.min(Math.abs(me.x), k * 0.7)
    return false
  }

  /** he stands by the gramophone, and looks at it */
  function nearGramophone() {
    const dx = GX - me.x
    const dy = GY - me.y
    const d = len(dx, dy)
    return d < 6.4 && dx * Math.sin(me.yaw) - dy * Math.cos(me.yaw) > d * 0.55
  }
  /** how loud the record is where he stands, 0 to 1 */
  function loudness() {
    const d = len(GX - me.x, GY - me.y)
    return (me.y < -DEEP ? 0.6 : 1) / (1 + (d / 13) ** 2)
  }

  // ── painting: each sets P, the colour in full light ──
  /** a stroke of stucco raised off the ground: d from its middle line over its half width, up which way it faces */
  function relief(d, up) {
    const k = 1 - Math.abs(d)
    mix(STUCCO, CREAM_HI, k)
    const s = 0.86 + 0.2 * d * up
    P[0] *= s; P[1] *= s; P[2] *= s * 0.98
  }
  // the scrolls of a cartouche, on the right of its middle: [x, z, radius, half its width, from, to] (angles in turns)
  const SCROLLS = [
    [1.15, 0.1, 0.42, 0.1, 0, 1], [1.95, -0.45, 0.72, 0.11, 0.02, 0.5], [2.55, -0.75, 0.24, 0.09, 0, 1],
    [0.95, 0.75, 0.5, 0.08, 0.9, 1.45], [1.75, 0.55, 0.26, 0.08, 0.1, 0.9],
  ]
  /** the rocaille over an opening, u across and v up from its middle: true if it is there */
  function rocaille(u, v) {
    const U = Math.abs(u)
    if (U > 3 || v < -1.2 || v > 1.5) return false
    const r = len(u, v + 0.25)
    if (r < 0.92 && v > -0.35) {
      // a shell
      const th = Math.atan2(u, v + 0.25)
      relief(Math.sin(th * 9) * 0.9, u > 0 ? -1 : 1)
      if (r > 0.8 || r < 0.2) { P[0] *= 0.86; P[1] *= 0.84; P[2] *= 0.8 }
      return true
    }
    for (const [cx, cz, cr, w, a0, a1] of SCROLLS) {
      const a = U - cx
      const b = v - cz
      const d = (len(a, b) - cr) / w
      if (d < -1 || d > 1) continue
      const th = frac(Math.atan2(b, a) / (2 * Math.PI))
      if ((th < a0 || th > a1) && (th + 1 < a0 || th + 1 > a1)) continue
      relief(d, b > 0 ? 1 : -1)
      return true
    }
    return false
  }
  /** a framed panel u across from its middle, hw half its width, z0 to z1: 1 its field, 2 set as its moulding, 0 outside */
  function panel(u, z, hw, z0, z1) {
    const e = Math.min(hw - Math.abs(u), z - z0, z1 - z)
    if (e < 0) return 0
    if (e > 0.2) return 1
    const lit = e === z1 - z || e === hw - u ? 1 : -1
    set(e < 0.1 ? CREAM_HI : CREAM_DK, e < 0.1 ? 1 + 0.05 * lit : 1 - 0.08 * lit)
    return 2
  }
  /** what runs round all four walls: the skirting, the cornice and the cove; true if it is there */
  function bands(s, z) {
    if (z < 0.55) { set(CREAM_DK, z > 0.45 ? 1.12 : 0.92); return true }
    if (z < 12.75) return false
    if (z < 12.9) set(GOLD, 0.95)
    else if (z < 13.2) set(frac(s * 1.8) < 0.5 ? CREAM_HI : CREAM_DK)
    else set(CREAM_HI, 1.02 - (z - 13.2) * 0.12)
    return true
  }
  /** plaster, a little uneven */
  function plaster(c, s, z) {
    const k = 0.965 + 0.05 * noise(s * 0.7 + 3, z * 0.7)
    set(c, k)
  }
  /** the lake wall, outside its openings */
  function lakeWall(x, z) {
    if (bands(x, z)) return
    const X = Math.abs(x)
    // round each opening a broad moulding, and rocaille over it on a pale blue ground
    const w = X < 5 ? x : (X - SIDE) * Math.sign(x)
    const W = Math.abs(w)
    if (z > OZ + 0.35 && rocaille(w, z - 11.55)) return
    const low = X > 5 && z < SILL
    if (!low && opening(w / 1.14, z / 1.034)) {
      set(opening(w / 1.05, z / 1.012) ? CREAM_DK : CREAM_HI, w > 0 ? 0.96 : 1.04)
      return
    }
    if (low && W < OW) {
      // under a casement
      if (z > SILL - 0.16) { set(OAK, 1.1); return }
      const k = panel(w, z, 2.1, 0.85, 2.2)
      if (k !== 2) plaster(k ? CREAM_HI : CREAM, x, z)
      return
    }
    if (z > OZ + 0.45 && W < 2.7) { plaster(BLUE, x, z); return }
    // the piers: a tall blue panel over the console, a low one behind it
    const u = X - 4
    if (Math.abs(u) < 1.15) {
      const v = z - 11.9
      if (Math.abs(v) < 0.75 && (Math.abs(len(u, v) - 0.4) < 0.1 || (Math.abs(u) < 0.12 && v < -0.3))) { relief(clamp((len(u, v) - 0.4) / 0.1, -1, 1), v > 0 ? 1 : -1); return }
      const k = z > 3 ? panel(u, z, 0.92, 3.1, 11) : panel(u, z, 0.92, 0.85, 2.7)
      if (k === 2) return
      if (k) { plaster(z > 3 ? BLUE : CREAM_HI, x, z); return }
    }
    plaster(CREAM, x, z)
  }
  /** a landscape in oils, u and v from 0 to 1 */
  function landscape(u, v, n) {
    const hill = 0.45 + 0.13 * Math.sin(u * 5 + n * 2) + 0.05 * Math.sin(u * 13 + n)
    const near = 0.2 + 0.08 * Math.sin(u * 4 + 2 + n) + 0.03 * Math.sin(u * 17)
    if (v < near) mix(C_66_74_40, C_104_98_52, noise(u * 9, v * 9))
    else if (len(u - 0.2 - 0.6 * (n & 1), (v - 0.62) * 0.9) < 0.07 + 0.13 * noise(u * 9 + n, v * 9) || (Math.abs(u - 0.2 - 0.6 * (n & 1) - 0.02 * Math.sin(v * 20)) < 0.012 && v < 0.6)) mix(C_48_58_34, C_92_92_46, noise(u * 16, v * 16))
    else if (v < hill) mix(C_96_116_112, C_134_146_124, noise(u * 7, v * 9))
    else mix(C_222_196_150, C_150_170_178, clamp((v - hill) * 2 + 0.3 * noise(u * 5, v * 6), 0, 1))
  }
  /** a side wall, s along it: a marble fireplace with a looking glass on the right, a great landscape on the left */
  function sideWall(right, s, z) {
    if (bands(s, z)) return
    const u = s - 10.8
    const U = Math.abs(u)
    if (right && U < 2.3 && z < 4.3) {
      if (z > 4.0) set(CREAM_HI, 1.04)
      else if (U < 1.35 && z < 2.9 - 0.25 * (U / 1.35) ** 2) set(C_44_36_32, 0.7 + 0.5 * (z / 3))
      else mix(C_172_128_108, C_222_196_176, noise(s * 1.6 + 2 * noise(z, s), z * 1.6))
      return
    }
    const k = right ? panel(u, z, 1.9, 4.9, 10.6) : panel(u, z, 3.4, 4.3, 10.3)
    if (k === 2) { set(noise(s * 6, z * 6) > 0.5 ? GOLD : GOLD_DK, 1.05); return }
    if (k) {
      if (right) mix(C_150_160_158, C_206_208_196, clamp(0.5 + 0.25 * Math.sin((u + z) * 1.1) + (z - 7) * 0.06, 0, 1))
      else landscape((u + 3.4) / 6.8, (z - 4.3) / 6, 1)
      return
    }
    const v = Math.abs(s - 10.8) < 4.1 ? 2 : panel(Math.abs(s - 10.8) - 6.4, z, 1.7, 3.3, 11.8)
    if (v === 2 && Math.abs(s - 10.8) >= 4.1) return
    if (v === 1) { plaster(BLUE, s, z); return }
    if (z > 11.1 && z < 12.4 && rocaille(u, z - 11.75)) return
    plaster(CREAM, s, z)
  }
  /** the wall behind: the door out, white and gold, between two landscapes */
  function doorWall(x, z) {
    if (bands(x, z) && (Math.abs(x) > DOOR_HW + 0.35 || z > 1)) return
    const X = Math.abs(x)
    if (X < DOOR_HW && z < DOOR_H) {
      // two leaves, each of three panels
      const u = X - DOOR_HW / 2
      if (X < 0.04) { set(CREAM_DK, 0.6); return }
      if (len(X - 0.2, z - 3.4) < 0.1) { set(GOLD, 1.1); return }
      const [a, b] = z < 2.4 ? [0.4, 2.2] : z < 4.4 ? [2.55, 4.2] : [4.6, 7.1]
      const e = Math.min(0.62 - Math.abs(u), z - a, b - z)
      if (e > 0 && e < 0.09) set(GOLD)
      else set(STUCCO, e > 0.09 ? 0.98 : 0.93)
      return
    }
    if (X < DOOR_HW + 0.35 && z < DOOR_H + 0.35) { set(X < DOOR_HW + 0.15 && z < DOOR_H + 0.15 ? CREAM_DK : CREAM_HI); return }
    if (z > DOOR_H + 0.8 && rocaille(x, z - 9.3)) return
    const k = panel(X - 7.2, z, 2.6, 4.2, 9.4)
    if (k === 2) { set(noise(x * 6, z * 6) > 0.5 ? GOLD : GOLD_DK, 1.05); return }
    if (k) { landscape((X - 4.6) / 5.2, (z - 4.2) / 5.2, x > 0 ? 2 : 5); return }
    plaster(CREAM, x, z)
  }
  /** the ceiling: a blue border, and in a gilt oval a painted sky */
  function ceiling(x, y) {
    const r = len(x / 8.4, (y - LD / 2) / 5.6)
    if (r < 1) mix(C_150_182_200, C_240_226_204, clamp(noise(x * 0.5 + 4, y * 0.6) * 1.7 - 0.35, 0, 1))
    else if (r < 1.05) set(GOLD)
    else if (r < 1.1) set(CREAM_HI)
    else {
      const e = Math.min(HX - Math.abs(x), y, LD - y)
      if (e > 0.9 && e < 1.15) set(GOLD, 0.95)
      else plaster(e < 0.9 ? CREAM_HI : BLUE, x, y)
    }
  }
  /** terrazzo: chips of marble in a ground of cement, with a pale border let into it (chipAt, kept in chips) */
  function terrazzo(x, y) {
    set(TERRA[chips[clamp(Math.floor(y * CG), 0, CNY - 1) * CNX + clamp(Math.floor((x + HX) * CG), 0, CNX - 1)]])
  }

  // ── out of doors ──
  // the far shore along one column of the picture: how high its two ranges stand, as slopes
  let az = 0
  let ridge = 0
  let ridge2 = 0
  let glitter = 0 // how far the sun lies on the water that way
  function farShore(dx, dy) {
    az = Math.atan2(dx, -dy)
    ridge = 0.225 + 0.085 * Math.sin(az * 2.3 + 2.1) + 0.034 * Math.sin(az * 6.1 + 2) + 0.012 * Math.sin(az * 17) + 0.006 * Math.sin(az * 47)
    glitter = Math.exp(-(((az + 0.4) / 0.42) ** 2))
    ridge2 = 0.25 + 0.07 * Math.sin(az * 2.9 + 4.4) + 0.025 * Math.sin(az * 9.3) + 0.006 * Math.sin(az * 39)
  }
  const night3 = C_0_0_0
  /** mix what is set, as it is by day, with how it is by night */
  function dusk(r, g, b) {
    night3[0] = r; night3[1] = g; night3[2] = b
    for (let i = 0; i < 3; i++) P[i] = night3[i] + (P[i] - night3[i]) * day
  }
  /** what is seen from (ox, oy, oz) along (dx, dy, dz), out over the lake */
  function outside(ox, oy, oz, dx, dy, dz, h) {
    const e = dz / h
    HIT[1] = 1
    if (e > 0) {
      if (e < ridge) {
        const t = e / ridge
        if (e < 0.014 && noise(az * 30, 3) > 0.52 && hash(Math.floor(az * 210), 7) > 0.35) {
          // a village along the water
          const lit = hash(Math.floor(az * 420), Math.floor(e * 420)) > 0.55
          set(e > 0.009 ? C_196_120_88 : C_240_224_196)
          dusk(lit ? 255 : 30, lit ? 196 : 36, lit ? 110 : 58)
          return
        }
        // wooded slopes, each fold of them lit from the left, hazier the higher
        const u = az * 7 + e * 3
        const v = e * 11
        const fold = noise(u, v) - noise(u + 0.3, v - 0.12) + 0.55 * (noise(u * 2.7, v * 2.3) - noise(u * 2.7 + 0.4, v * 2.3 - 0.15))
        const n = noise(az * 40, e * 70)
        mix(C_44_96_104, C_136_178_156, clamp(0.44 + fold * 1.5 + (n - 0.5) * 0.3, 0, 1))
        const haze = 0.14 + 0.5 * t * t + (e < 0.03 ? 0.12 : 0)
        for (let i = 0; i < 3; i++) P[i] += (C_190_218_236[i] - P[i]) * haze
        dusk(14 + n * 8, 24 + n * 12, 44 + n * 14)
        return
      }
      if (e < ridge2) { set(C_172_202_222); dusk(22, 34, 60); return }
      // the sky, whiter low down, with mist about the tops
      const mist = noise(az * 3 + 2, e * 5) * clamp(1.6 - e * 2, 0, 1)
      mix(C_236_246_252, C_142_192_232, clamp(e * 1.5 - 0.42 - mist * 0.35, 0, 1))
      const star = hash(Math.floor(az * 170), Math.floor(e * 170)) > 0.988
      dusk(star ? 200 : 16, star ? 210 : 24, star ? 230 : 54)
      return
    }
    const t = (oz - DOWN) / Math.max(1e-6, -dz)
    const x = ox + dx * t
    const y = oy + dy * t
    const d = h * t
    if (y > -46 + 2 * Math.sin(x * 0.3)) {
      ground(x, y)
      return
    }
    // the lake: green by the shore, silver far off, and broken by small waves that lie flat to the eye
    wet = true
    const far = clamp(d / 420, 0, 1)
    mix(C_54_142_158, C_158_206_220, Math.sqrt(far))
    const n = noise(az * d * 0.09 + 2, Math.log(d) * 9)
    const sun = glitter
    if (n > 0.66 - sun * 0.16) { P[0] += 30; P[1] += 28; P[2] += 24 } else if (n < 0.3) { P[0] -= 16; P[1] -= 14; P[2] -= 10 }
    const k = n > 0.66 - sun * 0.14 ? 1 : 0
    dusk(18 + 40 * k * sun, 36 + 46 * k * sun, 78 + 50 * k * sun)
  }
  /** the garden and the slope below the balcony */
  function ground(x, y) {
    const X = Math.abs(x)
    const f = -y - DEEP // out from the front of the house
    const n = noise(x * 1.3, y * 1.3)
    if (X < 16 && f < 24) {
      const F = Math.abs(f - 12)
      const r = len(x, f - 12)
      const d = Math.min(X - 1.8, 13.5 - X, F - 0.8, 8.5 - F, (X + F - 6.8) * 0.72, (19 - X - F) * 0.72)
      if (f > 23.2) set(C_222_212_188)
      else if (r < 2.5) { set(r < 0.7 ? C_226_236_240 : C_98_176_196) } else if (r < 3.4) set(C_196_190_176)
      else if (X > 14.6 || (d >= 0 && (d < 1.1 || d > 2.7))) mix(C_42_96_48, C_66_128_60, n)
      else if (d >= 0) mix(C_112_172_76, C_132_190_88, n)
      else if (f > 2) mix(C_214_192_146, C_232_212_168, n)
      else set(C_204_194_170)
    } else if (y > -41) mix(C_96_160_66, C_124_184_82, n)
    else mix(C_226_206_156, C_238_222_180, n)
    dusk(P[0] * 0.16 + 6, P[1] * 0.2 + 12, P[2] * 0.24 + 32)
  }
  /** the front of the house from the balcony: its fresh paint, the stone round the windows, the creeper */
  function facade(x, z) {
    const X = Math.abs(x)
    const w = X < 5 ? X : Math.abs(X - SIDE)
    const top = X < 5 ? DZ : DZ + 0.1
    const n = noise(x * 1.1 + 2, z * 1.1) + 0.35 * noise(x * 4, z * 4)
    if (w > (X < 5 ? 1.9 : 2.1) - n * 0.5 && n > 0.42 + clamp((x + 3) * 0.12, -0.35, 0.5)) {
      const h = hash(Math.floor(x * 7), Math.floor(z * 7))
      set(h > 0.88 ? BLOOM : h > 0.4 ? LEAF : LEAF_DK, 1.1)
    } else if (X > 5 && w < 2 && z > SILL && z < top) {
      const k = casement(w, z)
      set(k ? CREAM_HI : C_92_128_150)
      if (!k) { dusk(236, 176, 96); return }
    } else if (w < 2.35 && z < top + 0.4 && (X < 5 || z > SILL - 0.35)) set(CREAM_HI)
    else set(PAINT)
    dusk(P[0] * 0.24 + 8, P[1] * 0.26 + 12, P[2] * 0.34 + 30)
  }

  // ── the picture ──
  let focal = 1
  let midRow = 0
  const near = [] // the things a column's ray passes over
  let nearN = 0
  const top = new Int32Array(16) // … and the rows each can show in, down that column
  const foot = new Int32Array(16)
  const isOut = new Uint8Array(16)
  let rowNow = 0

  /** a voxel's colour and its light */
  function voxPaint(V, o) {
    if (o < 0) return framePaint(frameOf.x, frameOf.y, TT + frameOf.h * (1 - frameV))
    const m = V.d[o]
    if (m === GLOBE) {
      set(VC[GLOBE], 0.72 + 0.28 * (1 - day))
      HIT[1] = 1
      return GLOW
    }
    if (!V.light[o]) voxLight(V, o)
    HIT[1] = (V.light[o] * day + V.lamp[o] * (1 - day)) / 110
    set(VC[m], m === LEATHER || m === STONE || m === BALUSTER || m === HORNWOOD ? 0.96 + 0.08 * hash(o, 3) : 0.92 + 0.16 * hash(o, 5))
    if (m === RECORD || m === LABEL) {
      const nx = V.nx
      const g = V.g
      const th = Math.atan2(V.y0 + ((((o / nx) | 0) % V.ny) + 0.5) * g - GY, V.x0 + ((o % nx) + 0.5) * g - GX) / (2 * Math.PI)
      disc = (m === LABEL ? 3 : 1) + frac(th)
      // the grooves throw back two fans of light
      if (m === RECORD) { const s = 60 * Math.max(0, Math.cos((th - 0.12) * 4 * Math.PI)) ** 6; P[0] += s; P[1] += s; P[2] += s * 1.1 }
    }
    if (m === TABLETOP) {
      const x = V.x0 + ((o % V.nx) + 0.5) * V.g
      const y = V.y0 + ((((o / V.nx) | 0) % V.ny) + 0.5) * V.g
      P[0] *= 1 + (noise(x * 1.5, y * 9) - 0.5) * 0.35
      HIT[1] *= underFrames(x, y)
    }
    // the varnish of the horn, where the light is on it
    if ((m === HORNWOOD || m === BRASS) && HIT[1] > 0.7) { const s = (HIT[1] - 0.7) * 70; P[0] += s; P[1] += s * 0.8; P[2] += s * 0.65 }
    // glaze, gilding and polished stone shine where the light is on them
    if ((m === GILT || m === SLAB || m >= PORCELAIN && m <= COBALT) && HIT[1] > 0.75) { const s = (HIT[1] - 0.75) * 50; P[0] += s; P[1] += s; P[2] += s }
    if (V === things[things.length - 1]) { dusk(P[0] * 0.8, P[1] * 0.9, P[2] * 1.3); }
    return LIT
  }
  let frameT = 0
  let frameOf = null // the frame the ray met, where on it (0 to 1, from the left and the top), and which side
  let frameU = 0
  let frameV = 0
  let frameSide = 0 // 1 its face, 0 an edge, −1 its back
  /** the first of the standing frames on the ray between t0 and t1 */
  function frameHit(list, ox, oy, oz, dx, dy, dz, t0, t1) {
    let found = false
    for (const f of list) {
      const { r, u, n } = f
      const X = ox - f.x
      const Y = oy - f.y
      const Z = oz - TT
      // the ray in the board's own ways: right, up and out
      const pr = X * r[0] + Y * r[1]
      const qr = dx * r[0] + dy * r[1]
      const pu = X * u[0] + Y * u[1] + Z * u[2]
      const qu = dx * u[0] + dy * u[1] + dz * u[2]
      const pn = X * n[0] + Y * n[1] + Z * n[2]
      const qn = dx * n[0] + dy * n[1] + dz * n[2]
      const a = (-f.w / 2 - pr) / qr
      const b = (f.w / 2 - pr) / qr
      const c = -pu / qu
      const d = (f.h - pu) / qu
      const e = (-THICK - pn) / qn
      const g = -pn / qn
      const lr = Math.min(a, b)
      const lu = Math.min(c, d)
      const ln = Math.min(e, g)
      const lo = Math.max(lr, lu, ln, t0)
      if (!(lo < Math.min(Math.max(a, b), Math.max(c, d), Math.max(e, g), t1))) continue
      const U = (pr + qr * lo) / f.w + 0.5
      const W = 1 - (pu + qu * lo) / f.h
      if (f.oval && len(U * 2 - 1, W * 2 - 1) > 1) continue
      t1 = lo
      found = true
      frameT = lo
      frameOf = f
      frameU = U
      frameV = W
      frameSide = lo === ln ? (qn < 0 ? 1 : -1) : 0
    }
    return found
  }
  /** a frame and the photograph in it, where the ray met it */
  function framePaint(x, y, z) {
    const f = frameOf
    const { n } = f
    HIT[1] = Math.min(1.25, wallLight(x, y, z, n[0], n[1], n[2])) * (frameSide > 0 ? 1 : 0.6)
    if (frameSide < 0) { set(JET, 1.2); return LIT }
    // how far in from the edge, in the room's units
    const u = frameU * f.w
    const v = frameV * f.h
    const R = Math.min(f.w, f.h) / 2
    const inn = f.oval ? (1 - len(frameU * 2 - 1, frameV * 2 - 1)) * R : Math.min(u, f.w - u, v, f.h - v)
    if (frameSide === 0 || inn < f.rim) {
      // a rounded moulding: its upper and left sides catch the light
      const k = clamp(inn / f.rim, 0, 1)
      const out = f.oval ? -(frameU + frameV - 1) * 0.9 : inn === v || inn === u ? 0.5 : -0.5
      set(f.metal, 0.86 + out * (0.5 - k) * 0.9 + (k > 0.3 && k < 0.55 && frameSide ? 0.34 : 0) - (k > 0.86 ? 0.3 : 0))
      return LIT
    }
    // the print, in the size nearest to how large it is seen
    const seen = (Math.max(f.w, f.h) / frameT) * focal * 1.15
    const list = f.print
    let q = 0
    while (q < list.length - 1 && PHOTO >> (q + 1) >= seen) q++
    const N = PHOTO >> q
    const a = clamp(((u - f.rim) / (f.w - 2 * f.rim)) * N - 0.5, 0, N - 1.001)
    const b = clamp(((v - f.rim) / (f.h - 2 * f.rim)) * N - 0.5, 0, N - 1.001)
    const i = a | 0
    const j = b | 0
    const g = list[q]
    const o = j * N + i
    const top = g[o] + (g[o + 1] - g[o]) * (a - i)
    const low = g[o + N] + (g[o + N + 1] - g[o + N]) * (a - i)
    let w = (top + (low - top) * (b - j)) * 236
    // the frame's shadow on it, and the glass
    if (inn < f.rim + 0.03) w *= 0.72
    const s = frac(frameU * 0.8 + frameV * 0.55 + (x - me.x) * 0.12)
    if (s > 0.46 && s < 0.6) w += 13
    P[0] = w
    P[1] = w
    P[2] = w
    HIT[1] = clamp(HIT[1], 0.8, 1.04) // neither lost by candlelight nor bleached by the sun
    grey = true
    return LIT
  }
  /** the first of the things on the ray between t0 and t1, from the room (or from the balcony): −1 if none */
  let hitV = null
  let hitO = 0
  function thing(ox, oy, oz, dx, dy, dz, t0, t1, out) {
    let best = t1
    hitV = null
    for (let i = 0; i < nearN; i++) {
      if (rowNow < top[i] || rowNow > foot[i] || (isOut[i] === 1) !== out) continue
      const V = near[i]
      const t = march(V, ox, oy, oz, dx, dy, dz, t0, best)
      if (t >= 0) { best = t; hitV = V; hitO = hitCell }
      if (V.frames && frameHit(V.frames, ox, oy, oz, dx, dy, dz, t0, best)) { best = frameT; hitV = V; hitO = -1 }
    }
    return hitV ? best : -1
  }
  /** the light on the room's walls and ceiling at (x, y, z), a surface facing (nx, ny, nz) */
  function wallLight(x, y, z, nx, ny, nz) {
    let a = 0
    let b = 0
    if (day > 0) {
      const low = Math.exp(-((y - 5) ** 2) / 60 - z / 9) // the sun on the floor, thrown back up
      a = 0.58 + windowLight(x, y, z, nx, ny, nz) * 0.95 + low * 0.2 + (y < 0.01 ? 0.05 : 0)
      if (nx * SX - ny + nz * SZ > 0 && sunAt(x, y, z)) a += 0.7
    }
    if (day < 1) b = 0.32 + lampLight(x, y, z, nx, ny, nz)
    // dimmer into the corners
    const e = Math.min(ny ? HX - Math.abs(x) : 9, nx ? Math.min(y, LD - y) : 9, nz ? 9 : H - z)
    return (a * day + b * (1 - day)) * (e < 1.4 ? 0.84 + 0.16 * (e / 1.4) : 1)
  }

  const ROOM = 0
  const RECESS = 1 // in the thickness of the wall, at the French window
  const OUT = 2
  /** follow a ray to whatever it ends on: sets P and HIT, and says how it is lit */
  function shoot(ox, oy, oz, dx, dy, dz, h) {
    let zone = oy > 0 ? ROOM : oy > -DEEP ? RECESS : OUT
    let t = 0
    // a ray dead ahead has no slope across: it counts as leaning the way the tests below take it
    const idx = 1 / (Math.abs(dx) < 1e-9 ? (dx > 0 ? 1e-9 : -1e-9) : dx)
    const idy = 1 / (Math.abs(dy) < 1e-9 ? (dy > 0 ? 1e-9 : -1e-9) : dy)
    const idz = 1 / (Math.abs(dz) < 1e-9 ? (dz > 0 ? 1e-9 : -1e-9) : dz)
    for (let n = 0; n < 5; n++) {
      if (zone === ROOM) {
        const tx = ((dx > 0 ? HX : -HX) - ox) * idx
        const ty = ((dy > 0 ? LD : 0) - oy) * idy
        const tz = ((dz > 0 ? H : 0) - oz) * idz
        const tm = Math.min(tx, ty, tz)
        const tv = thing(ox, oy, oz, dx, dy, dz, t, tm, false)
        if (tv >= 0) { HIT[0] = tv; return voxPaint(hitV, hitO) }
        const x = ox + dx * tm
        const y = oy + dy * tm
        const z = oz + dz * tm
        HIT[0] = tm
        if (tm === tz) {
          if (dz > 0) { ceiling(x, y); HIT[1] = wallLight(x, y, H, 0, 0, -1); return LIT }
          terrazzo(x, y)
          const o = clamp(Math.round(y / FG), 0, FNY - 1) * FNX + clamp(Math.round((x + HX) / FG), 0, FNX - 1)
          HIT[1] = floorDay[o] * day + floorNight[o] * (1 - day)
          if (dy < 0 && day > 0) {
            // the polish takes a soft sheen of the windows, no more than that
            const w = Math.abs(x - dx * idy * y)
            const up = dz * idy * y
            const c = clamp((2.4 - w) / 1.2, 0, 1) * clamp((9.6 - up) / 2, 0, 1)
            const s = clamp((2.3 - Math.abs(w - SIDE)) / 1.2, 0, 1) * clamp((up - 2.4) / 1.2, 0, 1) * clamp((9.6 - up) / 2, 0, 1) * 0.6
            const k = (c + s) * day * (0.2 + 0.25 * clamp(1 + (dz / h) * 1.6, 0, 1))
            P[0] += (206 - P[0]) * k; P[1] += (222 - P[1]) * k; P[2] += (232 - P[2]) * k
            HIT[1] += k * 0.5
          }
          return LIT
        }
        if (tm === tx) { sideWall(dx > 0, y, z); HIT[1] = wallLight(x, y, z, dx > 0 ? -1 : 1, 0, 0); return LIT }
        if (dy > 0) { doorWall(x, z); HIT[1] = wallLight(x, y, z, 0, -1, 0); return LIT }
        if (opening(x, z)) { zone = RECESS; t = tm; continue }
        const w = Math.abs(x) - SIDE
        if (z > SILL && opening(w, z)) return casementBay(ox, oy, oz, dx, dy, dz, h, tm, x > 0 ? SIDE : -SIDE, idx, idy, idz)
        lakeWall(x, z)
        HIT[1] = wallLight(x, 0, z, 0, 1, 0)
        return LIT
      }
      if (zone === RECESS) {
        const tx = ((dx > 0 ? OW : -OW) - ox) * idx
        const ty = ((dy > 0 ? 0 : -DEEP) - oy) * idy
        const tz = ((dz > 0 ? OZ : 0) - oz) * idz
        let tm = Math.min(tx, ty, tz)
        // the leaves of the window, folded back either side
        const side = dx > 0 ? DW : -DW
        const tl = (side - ox) * idx
        if (tl > t && tl < tm) {
          const y = oy + dy * tl
          const z = oz + dz * tl
          const u = (-y / DEEP) * 1.5
          if (z < DZ - 0.1 && (u < 0.16 || u > 1.34 || z < 1.5 || z > DZ - 0.45 || Math.abs(u - 0.75) < 0.04 || Math.abs(frac(z / 0.95) - 0.5) < 0.045)) {
            HIT[0] = tl
            set(STUCCO, z < 1.5 && z > 0.4 && u > 0.35 && u < 1.15 ? 0.84 : 0.74)
            HIT[1] = 0.62 * day + 0.5 * (1 - day)
            return LIT
          }
        }
        HIT[0] = tm
        if (tm === ty) {
          const x = ox + dx * tm
          const z = oz + dz * tm
          if (dy > 0) { zone = ROOM; t = tm; continue }
          if (Math.abs(x) < DW && z < DZ) { zone = OUT; t = tm; continue }
          set(STUCCO, 0.9)
          HIT[1] = 0.5 * day + 0.5 * (1 - day)
          return LIT
        }
        reveal(tm === tz ? (dz > 0 ? 1 : 2) : 0, oy + dy * tm, oz + dz * tm, ox + dx * tm, dx > 0)
        return LIT
      }
      // OUT, on the balcony
      const back = dy > 0 ? (-DEEP - oy) * idy : 1e9
      const foot = dz < 0 ? -oz * idz : 1e9
      const tv = thing(ox, oy, oz, dx, dy, dz, t, Math.min(back, foot), true)
      if (tv >= 0) { HIT[0] = tv; return voxPaint(hitV, hitO) }
      if (foot < back) {
        const x = ox + dx * foot
        const y = oy + dy * foot
        if (Math.abs(x) < BX + 0.5 && y > BY) {
          HIT[0] = foot
          mix(C_206_194_168, C_226_216_192, noise(x * 2, y * 2))
          if (Math.abs(frac(x * 0.5) - 0.5) > 0.48 || Math.abs(frac(y * 0.5) - 0.5) > 0.48) set(C_168_154_128)
          dusk(P[0] * 0.24 + 6, P[1] * 0.26 + 10, P[2] * 0.36 + 26)
          HIT[1] = 1
          return GLOW
        }
      }
      if (dy > 0) {
        const x = ox + dx * back
        const z = oz + dz * back
        if (Math.abs(x) < DW && z > 0 && z < DZ) { zone = RECESS; t = back; continue }
        if (Math.abs(x) < 13.5 && z < 15) {
          HIT[0] = back
          facade(x, z)
          HIT[1] = 1
          return GLOW
        }
      }
      HIT[0] = 1e6
      outside(ox, oy, oz, dx, dy, dz, h)
      return GLOW
    }
    return LIT
  }
  /** the sides of a window's recess (what 0), its soffit (1) or its floor (2) */
  function reveal(what, y, z, x, right) {
    const u = -y / DEEP // out through the wall
    if (what === 0) {
      const k = Math.min(u, 1 - u) > 0.16 ? panel((u - 0.5) * 1.5, z % 3.3, 0.5, 0.25, 3.05) : 0
      if (k !== 2) {
        set(k ? CREAM_HI : CREAM)
        // a little arabesque down the middle of each
        const a = Math.abs(u - 0.5) * 1.5
        if (k && Math.abs(a - 0.16 * Math.abs(Math.sin(z * 2.9))) < 0.045) set(CREAM_DK)
      }
      HIT[1] = (0.62 + 0.45 * u + (right ? 0.12 : 0)) * day + 0.42 * (1 - day)
    } else if (what === 1) {
      set(CREAM_HI)
      HIT[1] = (0.55 + 0.3 * u) * day + 0.4 * (1 - day)
    } else {
      mix(C_188_172_144, C_214_200_172, noise(x * 2, y * 2))
      HIT[1] = (Math.abs(x + SX * (y + DEEP)) < DW ? 1.35 : 0.7) * day + 0.4 * (1 - day)
    }
  }
  /** the ray has gone in at a casement's recess, whose middle is cx */
  function casementBay(ox, oy, oz, dx, dy, dz, h, t0, cx, idx, idy, idz) {
    const tx = (cx + (dx > 0 ? OW : -OW) - ox) * idx
    const ty = (-DEEP - oy) * idy
    const tz = ((dz > 0 ? OZ : SILL) - oz) * idz
    const tm = Math.min(tx, ty, tz)
    HIT[0] = tm
    if (tm !== ty) {
      const what = tm === tz ? (dz > 0 ? 1 : 2) : 0
      reveal(what, oy + dy * tm, oz + dz * tm, ox + dx * tm, dx > 0)
      if (what === 2) set(OAK, 1.1)
      return LIT
    }
    const k = casement(ox + dx * tm - cx, oz + dz * tm)
    if (k) {
      set(STUCCO, k === 1 ? 0.82 : 0.5)
      HIT[1] = 0.56 * day + 0.5 * (1 - day)
      return LIT
    }
    HIT[0] = 1e6
    outside(ox, oy, oz, dx, dy, dz, h)
    // through old glass
    P[0] = P[0] * 0.94 + 8 * day; P[1] = P[1] * 0.95 + 8 * day; P[2] = P[2] * 0.95 + 8 * day
    return GLOW
  }

  let zb = new Float32Array(0)
  let waves = new Int32Array(0) // the pixels that show the lake
  let wavesN = 0
  let grooves = new Int32Array(0) // … and those that show the record
  let turned = new Float32Array(0) // where round it each of them is (see disc)
  let groovesN = 0
  /** the salon at W × H into fb, and the depth of each pixel into zb */
  function draw(fb, W, H, night, zb, waves) {
    day = 1 - clamp(night, 0, 1)
    focal = Math.max(W, H * 0.75) / 2 / Math.tan(0.62)
    midRow = H * 0.54
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    const plane = W / 2 / focal
    const rx = -fy * plane
    const ry = fx * plane
    const ox = me.x
    const oy = me.y
    let nw = 0
    groovesN = 0
    for (let col = 0; col < W; col++) {
      const cam = (2 * (col + 0.5)) / W - 1
      const dx = fx + rx * cam
      const dy = fy + ry * cam
      const h = len(dx, dy)
      farShore(dx, dy)
      // the things this column passes over
      nearN = 0
      for (let i = 0; i < things.length; i++) {
        const V = things[i]
        const ix = 1 / (Math.abs(dx) < 1e-9 ? 1e-9 : dx)
        const iy = 1 / (Math.abs(dy) < 1e-9 ? 1e-9 : dy)
        const a = (V.x0 - ox) * ix
        const b = (V.x0 + V.nx * V.g - ox) * ix
        const c = (V.y0 - oy) * iy
        const d = (V.y0 + V.ny * V.g - oy) * iy
        const lo = Math.max(Math.min(a, b), Math.min(c, d), 0)
        const hi = Math.min(Math.max(a, b), Math.max(c, d))
        if (lo >= hi) continue
        const up = V.z0 + V.nz * V.g - EYE
        const low = V.z0 - EYE
        const l = Math.max(lo, 0.01)
        top[nearN] = Math.floor(midRow - (up / (up > 0 ? l : hi)) * focal) - 1
        foot[nearN] = Math.ceil(midRow - (low / (low < 0 ? l : hi)) * focal) + 1
        isOut[nearN] = i === things.length - 1 ? 1 : 0
        near[nearN++] = V
      }
      for (let row = 0; row < H; row++) {
        const dz = (midRow - row - 0.5) / focal
        wet = false
        disc = 0
        grey = false
        rowNow = row
        const how = shoot(ox, oy, EYE, dx, dy, dz, h)
        const o = row * W + col
        zb[o] = HIT[0]
        if (wet) waves[nw++] = o
        else if (disc > 0 && groovesN < grooves.length) { grooves[groovesN] = o; turned[groovesN++] = disc }
        let pr = P[0]
        let pg = P[1]
        let pb = P[2]
        if (how === LIT) {
          const w = HIT[1] > 1.7 ? 1.7 : HIT[1]
          // by day warm where the sun is and cooler in the shade; by night all candlelight
          if (grey) {
            // the eye makes up for the candlelight: only a little warm
            pr *= w * (1 + 0.02 * (1 - day))
            pg *= w * (1 - 0.03 * (1 - day))
            pb *= w * (0.97 - 0.13 * (1 - day))
          } else {
            pr *= w * (1.0 * day + 1.08 * (1 - day))
            pg *= w * ((0.95 + 0.02 * w) * day + (0.8 + 0.08 * w) * (1 - day))
            pb *= w * (0.9 * day + (0.56 + 0.14 * w) * (1 - day))
          }
        }
        fb[o] = ((255 << 24) | (clamp(pb, 0, 255) << 16) | (clamp(pg, 0, 255) << 8) | clamp(pr, 0, 255)) >>> 0
      }
    }
    if (day < 0.6) for (const [cx, cy] of CANDLES) halo(fb, W, H, CH.x + cx, CH.y + cy, CH.z + 0.14, 1.1, 0.5 * (1 - day), zb)
    return nw
  }

  /** a candle's glow, of radius rad (units), on whatever is not in front of it, in dithered steps */
  function halo(fb, W, H, x, y, z, rad, k, zb) {
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    const ex = x - me.x
    const ey = y - me.y
    const tz = ex * fx + ey * fy
    if (tz < 0.5) return
    const sc = W / 2 + ((-ex * fy + ey * fx) / tz) * focal
    const sr = midRow - ((z - EYE) / tz) * focal
    const p = Math.max((rad * focal) / tz, 2)
    for (let row = Math.max(0, Math.floor(sr - p)); row <= Math.min(H - 1, Math.ceil(sr + p)); row++) {
      for (let col = Math.max(0, Math.floor(sc - p)); col <= Math.min(W - 1, Math.ceil(sc + p)); col++) {
        const q = len(col + 0.5 - sc, row + 0.5 - sr) / p
        const o = row * W + col
        if (q >= 1 || zb[o] < tz - 0.9) continue
        const h = Math.floor((1 - q) * (1 - q) * k * 6 + BAYER[(row & 3) * 4 + (col & 3)] / 16) / 6
        if (h <= 0) continue
        const v = fb[o]
        fb[o] = ((255 << 24) | (Math.min(255, ((v >> 16) & 255) + 58 * h) << 16) | (Math.min(255, ((v >> 8) & 255) + 150 * h) << 8) | Math.min(255, (v & 255) + 230 * h)) >>> 0
      }
    }
  }

  /** the lake glinting: a few of its pixels catch the light, others each time */
  function glint(fb, now) {
    const up = 26 + 34 * day
    for (let i = 0; i < wavesN; i++) {
      const o = waves[i]
      const h = hash(o, 11)
      const s = frac(h * 7 + now * 0.07)
      if (h > 0.13 || s > 0.3) continue
      const v = fb[o]
      fb[o] = ((255 << 24) | (Math.min(255, ((v >> 16) & 255) + up) << 16) | (Math.min(255, ((v >> 8) & 255) + up) << 8) | Math.min(255, (v & 255) + up)) >>> 0
    }
  }

  /** the record going round, 78 turns a minute: a scratch of light on it, and the printing on its label */
  function spin(fb, now) {
    for (let i = 0; i < groovesN; i++) {
      const label = turned[i] >= 3
      const a = frac(turned[i] - now * 1.3)
      if (label ? a > 0.5 : a > 0.09 && Math.abs(a - 0.55) > 0.045) continue
      const v = fb[grooves[i]]
      const k = label ? 0.62 : 1
      const up = label ? 0 : 38
      fb[grooves[i]] = ((255 << 24) | (Math.min(255, ((v >> 16) & 255) * k + up) << 16) | (Math.min(255, ((v >> 8) & 255) * k + up) << 8) | Math.min(255, (v & 255) * k + up)) >>> 0
    }
  }

  // As in the crypt: a fixed count of pixels scaled up to the screen, drawn again only when he moves or the
  // hour does; between times only the lake glints, five times a second, and the record
  // turns while it plays, twelve times a second, each only while it is in sight.
  const PIXELS = 36000
  let picture = new Uint32Array(0)
  let moving = new Uint32Array(0)
  let scaled = new Uint32Array(0)
  let pw = 0
  let ph = 0
  let sW = 0
  let sH = 0
  let fX = NaN
  let fY = NaN
  let fYaw = NaN
  let fNight = -1
  let tick = -1
  let beat = -1

  function render(fb, W, H, night) {
    const s = Math.min(1, Math.sqrt(PIXELS / (W * H)))
    const w = Math.max(8, Math.round(W * s))
    const h = Math.max(8, Math.round(H * s))
    let fresh = false
    if (pw !== w || ph !== h || sW !== W || sH !== H) {
      picture = new Uint32Array(w * h)
      moving = new Uint32Array(w * h)
      zb = new Float32Array(w * h)
      waves = new Int32Array(w * h)
      grooves = new Int32Array(w * h)
      turned = new Float32Array(w * h)
      scaled = new Uint32Array(W * H)
      pw = w
      ph = h
      sW = W
      sH = H
      fX = NaN
    }
    const nq = Math.round(clamp(night, 0, 1) * 30) / 30
    if (me.x !== fX || me.y !== fY || me.yaw !== fYaw || nq !== fNight) {
      fX = me.x
      fY = me.y
      fYaw = me.yaw
      fNight = nq
      wavesN = draw(picture, w, h, nq, zb, waves)
      fresh = true
    }
    const now = Math.floor(clock * 5)
    const turn = playing && groovesN > 0 ? Math.floor(clock * 12) : -1
    if (fresh || (wavesN > 0 && now !== tick) || turn !== beat) {
      tick = now
      beat = turn
      moving.set(picture)
      glint(moving, now)
      if (turn >= 0) spin(moving, turn / 12)
      if (w === W && h === H) scaled.set(moving)
      else {
        for (let row = 0; row < H; row++) {
          const sy = Math.min(h - 1, ((row * h) / H) | 0) * w
          const dy = row * W
          for (let col = 0; col < W; col++) scaled[dy + col] = moving[sy + Math.min(w - 1, ((col * w) / W) | 0)]
        }
      }
    }
    fb.set(scaled)
  }

  /** build the salon a piece at a time while he is still outside, then draw it small a few times, so the
   * browser has made its code quick before anyone walks in. It starts after the crypt has done the same. */
  const VIEWS = [[0, LD - 2, 0], [0, 10, 0.5], [0, 10, -0.5], [0, 3, Math.PI], [0, -3.6, 0], [0, -3.6, 2.6], [-6, 16, 0.9], [6, 16, -0.9], [0, 9, 1.6], [0, 9, -1.6]]
  let warmed = 0
  function warm() {
    if (fX === fX) return // he is in already
    if (prepare() && warmed < VIEWS.length) {
      const w = 150
      const h = 96
      const keep = { x: me.x, y: me.y, yaw: me.yaw }
      const [x, y, yaw] = VIEWS[warmed]
      Object.assign(me, { x, y, yaw })
      draw(new Uint32Array(w * h), w, h, warmed++ & 1, new Float32Array(w * h), new Int32Array(w * h))
      Object.assign(me, keep)
    }
    if (warmed < VIEWS.length) window.setTimeout(warm, ready ? 150 : 40)
  }
  if (typeof window !== 'undefined') window.setTimeout(warm, 12000)

  return {
    enter, step, render, me, prepare, loudness,
    get nearGramophone() { return nearGramophone() },
    /** whether the record is turning */
    get playing() { return playing },
    set playing(on) { playing = on },
  }
}
