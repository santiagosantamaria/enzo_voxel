import { charWidth, glyphInk, measure } from './pixel-font.ts'

// Under the chapel: a catacomb with the tomb of an unknown soldier, seen in first person. The door opens on a
// landing with the daylight behind; steps cut in the tufa go down to a passage with burial niches in three
// tiers either side, and the passage opens into a round crypt under a coffered dome. The crypt is lined with
// red marble, with a shell-headed niche in each bay: a lit candelabrum in every other one, an urn in the rest.
// In the middle stands the tomb: a red marble pedestal with a black sarcophagus on it, a soldier's helmet in
// a laurel wreath on the lid and his cloak over one end, a mourning woman in marble at each corner, and
// before it a flame that never goes out.
//
// It has its own renderer, a ray tracer. The crypt is a cylinder under half an ellipsoid, the passage a run
// of three vaulted lengths (level, stairs, level), and each niche a half cylinder under a quarter sphere: a
// ray finds where it leaves the one it is in, and goes on where that is an opening. The tomb, the candelabra
// and the urns are voxels (`Vox`), marched through cell by cell, with a leap across
// whatever is empty (each cell knows how far the nearest full one is).
// The light on a voxel is worked out once, the first time it is seen, with its shadows, and kept.
//
// Units are the world's: the man is about 5.5 tall. The middle of the crypt is (0, 0) at floor height 0, and
// the door is at +y, 8 higher. Forward is (sin yaw, −cos yaw), as outside.

const R = 13 // the crypt: its radius …
const ZC = 9 // … where the dome springs …
const DH = 7 // … and the dome's rise
const NR = 2.1 // a niche: its radius …
const NF = 2.4 // … its floor …
const NS = 6.2 // … and where its shell springs
const CW = 2.5 // the passage: half its width …
const CS = 4.2 // … where its vault springs …
const CV = 2.2 // … and the vault's rise
const Y0 = Math.sqrt(R * R - CW * CW) // where it opens into the crypt
const Y1 = 27 // the foot of the stairs
const Y2 = 43 // their head: a step up every unit
const YE = 48 // the wall with the door
const RISE = 0.5
const TOP = (Y2 - Y1) * RISE
const DOOR_HW = 1.5
const DOOR_H = 5.6
const EYE = 4.4
const BODY = 0.85
const WALK = 9
const TURN = 2.1

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const frac = (v) => v - Math.floor(v)
const len = (a, b) => Math.sqrt(a * a + b * b)
const smooth = (t) => t * t * (3 - 2 * t)
function hash(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}
// smooth noise, 0 to 1, kept in a table that repeats every 16 units: it is asked for several times a pixel
const NOISE = new Float32Array(256 * 256)
for (let y = 0; y < 256; y++) {
  for (let x = 0; x < 256; x++) {
    const i = x >> 4
    const j = y >> 4
    const u = smooth((x & 15) / 16)
    const v = smooth((y & 15) / 16)
    const a = hash(i, j)
    const b = hash((i + 1) & 15, j)
    const c = hash(i, (j + 1) & 15)
    const d = hash((i + 1) & 15, (j + 1) & 15)
    NOISE[(y << 8) | x] = a + (b - a) * u + (c - a + (a - b - c + d) * u) * v
  }
}
const noise = (x, y) => NOISE[((Math.floor(y * 16) & 255) << 8) | (Math.floor(x * 16) & 255)]
/** the height of the ground along the passage, taken as a ramp on the stairs */
const ground = (y) => (y <= Y1 ? 0 : y >= Y2 ? TOP : (y - Y1) * RISE)

// ── colours ──
const ROSSO = [176, 92, 62]
const ROSSO_HI = [216, 150, 112]
const PORPH = [104, 40, 36]
const PORPH_HI = [142, 70, 60]
const PALE = [214, 200, 174]
const PALE_DK = [168, 150, 124]
const OCHRE = [192, 134, 74]
const OCHRE_HI = [224, 176, 112]
const SLATE = [62, 58, 58]
const SLATE_HI = [104, 98, 94]
const BLACK = [34, 31, 34]
const GOLD = [214, 166, 78]
const GOLD_DK = [140, 100, 44]
const SHELL = [246, 196, 104]
const TUFA = [150, 118, 84]
const TUFA_DK = [104, 78, 54]
const SLAB = [198, 182, 152]
const RED_INK = [150, 58, 40]
const IRON = [48, 44, 44]
const INK = [52, 34, 26]
const DARK = [26, 20, 18]
const FLAME = [255, 236, 170]

// ── voxels ──
const PORPHYRY = 1
const RED = 2
const STONE = 3
const MARBLE = 4
const EBONY = 5
const GILT = 6
const BRONZE = 7
const CLOAK = 8
const STEEL = 9
const LAUREL = 10
const PLAQUE = 11
const FERRUM = 12
const GLOBE = 13
const EMBER = 14
const VC = [
  null, PORPH, ROSSO, PALE, [224, 210, 184], [46, 43, 48], GOLD, [96, 74, 48], [82, 76, 54],
  [104, 112, 104], [98, 116, 62], [226, 214, 188], [74, 62, 52], [255, 238, 190], [255, 150, 60],
]
const FAR = 24 // cells: as far as the way to the nearest full cell is counted

class Vox {
  constructor(g, x0, x1, y0, y1, z0, z1) {
    this.g = g
    this.x0 = x0
    this.y0 = y0
    this.z0 = z0
    this.nx = Math.ceil((x1 - x0) / g)
    this.ny = Math.ceil((y1 - y0) / g)
    this.nz = Math.ceil((z1 - z0) / g)
    this.d = new Uint8Array(this.nx * this.ny * this.nz)
    this.away = new Uint8Array(this.d.length) // how many cells away the nearest full one is, 0 in a full one
    this.light = new Uint8Array(this.d.length) // the light on each, 0 until it is seen
  }
  /** fn(x, y, z) over the cells of a block: a material, 0 to leave the cell as it is, or -1 to empty it */
  fill(x0, x1, y0, y1, z0, z1, fn) {
    const { g, nx, ny, nz } = this
    const i0 = Math.max(0, Math.floor((x0 - this.x0) / g))
    const i1 = Math.min(nx, Math.ceil((x1 - this.x0) / g))
    const j0 = Math.max(0, Math.floor((y0 - this.y0) / g))
    const j1 = Math.min(ny, Math.ceil((y1 - this.y0) / g))
    const k0 = Math.max(0, Math.floor((z0 - this.z0) / g))
    const k1 = Math.min(nz, Math.ceil((z1 - this.z0) / g))
    for (let k = k0; k < k1; k++) {
      const z = this.z0 + (k + 0.5) * g
      for (let j = j0; j < j1; j++) {
        const y = this.y0 + (j + 0.5) * g
        for (let i = i0; i < i1; i++) {
          const m = fn(this.x0 + (i + 0.5) * g, y, z)
          if (m) this.d[(k * ny + j) * nx + i] = m < 0 ? 0 : m
        }
      }
    }
  }
  /** count from each empty cell to the nearest full one, corners and all, in two sweeps */
  *done() {
    const { nx, ny, nz, d, away: w } = this
    for (let o = 0; o < w.length; o++) w[o] = d[o] ? 0 : FAR
    const N9 = []
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (c * 9 + b * 3 + a < 0) N9.push([a, b, c])
    const step = N9.map(([a, b, c]) => (c * ny + b) * nx + a)
    for (const dir of [1, -1]) {
      for (let q = 0; q < w.length; q++) {
        const o = dir > 0 ? q : w.length - 1 - q
        if ((q & 0x1ffff) === 0x1ffff) yield
        let v = w[o]
        if (v < 2) continue
        const i = o % nx
        const j = ((o / nx) | 0) % ny
        const k = (o / (nx * ny)) | 0
        const inner = i > 0 && j > 0 && k > 0 && i < nx - 1 && j < ny - 1 && k < nz - 1
        for (let m = 0; m < 13; m++) {
          if (!inner) {
            const x = i + dir * N9[m][0]
            const y = j + dir * N9[m][1]
            const z = k + dir * N9[m][2]
            if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue
          }
          const t = w[o + dir * step[m]] + 1
          if (t < v) v = t
        }
        w[o] = v
      }
    }
  }
}

let hitCell = 0 // the cell march() stopped at
/** along (ox, oy, oz) + t (dx, dy, dz) from t0 to t1, the t of the first cell of V that holds something, or -1 */
function march(V, ox, oy, oz, dx, dy, dz, t0, t1) {
  const { nx, ny, nz, away } = V
  const q = 1 / V.g
  const px = (ox - V.x0) * q
  const py = (oy - V.y0) * q
  const pz = (oz - V.z0) * q
  dx *= q
  dy *= q
  dz *= q
  const ix = 1 / (Math.abs(dx) < 1e-9 ? 1e-9 : dx)
  const iy = 1 / (Math.abs(dy) < 1e-9 ? 1e-9 : dy)
  const iz = 1 / (Math.abs(dz) < 1e-9 ? 1e-9 : dz)
  let a = -px * ix
  let c = (nx - px) * ix
  let lo = a < c ? a : c
  let hi = a < c ? c : a
  a = -py * iy
  c = (ny - py) * iy
  lo = Math.max(lo, a < c ? a : c)
  hi = Math.min(hi, a < c ? c : a)
  a = -pz * iz
  c = (nz - pz) * iz
  lo = Math.max(lo, a < c ? a : c, t0)
  hi = Math.min(hi, a < c ? c : a, t1)
  if (lo >= hi) return -1
  let t = lo
  let i = clamp(Math.floor(px + dx * t), 0, nx - 1)
  let j = clamp(Math.floor(py + dy * t), 0, ny - 1)
  let k = clamp(Math.floor(pz + dz * t), 0, nz - 1)
  for (let n = 0; n < 700; n++) {
    const o = (k * ny + j) * nx + i
    const s = away[o]
    if (s === 0) {
      hitCell = o
      return t
    }
    // nothing is nearer than s cells: on to the edge of the empty cube round this one
    const tx = ((ix > 0 ? i + s : i - s + 1) - px) * ix
    const ty = ((iy > 0 ? j + s : j - s + 1) - py) * iy
    const tz = ((iz > 0 ? k + s : k - s + 1) - pz) * iz
    if (tx < ty && tx < tz) {
      t = tx
      i = ix > 0 ? i + s : i - s
      if (s > 1) { j = Math.floor(py + dy * t); k = Math.floor(pz + dz * t) }
    } else if (ty < tz) {
      t = ty
      j = iy > 0 ? j + s : j - s
      if (s > 1) { i = Math.floor(px + dx * t); k = Math.floor(pz + dz * t) }
    } else {
      t = tz
      k = iz > 0 ? k + s : k - s
      if (s > 1) { i = Math.floor(px + dx * t); j = Math.floor(py + dy * t) }
    }
    if (t >= hi || i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return -1
  }
  return -1
}

/** how near (x, y, z) is to the line from a to b */
function seg(x, y, z, ax, ay, az, bx, by, bz) {
  const ux = bx - ax
  const uy = by - ay
  const uz = bz - az
  const t = clamp(((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1)
  const ex = x - ax - ux * t
  const ey = y - ay - uy * t
  const ez = z - az - uz * t
  return Math.sqrt(ex * ex + ey * ey + ez * ez)
}

// ── the mourners ──
// a woman in a long robe and a veil, her head bowed: a across, d forward, h up from her feet, 4.1 tall.
// pose 0 holds a wreath before her in both hands, pose 1 rests both on the hilt of a sword, point down
const ROBE = [[0, 0.74], [0.3, 0.68], [1.4, 0.55], [2.2, 0.5], [2.75, 0.39], [3.15, 0.47], [3.38, 0.36], [3.5, 0.17]]
function robeR(h) {
  for (let i = 1; i < ROBE.length; i++) {
    if (h <= ROBE[i][0]) {
      const [h0, r0] = ROBE[i - 1]
      const t = smooth((h - h0) / (ROBE[i][0] - h0))
      return r0 + (ROBE[i][1] - r0) * t
    }
  }
  return 0
}
function mourner(a, d, h, pose) {
  const sway = 0.07 * Math.sin(h * 1.5) // her weight on one foot
  const x = a - sway
  // her head, bowed: a brow, eyes closed in their sockets, a nose, a mouth and a chin
  const f = d - 0.1 + (h - 3.8) * 0.28 // forward in the face, which leans down
  const u = h - 3.78 + (d - 0.1) * 0.2
  const X = Math.abs(x)
  if (u > -0.36 && u < 0.4) {
    const w = 0.235 - Math.max(0, -u) * 0.3
    let front = 0.27 - Math.max(0, -u - 0.2) * 0.3
    if (X < 0.045 && u < 0.07 && u > -0.09) front += 0.07
    else if (X > 0.05 && X < 0.17 && u > 0.0 && u < 0.09) front -= 0.075
    else if (X < 0.09 && u > -0.19 && u < -0.145) front -= 0.05
    if ((x / w) ** 2 + (f / (f > 0 ? front : 0.27)) ** 2 + (u / 0.36) ** 2 < 1) return MARBLE
  }
  // the veil: over the crown and behind the face, falling to the shoulders
  if (h > 2.9) {
    const low = Math.max(0, 3.75 - h)
    const v = (x / (0.33 + low * 0.34)) ** 2 + ((d + 0.03) / (0.36 + low * 0.1)) ** 2 + (Math.max(0, h - 3.76) / 0.45) ** 2
    if (v < 1 && (v > 0.6 || d < -0.05) && (d < 0.09 - low * 0.1 + X * 0.25 || h > 4.08)) return MARBLE
  }
  if (len(x, d) < 0.14 && h > 3.2 && h < 3.6) return MARBLE
  // arms: shoulder, elbow, and the hands together in front
  const s = a < 0 ? -1 : 1
  const hand = pose ? 2.42 : 2.3
  if (seg(a, d, h, s * 0.4, 0, 3.2, s * 0.56, 0.12, 2.55) < 0.16) return MARBLE
  if (seg(a, d, h, s * 0.56, 0.12, 2.55, s * 0.09, 0.58, hand) < 0.115) return MARBLE
  // the sleeves fall from the forearms
  if (h < 2.5 && h > 1.75 && Math.abs(Math.abs(a) - 0.45 - 0.03 * Math.sin(d * 24)) < 0.07 && d > 0 && d < 0.44 - (2.5 - h) * 0.25) return MARBLE
  if (pose) {
    if (Math.abs(a) < 0.065 && Math.abs(d - 0.7) < 0.04 && h < 2.2) return STEEL
    if (Math.abs(a) < 0.32 && Math.abs(d - 0.7) < 0.06 && Math.abs(h - 2.17) < 0.055) return GILT
    if (len(a, d - 0.7) < 0.07 && h > 2.1 && h < 2.62) return GILT
  } else {
    const q = len(a, h - 1.95)
    if (Math.abs(d - 0.7) < 0.08 && Math.abs(q - 0.38) < 0.085 + 0.035 * Math.sin(Math.atan2(h - 1.95, a) * 14)) return LAUREL
  }
  // the robe, in folds that fall from the hip, and a mantle wound across it
  let r = robeR(h)
  if (r <= 0) return 0
  const e = d * 1.18
  const th = Math.atan2(e, x)
  if (h < 2.7) {
    const k = Math.min(1, (2.7 - h) * 1.2)
    r += (0.05 * Math.sin(th * 11 + Math.sin(h * 1.3) * 0.9) + 0.022 * Math.sin(th * 23 + 1)) * k
  }
  const wrap = h - 1.85 - x * 0.9
  if (wrap > 0 && wrap < 0.8) r += 0.05 + 0.025 * Math.sin(wrap * 24)
  return x * x + e * e < r * r ? MARBLE : 0
}

// ── the tomb ──
const BOWL_Y = 6.1 // the flame's bronze bowl stands before it
const FLAME_Z = 2.25
const PH = 2.9 // the height of the mourners' plinths
const SPLIT = 35 / 12 // where the tomb's lower block of voxels ends and the upper one begins
const PX = 3.9
const PY = 2.9
/** the sarcophagus: a tub with swelling sides, its lid with a moulded edge and sloping sides */
function sarcophagus(x, y, z) {
  const X = Math.abs(x)
  const Y = Math.abs(y)
  if (z < 5.7 || z > 8.3) return false
  if (z < 7.5) {
    const k = Math.pow((z - 5.7) / 1.8, 0.6)
    const w = 2.2 + 0.5 * k
    const d = 1.1 + 0.45 * k
    return X < w && Y < d && len(Math.max(0, X - w + 0.45), Math.max(0, Y - d + 0.45)) < 0.45
  }
  if (z < 7.78) return X < 2.95 && Y < 1.8
  const s = z - 7.78
  return X < 2.75 - s * 1.1 && Y < 1.6 - s * 1.6
}
/** the tomb in pieces, each in a block that fits it closely, so little empty space is marched through: the
 * steps and plinths, the pedestal and what is on it, the flame's bowl, and the four mourners on a finer grid */
function* buildTomb() {
  const parts = [
    new Vox(1 / 12, -5.42, 5.42, -4.42, 4.42, 0, SPLIT),
    new Vox(1 / 12, -3.42, 3.42, -2.67, 2.67, SPLIT, 9.05), // its cells line up with those under it
    new Vox(1 / 12, -1, 1, BOWL_Y - 1, BOWL_Y + 1, 0, 2.3),
  ]
  const V = { fill: (...a) => parts.forEach((v) => v.fill(...a)) }
  V.fill(-5.4, 5.4, -4.4, 4.4, 0, 0.7, (x, y, z) => (z < 0.35 || (Math.abs(x) < 5.1 && Math.abs(y) < 4.1) ? PORPHYRY : 0))
  yield
  // the pedestal: a dark foot, a red marble die, a cornice that steps out
  V.fill(-3.4, 3.4, -2.6, 2.6, 0.7, 5.2, (x, y, z) => {
    const o = z < 1.5 ? 0.24 : z < 1.75 ? 0.24 - (z - 1.5) * 0.9 : z > 4.75 ? Math.floor((z - 4.75) * 6.5) * 0.11 : 0
    if (Math.abs(x) > 2.85 + o || Math.abs(y) > 2.05 + o) return 0
    return z < 1.5 ? PORPHYRY : z < 1.75 || z > 5.03 ? STONE : z > 4.75 ? PORPHYRY : RED
  })
  yield
  for (const s of [-1, 1]) {
    // a panel with the words on it, in a gilt frame, front and back, under two swags of laurel
    V.fill(-1.85, 1.85, s > 0 ? 2 : -2.3, s > 0 ? 2.3 : -2, 2, 3.75, (x, y, z) => {
      const e = Math.max(Math.abs(x) - 1.7, Math.abs(z - 2.875) - 0.74)
      return Math.abs(y) < (e > 0 ? 2.26 : 2.16) ? (e > 0 ? GILT : PLAQUE) : 0
    })
    V.fill(-2.5, 2.5, s > 0 ? 2 : -2.4, s > 0 ? 2.4 : -2, 3.8, 4.75, (x, y, z) => {
      const u = Math.abs(x) - 1.2
      const mid = 4.08 + 0.42 * (u / 1.15) ** 2
      const r = 0.17 - 0.05 * Math.abs(u) + 0.03 * Math.sin(u * 22)
      if (len(z - mid, (Math.abs(y) - 2.1) * 0.8) < r) return LAUREL
      return len(Math.abs(u) - 1.18, z - 4.55) < 0.14 && Math.abs(y) < 2.28 ? GILT : 0
    })
    // each end: a bronze wreath
    V.fill(s > 0 ? 2.8 : -3.1, s > 0 ? 3.1 : -2.8, -1, 1, 2.2, 4.2, (x, y, z) => {
      const r = len(y, z - 3.2)
      return Math.abs(r - 0.68) < 0.15 + 0.04 * Math.sin(Math.atan2(z - 3.2, y) * 16) ? LAUREL : 0
    })
    yield
  }
  // the sarcophagus on four bronze feet, with gilt straps, a gilt line round the lid, and a wreath in front
  V.fill(-2.7, 2.7, -1.7, 1.7, 5.2, 5.75, (x, y, z) => {
    const r = len(Math.abs(x) - 1.75, Math.abs(y) - 0.85)
    return r < 0.3 + 0.12 * Math.abs(z - 5.45) * 4 ? BRONZE : 0
  })
  V.fill(-3, 3, -1.9, 1.9, 5.7, 8.35, (x, y, z) => {
    if (!sarcophagus(x, y, z)) return 0
    const X = Math.abs(x)
    if (z > 7.6 && z < 7.7) return GILT
    if (z < 7.5 && Math.abs(X - 1.55) < 0.13 && Math.abs(y) > 0.9) return GILT
    return EBONY
  })
  V.fill(-0.7, 0.7, 1.3, 1.7, 6.0, 7.3, (x, y, z) => {
    // a gilt star
    const w = Math.atan2(x, z - 6.62)
    const c = Math.abs(frac((w / (2 * Math.PI)) * 5 + 0.5) - 0.5) * 2 // 0 along a point, 1 between two
    return len(x, z - 6.62) < 0.52 - 0.34 * Math.min(1, c * 1.25) ? GILT : 0
  })
  yield
  // the cloak, thrown over one end: it follows the lid and hangs down either side in folds
  V.fill(0.95, 2.5, -2.1, 2.1, 6, 8.6, (x, y, z) => {
    if (sarcophagus(x, y, z)) return 0
    const Y = Math.abs(y)
    const fold = 0.13 + 0.07 * Math.sin(x * 13 + Y * 1.5)
    if (z < 6.35 + 0.22 * Math.sin(x * 4.2 + (y > 0 ? 0 : 1.5)) + (x - 1.7) * 0.25) return 0
    if (x < 1.05 + 0.1 * Math.sin(z * 4) || x > 2.35) return 0
    if (z < 7.5) return Y > 1.62 && Y < 1.86 + fold * 0.7 ? CLOAK : 0
    return sarcophagus(x, y, z - fold) || sarcophagus(x, Math.max(0, Y - fold), z) ? CLOAK : 0
  })
  // the helmet, lying in a wreath of laurel on the lid
  V.fill(-1.1, 0.85, -0.95, 0.95, 8.2, 9.05, (x, y, z) => {
    const u = x + 0.2
    const h = z - 8.3
    if (h < 0) return 0
    const r = len(u, y)
    if (h < 0.24 && Math.abs(r - 0.74) < 0.13 + 0.04 * Math.sin(Math.atan2(y, u) * 15)) return LAUREL
    if (h < 0.17) return r < 0.62 ? STEEL : 0
    return (u / 0.47) ** 2 + (y / 0.52) ** 2 + ((h - 0.12) / 0.6) ** 2 < 1 ? STEEL : 0
  })
  // the plinths at the corners, each with a wreath in bronze, and a mourner on each looking out
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * PX
      const cy = sy * PY
      V.fill(cx - 1.12, cx + 1.12, cy - 1.12, cy + 1.12, 0.7, PH, (x, y, z) => {
        const o = z < 1.05 || z > PH - 0.22 ? 1.08 : z < 1.15 || z > PH - 0.32 ? 1.01 : 0.94
        return Math.abs(x - cx) < o && Math.abs(y - cy) < o ? STONE : 0
      })
      V.fill(cx - 0.8, cx + 0.8, cy - 1.12, cy + 1.12, 1.1, 2.6, (x, y, z) => {
        const d = (y - cy) * sy
        if (d < 0.9 || d > 1.06) return 0
        const r = len(x - cx, z - 1.86)
        if (Math.abs(r - 0.44) < 0.11 + 0.035 * Math.sin(Math.atan2(z - 1.86, x - cx) * 14)) return BRONZE
        return r < 0.12 ? BRONZE : 0
      })
      const pose = sx * sy > 0 ? 1 : 0
      const M = new Vox(1 / 20, cx - 0.9, cx + 0.9, cy - 0.9, cy + 0.9, PH, PH + 4.25)
      for (let q = 0; q < 5; q++) {
        // a fifth of her height at a time (17 cells)
        yield
        M.fill(cx - 1, cx + 1, cy - 1, cy + 1, PH + q * 0.85, PH + (q + 1) * 0.85, (x, y, z) => mourner((x - cx) * sx, (y - cy) * sy, z - PH, pose))
      }
      parts.push(M)
      yield
    }
  }
  // the bowl of the flame, bronze on a turned foot
  V.fill(-1, 1, BOWL_Y - 1, BOWL_Y + 1, 0, 2.3, (x, y, z) => {
    const r = len(x, y - BOWL_Y)
    if (z < 0.3) return r < 0.85 - (z > 0.18 ? 0.12 : 0) ? PORPHYRY : 0
    if (z < 1.45) return r < 0.2 + 0.32 * (1 - smooth(clamp((z - 0.3) / 0.6, 0, 1))) + (Math.abs(z - 1.1) < 0.1 ? 0.1 : 0) ? BRONZE : 0
    const out = 0.24 + 0.68 * Math.sqrt(clamp((z - 1.45) / 0.75, 0, 1))
    if (r > out) return 0
    if (z > 2.0 && r < out - 0.16) return z < 2.1 ? EMBER : 0
    return z > 2.12 ? GILT : BRONZE
  })
  for (const v of parts) { yield* v.done(); yield }
  return parts
}

/** an iron candelabrum: a round foot, a turned shaft, four arms and five lit globes. Its foot is at 0. */
function* buildLamp() {
  const V = new Vox(1 / 12, -1.4, 1.4, -1.4, 1.4, 0, 4.6)
  const at = (x, y, z) => {
    const r = len(x, y)
    if (z < 0.75) return r < (z < 0.2 ? 0.78 : z < 0.32 ? 0.66 : 0.5 - (z - 0.32) * 0.7) ? FERRUM : 0
    const X = Math.abs(x)
    const Y = Math.abs(y)
    const out = Math.max(X, Y)
    const off = Math.min(X, Y)
    if (len(len(out - 0.98, off), z - 3.45) < 0.3 || len(r, z - 4.12) < 0.33) return GLOBE
    if (z < 3.8) {
      const knob = Math.max(0, 0.17 - Math.abs(z - 1.15)) + Math.max(0, 0.2 - Math.abs(z - 2.1)) + Math.max(0, 0.24 - Math.abs(z - 2.75))
      if (r < 0.11 + knob) return FERRUM
    }
    // the arms: out and down in a curve, then up to the cup under each globe
    const zz = 2.72 - 0.28 * Math.sin((clamp(out, 0, 1) * Math.PI) / 1) + (out > 0.8 ? (out - 0.8) * 1.6 : 0)
    if (out < 1.02 && len(off, z - zz) < 0.085) return FERRUM
    if (len(out - 0.98, off) < 0.2 && z > 3.0 && z < 3.2) return GILT
    return 0
  }
  for (let q = 0; q < 4; q++) {
    // a quarter of its height at a time (14 cells)
    V.fill(-1.4, 1.4, -1.4, 1.4, (q * 14) / 12, ((q + 1) * 14) / 12, at)
    yield
  }
  yield* V.done()
  return V
}
/** a marble funerary urn with a lid, on a block */
function* buildUrn() {
  const V = new Vox(1 / 12, -1.2, 1.2, -1.2, 1.2, 0, 4)
  V.fill(-1.2, 1.2, -1.2, 1.2, 0, 4, (x, y, z) => {
    const r = len(x, y)
    if (z < 0.7) return Math.max(Math.abs(x), Math.abs(y)) < (z < 0.14 || z > 0.56 ? 0.9 : 0.78) ? PORPHYRY : 0
    let w
    if (z < 0.95) w = 0.5 - (z - 0.7) * 0.9
    else if (z < 1.2) w = 0.2
    else if (z < 2.6) w = 0.25 + 0.68 * Math.sin(clamp((z - 1.2) / 1.75, 0, 1) * Math.PI * 0.72)
    else if (z < 2.85) w = 0.5
    else if (z < 3.0) w = 0.66
    else w = 0.6 * Math.sqrt(Math.max(0, 1 - ((z - 3) / 0.55) ** 2))
    if (z > 3.4 && len(r, z - 3.62) < 0.16) return GILT
    if (z > 1.4 && z < 2.3) w += 0.03 * Math.sin(Math.atan2(y, x) * 18)
    return r < w ? (z > 2.3 && z < 2.42 ? GILT : MARBLE) : 0
  })
  yield* V.done()
  return V
}

// ── words cut in the stone ──
function lettering(s) {
  const w = measure(s)
  const ink = new Uint8Array(w * 7)
  let x = 0
  for (const ch of s) {
    const cw = charWidth(ch)
    if (ch !== ' ') for (let r = 0; r < 7; r++) for (let c = 0; c < cw; c++) if (glyphInk(ch, c, r)) ink[r * w + x + c] = 1
    x += cw + 1
  }
  return { w, ink }
}
/** whether (u, v), across from the middle and up from the foot of the line, is on a letter px wide a pixel */
function inked(L, u, v, px) {
  const c = Math.floor(u / px + L.w / 2)
  const r = 6 - Math.floor(v / px)
  return c >= 0 && c < L.w && r >= 0 && r < 7 && L.ink[r * L.w + c] === 1
}
const WORDS = ['MILITI', 'IGNOTO'].map(lettering) // to the unknown soldier
const VIRTUES = ['', 'PAX', 'HONOR', 'FIDES', 'MEMORIA', 'VIRTUS', 'SPES', 'QUIES'].map(lettering)

// ── the bays: 0 is the way in, and they go round from there; odd ones hold a lit candelabrum ──
const BAY = Array.from({ length: 8 }, (_, k) => {
  const th = (k * Math.PI) / 4
  return { ux: Math.sin(th), uy: Math.cos(th), cx: R * Math.sin(th), cy: R * Math.cos(th) }
})
const LAMP_Z = NF + 3.65
const LAMPS = [1, 3, 5, 7].map((k) => ({ x: BAY[k].cx * 0.985, y: BAY[k].cy * 0.985, z: LAMP_Z }))
// oil lamps on brackets along the passage and the stairs
const SCONCES = []
const SCONCE_Y = [17, 25, 35, 45]
for (const y of SCONCE_Y) for (const s of [-1, 1]) SCONCES.push({ x: s * (CW - 0.12), y, z: ground(y) + 4.05 })
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

let tomb = null
let lamp = null
let urn = null
let floorLit = null
const FG = 0.25 // the floor's light is kept on a grid this fine
const FN = Math.ceil((2 * R) / FG) + 1

/** the light the lamps and the flame throw on (x, y, z), a surface facing (nx, ny, nz), with the tomb in the way */
function litBy(x, y, z, nx, ny, nz, off) {
  let e = 0
  for (let i = 0; i < 5; i++) {
    const L = i < 4 ? LAMPS[i] : null
    const lx = (L ? L.x : 0) - x
    const ly = (L ? L.y : BOWL_Y) - y
    const lz = (L ? L.z : FLAME_Z + 0.9) - z
    const d2 = lx * lx + ly * ly + lz * lz
    const d = Math.sqrt(d2)
    const n = (lx * nx + ly * ny + lz * nz) / d
    if (n <= 0.02) continue
    const k = L ? 1.1 / (1 + d2 / 130) : 0.8 / (1 + d2 / 14)
    if (n * k < 0.03) continue
    let hid = false
    for (let p = 0; p < tomb.length && !hid; p++) {
      // the bowl does not hide the flame that burns in it
      hid = (L !== null || p !== 2) && march(tomb[p], x + nx * off, y + ny * off, z + nz * off, lx, ly, lz, 0.01, 0.99) >= 0
    }
    if (hid) continue
    e += n * k
  }
  return e
}

/** the light on cell o of V: which way it faces, from the empty cells about it, and how shut in it is */
function voxLight(V, o, shadows) {
  const { nx, ny, nz, d, g } = V
  const i = o % nx
  const j = ((o / nx) | 0) % ny
  const k = (o / (nx * ny)) | 0
  // the block of the tomb over or under this one, if this cell is by the join, and how its cells are numbered
  const next = V === tomb[0] && k > nz - 3 ? tomb[1] : V === tomb[1] && k < 2 ? tomb[0] : null
  const ox = next ? Math.round((V.x0 - next.x0) / g) : 0
  const oy = next ? Math.round((V.y0 - next.y0) / g) : 0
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
        if (z >= 0 && z < nz) {
          if (x >= 0 && y >= 0 && x < nx && y < ny && d[(z * ny + y) * nx + x]) continue
        } else if (next !== null) {
          // over the join between the tomb's two blocks
          const p = x + ox
          const q = y + oy
          const w = z < 0 ? z + next.nz : z - nz
          if (p >= 0 && q >= 0 && p < next.nx && q < next.ny && next.d[(w * next.ny + q) * next.nx + p]) continue
        }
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
  const ao = clamp(0.35 + (open / 125) * 1.2, 0.4, 1.12)
  let e = (0.2 + 0.08 * az) * ao
  if (shadows) e += litBy(V.x0 + (i + 0.5) * g, V.y0 + (j + 0.5) * g, V.z0 + (k + 0.5) * g, ax, ay, az, g * 2.4) * ao
  else e += Math.max(0, 0.35 + 0.35 * az - 0.45 * ay) * ao // in a niche: from the globes above, and out of the crypt
  return clamp(Math.round(e * 110), 1, 255)
}

/** all that is built before anyone can walk in, in pieces of a few milliseconds */
function* building() {
  lamp = yield* buildLamp()
  yield
  urn = yield* buildUrn()
  yield
  tomb = yield* buildTomb()
  const f = new Float32Array(FN * FN)
  for (let j = 0; j < FN; j++) {
    for (let i = 0; i < FN; i++) {
      const x = i * FG - R
      const y = j * FG - R
      if (x * x + y * y < (R + 0.5) * (R + 0.5)) f[j * FN + i] = 0.17 + litBy(x, y, 0.02, 0, 0, 1, 0.03) * 1.35
    }
    if (j % 12 === 11) yield
  }
  floorLit = f
}
const work = building()
let ready = false
/** the next piece of the building; true once all of it is done */
function prepare() {
  if (!ready) ready = work.next().done === true
  return ready
}

export function createCryptRoom() {
  const me = { x: 0, y: YE - 2, yaw: 0 }
  const P = new Float64Array(3) // the colour the paint functions hand back
  let clock = 0
  let skyC = [200, 222, 240]
  let day = 1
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
  /** polished stone: clouded between two colours, with pale veins */
  function marble(c, hi, u, v, k = 1) {
    const n = noise(u * 0.9 + 7, v * 0.9)
    const w = noise(u * 1.7 + n * 3, v * 1.7 - n * 3)
    const vein = Math.abs(w - 0.5)
    mix(c, hi, n * 0.45 + (vein < 0.035 ? 0.4 : 0))
    if (k !== 1) { P[0] *= k; P[1] *= k; P[2] *= k }
  }

  function enter() {
    while (!prepare()) { /* whatever the warm-up had not got to */ }
    me.x = 0
    me.y = YE - 1.8
    me.yaw = 0
  }

  /** where the man may stand: the crypt round the tomb and the flame, and the passage */
  function free(x, y) {
    if (Math.abs(x) < 5.4 + BODY * 0.8 && Math.abs(y) < 4.4 + BODY * 0.8) return false
    if (len(x, y - BOWL_Y) < 0.9 + BODY) return false
    return len(x, y) <= R - BODY + 1e-6 || (Math.abs(x) <= CW - BODY && y > 0 && y <= YE - BODY)
  }
  /** walk: turn and move from -1 to 1. True when the man has walked out through the door. */
  function step(dt, turn, move, side = 0) {
    clock += dt
    me.yaw += turn * TURN * dt
    if (move === 0 && side === 0) return false
    const sn = Math.sin(me.yaw)
    const cs = Math.cos(me.yaw)
    const k = (WALK * dt) / Math.max(1, Math.hypot(move, side))
    let nx = me.x + (sn * move + cs * side) * k
    let ny = me.y + (-cs * move + sn * side) * k
    if (ny > YE - BODY && Math.abs(nx) < DOOR_HW - 0.1) return true
    if (me.y > Y0) nx = clamp(nx, -CW + BODY, CW - BODY)
    else if (!free(nx, ny)) {
      // along the round wall, not stuck to it
      const d = len(nx, ny)
      if (d > R - BODY) { nx *= (R - BODY) / d; ny *= (R - BODY) / d }
    }
    ny = Math.min(ny, YE - BODY)
    if (free(nx, ny)) { me.x = nx; me.y = ny } else if (free(nx, me.y)) me.x = nx
    else if (free(me.x, ny)) me.y = ny
    return false
  }

  // ── painting ──
  // each sets P, the colour in full light
  /** the crypt's wall in bay k, s along it from the bay's middle */
  function wallPaint(k, s, z) {
    const S = Math.abs(s)
    if (z > 8.15) {
      // the cornice: dentils, a fillet, a deep moulding
      if (z < 8.42) set(frac(s * 2.1) < 0.55 ? PALE : TUFA_DK)
      else set(z < 8.52 ? GOLD_DK : PALE, z > 8.8 ? 1.05 : 0.86)
      return
    }
    if (z > 7.55) {
      // a frieze of red marble with a gilt garland running along it
      const w = 7.85 + 0.13 * Math.sin(s * 3.7)
      if (Math.abs(z - w) < 0.05 || len(frac(s * 0.589) - 0.5, (z - 7.85) * 0.7) < 0.1) set(GOLD)
      else if (z < 7.62 || z > 8.08) set(GOLD_DK)
      else marble(PORPH, PORPH_HI, s, z)
      return
    }
    const gate = k === 0
    const hw = gate ? CW : NR
    const sp = gate ? CS : NS
    const dd = z > sp ? len(S, (z - sp) * (gate ? CW / CV : 1)) : S
    if (S > 4.1) {
      // the pilasters between the bays
      if (z < 0.5) set(BLACK, 1.2)
      else if (z < 2.4) { if (z > 2.15 || z < 0.62) set(PALE_DK); else marble(SLATE, SLATE_HI, s + k * 11, z) }
      else if (z < 2.8) set(PALE, z < 2.55 ? 0.9 : 1)
      else if (z > 6.75) {
        // the capital: two rows of leaves under scrolls
        const leaf = Math.abs(frac(s * 2.6 + (z > 7.05 ? 0.5 : 0)) - 0.5)
        if (z > 7.4) set(PALE)
        else if (leaf > 0.38 - (frac((z - 6.75) / 0.32) > 0.75 ? 0.12 : 0)) set(TUFA_DK)
        else set(PALE, 0.94)
      } else if (S < 4.28) set(PALE_DK)
      else if (S < 4.42) set(PORPH, 0.8)
      else marble(ROSSO, ROSSO_HI, s + k * 9, z * 0.8)
      return
    }
    // the arch round the niche, or round the way in
    if (z > (gate ? 0 : NF) && dd < hw + 0.5) {
      if (dd < hw + 0.1) set(GOLD)
      else if (z > sp) set(frac((Math.atan2(z - sp, s) / Math.PI) * 11) < 0.07 ? TUFA_DK : PALE, 0.96)
      else set(PALE, dd > hw + 0.4 ? 0.84 : 0.96)
      return
    }
    if (z > (gate ? 0 : NF) && dd < hw + 0.62) { set(BLACK); return }
    if (z < 2.4) {
      // the dado: dark marble under a pale ledge, with a word on a tablet in each bay
      if (z > 2.12) { set(PALE, z > 2.3 ? 1.04 : 0.8); return }
      if (z < 0.5) { set(BLACK, 1.2); return }
      if (!gate && S < 1.35 && z > 0.95 && z < 1.75) {
        if (S > 1.27 || z < 1.02 || z > 1.68) set(GOLD_DK)
        else set(inked(VIRTUES[k], s, z - 1.14, 0.06) ? INK : PALE)
        return
      }
      marble(SLATE, SLATE_HI, s + k * 11, z)
      return
    }
    if (z > sp && !gate) {
      // the spandrels: black marble with a gilt scroll, edged in gilt
      const ex = Math.min(4.1 - S, 7.55 - z, dd - hw - 0.62)
      if (ex < 0.12) set(OCHRE)
      else if (ex < 0.2) set(GOLD_DK)
      else {
        const q = len(S - 3.55, z - 7.0)
        const w = len(S - 3.75, z - 6.35)
        set(Math.abs(q - 0.24) < 0.06 || Math.abs(w - 0.18) < 0.055 || q < 0.08 ? GOLD : BLACK)
      }
      return
    }
    if (4.1 - S < 0.1) { set(TUFA_DK); return }
    marble(OCHRE, OCHRE_HI, s + k * 13, z * 0.9)
  }

  /** the dome at angle th round it and el up it (0 at its foot, π/2 at the crown) */
  function domePaint(th, el) {
    if (el > 1.36) { // the glass at the crown, under the chapel's floor: a little daylight
      set(Math.abs(frac((th / Math.PI) * 4) - 0.5) < 0.06 ? IRON : skyC, 0.35 + 0.6 * day)
      return
    }
    if (el > 1.27) { set(GOLD, 0.8); return }
    const v = el / 0.245
    const row = Math.floor(v)
    const bay = (th / (2 * Math.PI)) * 24
    const fu = Math.abs(frac(bay) - 0.5)
    const fv = Math.abs(v - row - 0.5)
    if (el < 0.05) { set(PALE); return }
    const m = Math.max(fu, fv)
    if (m > 0.42) { set(OCHRE, 0.95); return }
    if (m > 0.37) { set(GOLD, 0.85); return }
    // sunk: dark at the top edge, lighter at the foot
    if (m > 0.3) { set(PORPH, v - row > 0.5 ? 0.62 : 1.1); return }
    const q = len(fu, fv)
    if (q < 0.07) set(GOLD)
    else if (q < 0.2 && Math.cos(Math.atan2(fv, fu) * 4) > q * 3) set(GOLD_DK, 1.1)
    else set(PORPH, 0.85)
  }

  /** the crypt's floor: rings of marble round the tomb, cut into wedges, about a star */
  function floorPaint(x, y) {
    const d = len(x, y)
    const th = Math.atan2(x, y)
    if (d > 12.3) { set(BLACK, 1.3); return }
    if (d > 11.9) { set(OCHRE, 0.9); return }
    if (d > 8.3) {
      const n = d > 10.1 ? 1 : 0
      const wedge = frac((th / (2 * Math.PI)) * 32 + n * 0.5)
      const i = Math.floor((th / (2 * Math.PI)) * 32 + n * 0.5)
      if (Math.abs(d - 10.1) < 0.06 || Math.min(wedge, 1 - wedge) * d < 0.05 * 5) { set(SLATE, 0.9); return }
      if ((i + n) & 1) marble(ROSSO, ROSSO_HI, x, y, 0.92)
      else marble(PALE_DK, PALE, x, y)
      return
    }
    if (d > 7.9) { set(BLACK, 1.4); return }
    const star = 7.9 - 1.7 * Math.abs(frac((th / (2 * Math.PI)) * 16) - 0.5) * 2
    if (d > star) marble(OCHRE, OCHRE_HI, x, y)
    else marble(PORPH, PORPH_HI, x, y, 1.1)
  }

  /** rough tufa, in courses */
  function tufa(u, z) {
    const n = noise(u * 2.3, z * 2.3)
    mix(TUFA_DK, TUFA, 0.35 + n * 0.75)
    const h = hash(Math.floor(u * 5), Math.floor(z * 5))
    if (h > 0.93) { P[0] *= 0.72; P[1] *= 0.72; P[2] *= 0.72 }
  }
  /** the passage's side walls: burial niches in three tiers along the level, plain stone up the stairs */
  function sidePaint(right, y, z) {
    const zz = z - ground(y)
    for (const sy of SCONCE_Y) {
      // the bracket of an oil lamp
      const e = Math.abs(y - sy)
      if (e < 0.32 && zz > 3.5 && zz < 4.3) {
        if (zz > 3.88 && len(e, (zz - 4.02) * 0.62) < 0.1) { set(FLAME, 2.4); return }
        if (Math.abs(zz - 3.8) < 0.08 && e < 0.28 - Math.abs(zz - 3.8)) { set(GOLD_DK, 1.2); return }
        if (e < 0.05 && zz < 3.8) { set(IRON); return }
      }
    }
    if (y > Y1 - 0.6) {
      if (Math.abs(zz - 2.75) < 0.06) { set(IRON); return } // the handrail
      if (Math.abs(zz - 2.62) < 0.05) { tufa(y, z); P[0] *= 0.6; P[1] *= 0.6; P[2] *= 0.6; return }
      const row = Math.floor(z / 0.9)
      if (frac(z / 0.9) < 0.07 || frac(y / 1.9 + (row & 1) * 0.5) < 0.035) set(TUFA_DK, 0.75)
      else tufa(y, z)
      return
    }
    const cy = (y - 13.1) / 3.35
    const col = Math.floor(cy)
    const u = (cy - col - 0.5) * 3.35
    const tier = Math.floor((zz - 0.45) / 1.05)
    const v = zz - 0.45 - tier * 1.05 - 0.525
    if (tier < 0 || tier > 2 || Math.abs(u) > 1.45 || Math.abs(v) > 0.42) { tufa(y, z); return }
    const id = col * 7 + tier * 3 + (right ? 41 : 0)
    const h = hash(id, 9)
    const edge = Math.min(1.45 - Math.abs(u), 0.42 - Math.abs(v))
    if (h < 0.22) {
      // an empty one: dark, its sill catching the light
      if (v < -0.3) { tufa(y, z); P[0] *= 0.8; P[1] *= 0.8; P[2] *= 0.8; return }
      set(DARK, 1 + edge)
      return
    }
    if (edge < 0.07) { set(v > 0 ? DARK : TUFA_DK); return }
    if (h < 0.4) {
      // closed with tiles, pointed with mortar
      if (Math.abs(frac(u / 0.95 + 0.5) - 0.02) < 0.04) set(SLAB)
      else set(ROSSO, 0.78 + 0.2 * hash(Math.floor(u / 0.95 + 0.5), id))
      return
    }
    // a slab of marble, with a sign painted or cut in it: a palm, a wreath, or lines of words
    set(SLAB, 0.9 + 0.12 * noise(y * 3, z * 3))
    if (h < 0.58) {
      const p = u + 0.7
      if (p > 0 && p < 1.4 && (Math.abs(v) < 0.035 || (Math.abs(v) < 0.24 * (1 - p / 1.5) && frac(p * 5 - Math.abs(v) * 4) < 0.36))) set(RED_INK)
    } else if (h < 0.76) {
      if (Math.abs(len(u, v) - 0.24) < 0.045) set(RED_INK)
    } else if (Math.abs(u) < 1.0 && Math.abs(v) < 0.26) {
      const line = Math.floor((v + 0.26) / 0.18)
      if (frac((v + 0.26) / 0.18) > 0.45 && hash(Math.floor(u * 9), line + id) > 0.35) set(INK, 1.6)
    }
  }
  /** the wall at the head of the stairs, and the door in it, open on the garden */
  function endPaint(x, z) {
    const X = Math.abs(x)
    const h = z - TOP
    if (X < DOOR_HW && h < DOOR_H) {
      const k = 0.2 + 0.8 * day
      if (h > 3.6) set(skyC)
      else if (h > 2.7) set([92, 128, 72], k)
      else if (h > 1.5) set([122, 164, 84], k)
      else set(PALE, k)
      return true
    }
    if (X < DOOR_HW + 0.35 && h < DOOR_H + 0.35) { set(PALE); return false }
    tufa(x + 40, z)
    return false
  }

  /** the light in the passage at height zz over its floor */
  function passageLight(x, y, z) {
    let e = 0.2
    for (let i = 0; i < SCONCES.length; i++) {
      const s = SCONCES[i]
      const dy = y - s.y
      if (dy > 11 || dy < -11) continue
      const dx = x - s.x
      const dz = z - s.z
      e += 0.62 / (1 + (dx * dx + dy * dy + dz * dz) / 3.2)
    }
    const d = YE - y
    if (d < 20) e += (1.05 * day) / (1 + (d * d) / 60)
    if (y < 22) e += 0.4 / (1 + ((y - 12) * (y - 12)) / 14)
    return e
  }
  /** the light on the crypt's walls and dome */
  function cryptLight(x, y, z) {
    let e = 0.13
    for (let i = 0; i < 4; i++) {
      const L = LAMPS[i]
      const dx = x - L.x
      const dy = y - L.y
      const dz = z - L.z
      const d2 = dx * dx + dy * dy + dz * dz
      e += 0.78 / (1 + d2 / 16) + 0.08 / (1 + d2 / 200)
    }
    const dy = y - BOWL_Y
    e += 0.35 / (1 + (x * x + dy * dy) / 60)
    return e
  }
  function floorLight(x, y) {
    const u = clamp((x + R) / FG, 0, FN - 1.001)
    const v = clamp((y + R) / FG, 0, FN - 1.001)
    const i = u | 0
    const j = v | 0
    const a = u - i
    const c = v - j
    const o = j * FN + i
    const f = floorLit
    return (f[o] * (1 - a) + f[o + 1] * a) * (1 - c) + (f[o + FN] * (1 - a) + f[o + FN + 1] * a) * c
  }

  /** a voxel's colour, at (x, y, z) in the crypt */
  function voxPaint(V, o, x, y, z) {
    const m = V.d[o]
    if (m === GLOBE) { set(VC[GLOBE], 1); return 1 }
    if (m === EMBER) { set(VC[EMBER], 1); return 1 }
    let e = V.light[o]
    if (!e) e = V.light[o] = voxLight(V, o, V !== lamp && V !== urn)
    const k = e / 110
    if (m === RED) marble(ROSSO, ROSSO_HI, x + y, z)
    else if (m === PORPHYRY) marble(PORPH, PORPH_HI, x + y, z)
    else if (m === PLAQUE) {
      const u = y > 0 ? x : -x
      set(inked(WORDS[0], u, z - 2.96, 0.082) || inked(WORDS[1], u, z - 2.24, 0.082) ? INK : VC[PLAQUE])
    } else {
      set(VC[m], m === MARBLE || m === STONE ? 0.96 + 0.07 * hash(o, 3) : 0.9 + 0.2 * hash(o, 5))
      // polish: what is lit well shines
      if ((m === EBONY || m === GILT || m === STEEL) && k > 0.75) { const s = (k - 0.75) * 60; P[0] += s; P[1] += s * 0.85; P[2] += s * 0.6 }
    }
    return k
  }

  // ── the picture ──
  let zb = new Float32Array(0)
  // how the eye is set this frame, for the glows laid over it
  let focal = 1
  let midRow = 0
  let eyeZ = EYE

  /** the crypt at W × H into fb, and the depth of each pixel into zb */
  function draw(fb, W, H, night, zb) {
    day = 1 - clamp(night, 0, 1)
    skyC = [24 + 176 * day, 34 + 188 * day, 70 + 170 * day]
    focal = Math.max(W, H * 0.75) / 2 / Math.tan(0.62)
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    const plane = W / 2 / focal
    const rx = -fy * plane
    const ry = fx * plane
    // on the stairs he looks where he is going: down them, or up
    const down = smooth(clamp((me.y - Y1 + 7) / 9, 0, 1))
    const up = smooth(clamp((me.y - Y1 + 5) / 6, 0, 1)) * smooth(clamp((Y2 + 2 - me.y) / 7, 0, 1))
    const tilt = fy < 0 ? fy * down * 0.36 : fy * up * 0.4
    midRow = H * (0.53 + 0.05 * (1 - smooth(clamp((me.y - 10) / 8, 0, 1)))) + focal * tilt
    eyeZ = EYE + ground(me.y)
    const ox = me.x
    const oy = me.y
    const oz = eyeZ
    const inCrypt = ox * ox + oy * oy < R * R
    const cc = ox * ox + oy * oy - R * R
    for (let col = 0; col < W; col++) {
      const cam = (2 * (col + 0.5)) / W - 1
      const dx = fx + rx * cam
      const dy = fy + ry * cam
      const aa = dx * dx + dy * dy
      const bb = ox * dx + oy * dy
      const disc = bb * bb - aa * cc
      const tw = disc > 0 ? (-bb + Math.sqrt(disc)) / aa : -1 // where it leaves the crypt's wall
      // whether it passes over the tomb at all
      const near = overTomb(ox, oy, dx, dy)
      const txs = Math.abs(dx) < 1e-9 ? 1e9 : ((dx > 0 ? CW : -CW) - ox) / dx
      const idy = 1 / (Math.abs(dy) < 1e-9 ? 1e-9 : dy)
      for (let row = 0; row < H; row++) {
        const dz = (midRow - row - 0.5) / focal
        P[0] = 0
        P[1] = 0
        P[2] = 0
        HIT[0] = 1e9
        HIT[1] = 1
        // through the passage into the crypt, or through the crypt into the passage
        let end
        if (inCrypt) {
          end = crypt(ox, oy, oz, dx, dy, dz, aa, bb, tw, near)
          if (end === ON) end = passage(ox, oy, oz, dx, dy, dz, idy, txs, HIT[0])
        } else {
          end = passage(ox, oy, oz, dx, dy, dz, idy, txs, 0)
          if (end === ON && tw > 0) end = crypt(ox, oy, oz, dx, dy, dz, aa, bb, tw, near)
        }
        const o = row * W + col
        zb[o] = HIT[0]
        let pr = P[0]
        let pg = P[1]
        let pb = P[2]
        if (end !== GLOW) {
          // lamplight: warm, and warmer where it is dim
          const w = HIT[1] > 1.6 ? 1.6 : HIT[1]
          pr *= w * 1.06
          pg *= w * (0.84 + 0.08 * w)
          pb *= w * (0.62 + 0.14 * w)
        }
        fb[o] = ((255 << 24) | (clamp(pb, 0, 255) << 16) | (clamp(pg, 0, 255) << 8) | clamp(pr, 0, 255)) >>> 0
      }
    }
  }

  const HIT = new Float64Array(2) // how far the ray went, and the light where it ended
  const ENDED = 0
  const GLOW = 1 // it ended on something that gives light itself
  const ON = 2 // it goes on through an opening, HIT[0] along

  /** a ray in the crypt, which leaves its wall at tw: the tomb, the floor, the dome, the wall or a niche */
  function crypt(ox, oy, oz, dx, dy, dz, aa, bb, tw, near) {
    let tm = tw
    let zw = oz + dz * tw
    if (zw < 0) {
      tm = -oz / dz
      const x = ox + dx * tm
      const y = oy + dy * tm
      HIT[0] = tm
      if (near && hitTomb(ox, oy, oz, dx, dy, dz, tm)) return ENDED
      floorPaint(x, y)
      HIT[1] = floorLight(x, y)
      return ENDED
    }
    if (zw > ZC) {
      const q = 1 / (R * R)
      const s = 1 / (DH * DH)
      const A = aa * q + dz * dz * s
      const B = bb * q + dz * (oz - ZC) * s
      const C = (ox * ox + oy * oy) * q + (oz - ZC) * (oz - ZC) * s - 1
      tm = (-B + Math.sqrt(Math.max(0, B * B - A * C))) / A
      zw = oz + dz * tm
      HIT[0] = tm
      if (near && hitTomb(ox, oy, oz, dx, dy, dz, tm)) return ENDED
      const x = ox + dx * tm
      const y = oy + dy * tm
      const el = Math.asin(clamp((zw - ZC) / DH, 0, 1))
      domePaint(Math.atan2(x, y) + Math.PI, el)
      HIT[1] = cryptLight(x, y, zw) * 1.15
      return el > 1.36 ? GLOW : ENDED
    }
    if (near && hitTomb(ox, oy, oz, dx, dy, dz, tm)) return ENDED
    const x = ox + dx * tm
    const y = oy + dy * tm
    HIT[0] = tm
    if (y > 0 && x > -CW && x < CW && zw < CS + CV * Math.sqrt(1 - (x * x) / (CW * CW))) {
      return ON
    }
    const th = Math.atan2(x, y)
    const k = Math.round(th / (Math.PI / 4))
    const n = (k + 8) & 7
    const s = -(th - k * (Math.PI / 4)) * R // left to right, seen from inside
    if (n > 0 && zw > NF) {
      const B8 = BAY[n]
      const ex = x - B8.cx
      const ey = y - B8.cy
      const d2 = ex * ex + ey * ey
      if (d2 < NR * NR && (zw < NS || d2 + (zw - NS) * (zw - NS) < NR * NR)) {
        HIT[1] = niche(n, ox, oy, oz, dx, dy, dz, tm)
        HIT[0] = nicheT
        return ENDED
      }
    }
    wallPaint(n, s, zw)
    HIT[1] = cryptLight(x, y, zw)
    return ENDED
  }

  /** a ray in the passage from t0 on, through its three lengths in turn, each convex */
  function passage(ox, oy, oz, dx, dy, dz, idy, txs, t0) {
    const dir = dy > 0 ? 1 : -1
    const ys = oy + dy * t0
    let sg = t0 > 0 ? 0 : ys < Y1 ? 0 : ys < Y2 ? 1 : 2
    let out = 0 // 1: into the crypt; 2: it has hit something
    for (; sg >= 0 && sg < 3 && !out; sg += dir) {
      const ya = sg === 0 ? Y0 : sg === 1 ? Y1 : Y2
      const yb = sg === 0 ? Y1 : sg === 1 ? Y2 : YE
      const m = sg === 1 ? RISE : 0
      const te = ((dir > 0 ? yb : ya) - oy) * idy
      // heights from the floor, which slopes on the stairs
      const z0 = oz - (sg === 0 ? 0 : sg === 2 ? TOP : (oy - Y1) * RISE)
      const zr = dz - m * dy
      let th = txs
      let what = 0
      if (z0 + zr * th > CS || th > 1e8) {
        const q = 1 / (CW * CW)
        const s = 1 / (CV * CV)
        const A = dx * dx * q + zr * zr * s
        const B = ox * dx * q + zr * (z0 - CS) * s
        const C = ox * ox * q + (z0 - CS) * (z0 - CS) * s - 1
        const D = B * B - A * C
        th = A < 1e-12 || D < 0 ? 1e9 : (-B + Math.sqrt(D)) / A
        what = 1
        if (z0 + zr * th < CS) { th = txs; what = 0 }
      }
      if (sg !== 1) {
        if (zr < 0) {
          const tf = -z0 / zr
          if (tf < th) { th = tf; what = 2 }
        }
      } else {
        // the steps, from where the ray comes in
        const a = Math.max(t0, dir > 0 ? (ya - oy) * idy : (yb - oy) * idy, 0)
        const stop = Math.min(th, te)
        let i = clamp(Math.floor(oy + dy * (a + 1e-6) - Y1), 0, Y2 - Y1 - 1)
        let tt = a
        while (i >= 0 && i < Y2 - Y1 && tt < stop) {
          const h = (i + 1) * RISE
          if (oz + dz * tt < h - 1e-6 && tt > a) { th = tt; what = 3; break }
          const tn = (Y1 + i + (dir > 0 ? 1 : 0) - oy) * idy
          if (dz < 0 && oz + dz * Math.min(tn, stop) < h) { th = Math.max(tt, (h - oz) / dz); what = 2; break }
          if (dz >= 0 && dir < 0) break
          tt = tn
          i += dir
        }
      }
      if (th <= te) {
        out = 2
        HIT[0] = th
        const x = ox + dx * th
        const y = oy + dy * th
        const z = oz + dz * th
        if (sg === 0 && y < Y0 + 0.02) { out = 1; break }
        if (what === 0) sidePaint(dx > 0, y, z)
        else if (what === 1) {
          // the vault: plaster over the stone, with thin red lines painted on it
          const w = Math.atan2(z - ground(y) - CS, x)
          if (y < Y1 && (Math.abs(frac(y / 3.35 + 0.08) - 0.5) < 0.02 || Math.abs(w - Math.PI / 2) < 0.03)) set(RED_INK)
          else tufa(y + 20, w * 2.4)
          P[0] *= 1.05
        } else if (what === 2) {
          const j = hash(Math.floor(x * 0.62 + 40), Math.floor(y))
          if (sg === 1 && frac(y) < 0.1) set(PALE_DK) // the worn edge of each step
          else if (frac(y) < 0.05 || frac(x * 0.62 + 40) < 0.04) set(TUFA_DK, 0.7)
          else mix(TUFA_DK, PALE_DK, 0.35 + j * 0.3 + noise(x * 3, y * 3) * 0.3)
        } else {
          // a riser, darker, under the worn edge of its step
          tufa(x + 9, z)
          const k = frac(z / RISE - 0.001) > 0.8 ? 1.15 : 0.55
          P[0] *= k; P[1] *= k; P[2] *= k
        }
        HIT[1] = passageLight(x, y, z)
      } else if (sg === 2 && dir > 0) {
        out = 2
        HIT[0] = te
        const x = ox + dx * te
        const z = oz + dz * te
        HIT[1] = passageLight(x, YE, z)
        if (endPaint(x, z)) return GLOW
      } else if (sg === 0 && dir < 0) out = 1
    }
    return out === 1 ? ON : ENDED
  }

  // the pieces of the tomb this column of the picture passes over, nearest first, and where it does
  const over = new Int32Array(8)
  const overLo = new Float64Array(8)
  const overHi = new Float64Array(8)
  let overN = 0
  function overTomb(ox, oy, dx, dy) {
    overN = 0
    const ix = 1 / (Math.abs(dx) < 1e-9 ? 1e-9 : dx)
    const iy = 1 / (Math.abs(dy) < 1e-9 ? 1e-9 : dy)
    for (let p = 0; p < tomb.length; p++) {
      const V = tomb[p]
      const a = (V.x0 - ox) * ix
      const a2 = (V.x0 + V.nx * V.g - ox) * ix
      const c = (V.y0 - oy) * iy
      const d = (V.y0 + V.ny * V.g - oy) * iy
      const lo = Math.max(Math.min(a, a2), Math.min(c, d), 0.01)
      const hi = Math.min(Math.max(a, a2), Math.max(c, d))
      if (lo >= hi) continue
      let i = overN++
      for (; i > 0 && overLo[i - 1] > lo; i--) { over[i] = over[i - 1]; overLo[i] = overLo[i - 1]; overHi[i] = overHi[i - 1] }
      over[i] = p
      overLo[i] = lo
      overHi[i] = hi
    }
    return overN > 0
  }
  /** the tomb or the flame's bowl, nearer than tm: paints it, and leaves its depth and light in HIT */
  function hitTomb(ox, oy, oz, dx, dy, dz, tm) {
    let best = tm
    let cell = -1
    let part = null
    for (let i = 0; i < overN; i++) {
      const lo = overLo[i]
      if (lo >= best) break
      const V = tomb[over[i]]
      const hi = Math.min(overHi[i], best)
      // over or under it all the way
      const za = oz + dz * lo
      const zb2 = oz + dz * hi
      const top = V.z0 + V.nz * V.g
      if ((za > top && zb2 > top) || (za < V.z0 && zb2 < V.z0)) continue
      const t = march(V, ox, oy, oz, dx, dy, dz, lo, hi)
      if (t >= 0) { best = t; cell = hitCell; part = V }
    }
    if (!part) return false
    HIT[0] = best
    HIT[1] = voxPaint(part, cell, ox + dx * best, oy + dy * best, oz + dz * best)
    return true
  }

  let nicheT = 0
  /** niche n, entered at tm: what stands in it, or its wall, shell or floor. Paints it and gives its light. */
  function niche(n, ox, oy, oz, dx, dy, dz, tm) {
    const B8 = BAY[n]
    // the ray across (to the right, seen from the crypt) and into the niche
    const px = ox - B8.cx
    const py = oy - B8.cy
    const a0 = -px * B8.uy + py * B8.ux
    const da = -dx * B8.uy + dy * B8.ux
    const d0 = px * B8.ux + py * B8.uy
    const dd = dx * B8.ux + dy * B8.uy
    const A = da * da + dd * dd
    const B = a0 * da + d0 * dd
    let t = (-B + Math.sqrt(Math.max(0, B * B - A * (a0 * a0 + d0 * d0 - NR * NR)))) / A
    let z = oz + dz * t
    let what = 0
    if (z > NS) {
      const h = oz - NS
      const A3 = A + dz * dz
      const B3 = B + h * dz
      t = (-B3 + Math.sqrt(Math.max(0, B3 * B3 - A3 * (a0 * a0 + d0 * d0 + h * h - NR * NR)))) / A3
      z = oz + dz * t
      what = 1
    } else if (z < NF) {
      t = (NF - oz) / dz
      z = NF
      what = 2
    }
    nicheT = t
    const lit = (n & 1) === 1
    const V = lit ? lamp : urn
    // what stands in it is made facing the crypt: its −y is this way out
    const tv = march(V, a0, d0 - 0.15, oz - NF, da, dd, dz, tm - 0.6, t)
    if (tv >= 0) {
      nicheT = tv
      const e = voxPaint(V, hitCell, a0 + da * tv, d0 + dd * tv, oz + dz * tv)
      return lit ? Math.max(e, V.d[hitCell] === GLOBE ? 1.6 : 0) : e * 1.05
    }
    const a = a0 + da * t
    const d = d0 + dd * t
    // in the lit ones the light is close and golden, in the others it comes in from the crypt
    const lz = z - LAMP_Z
    const l2 = a * a + (d - 0.1) * (d - 0.1) + lz * lz
    const e = lit ? 0.35 + 1.35 / (1 + l2 / 5.5) : 0.42 + 0.12 * (NR - d)
    if (what === 2) { set(PALE); return e * (len(a, d) < 1 ? 0.7 : 0.95) }
    if (what === 1) {
      // the shell: flutes fanning out from its hinge at the back
      const w = Math.atan2(z - NS, a)
      const rr = len(a, z - NS) / NR
      const f = Math.cos(w * 15)
      if (rr < 0.16) set(GOLD)
      else set(SHELL, 0.8 + 0.24 * f)
      if (rr > 0.16 && f < -0.86) set(GOLD_DK)
      return e
    }
    if (z > NS - 0.18) { set(GOLD); return e }
    marble(OCHRE, SHELL, a * 0.8 + n * 5, z * 0.7)
    return e
  }

  /** lay a glow of radius rad (units) round (x, y, z) on whatever is not in front of it, in dithered steps */
  function halo(fb, W, H, x, y, z, rad, k, least) {
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    const ex = x - me.x
    const ey = y - me.y
    const tz = ex * fx + ey * fy
    if (tz < 0.5) return
    const sc = W / 2 + ((-ex * fy + ey * fx) / tz) * focal
    const sr = midRow - ((z - eyeZ) / tz) * focal
    const p = Math.max((rad * focal) / tz, least)
    const c0 = Math.max(0, Math.floor(sc - p))
    const c1 = Math.min(W - 1, Math.ceil(sc + p))
    const r0 = Math.max(0, Math.floor(sr - p))
    const r1 = Math.min(H - 1, Math.ceil(sr + p))
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const q = len(col + 0.5 - sc, row + 0.5 - sr) / p
        if (q >= 1) continue
        const o = row * W + col
        if (zb[o] < tz - 0.9) continue
        const h = Math.floor((1 - q) * (1 - q) * k * 6 + BAYER[(row & 3) * 4 + (col & 3)] / 16) / 6
        if (h <= 0) continue
        const v = fb[o]
        fb[o] = ((255 << 24) | (Math.min(255, ((v >> 16) & 255) + 58 * h) << 16) | (Math.min(255, ((v >> 8) & 255) + 150 * h) << 8) | Math.min(255, (v & 255) + 230 * h)) >>> 0
      }
    }
  }

  /** the flame in its bowl, moving: true if any of it is in the picture */
  function flame(fb, W, H, now) {
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    const ex = -me.x
    const ey = BOWL_Y - me.y
    const tz = ex * fx + ey * fy
    if (tz < 0.5) return false
    const sc = W / 2 + ((-ex * fy + ey * fx) / tz) * focal
    const px = focal / tz
    const foot = midRow - ((FLAME_Z - 0.22 - eyeZ) / tz) * focal
    const c0 = Math.max(0, Math.floor(sc - px * 0.7))
    const c1 = Math.min(W - 1, Math.ceil(sc + px * 0.7))
    if (c0 > c1) return false
    const flick = 1 + 0.1 * Math.sin(now * 9.1) + 0.07 * Math.sin(now * 17.3 + 1)
    halo(fb, W, H, 0, BOWL_Y, FLAME_Z + 0.55, 2.3, 0.62 * flick, 3)
    const tall = 1.65 * flick
    const r0 = Math.max(0, Math.floor(foot - px * tall))
    const r1 = Math.min(H - 1, Math.ceil(foot))
    for (let row = r0; row <= r1; row++) {
      const h = (foot - row - 0.5) / px / tall
      if (h < 0 || h > 1) continue
      const lean = 0.14 * h * Math.sin(now * 5.3 + h * 4) + 0.05 * Math.sin(now * 13 + h * 9)
      const half = 0.5 * Math.pow(1 - h, 0.75) * Math.min(1, 0.45 + h * 3.2) * (1 + 0.12 * Math.sin(now * 11 + h * 12))
      for (let col = c0; col <= c1; col++) {
        const u = Math.abs((col + 0.5 - sc) / px - lean)
        if (u > half) continue
        const o = row * W + col
        if (zb[o] < tz - 0.75) continue
        const q = u / half + h * 0.75
        fb[o] = q < 0.55 ? 0xffb4f0ff : q < 1.0 ? 0xff48beff : 0xff2070f0
      }
    }
    return true
  }

  // The picture is drawn at a fixed count of pixels, the screen's shape, and scaled up, so a full screen costs
  // the same as a window. It is drawn again only when he moves or the hour does; only the flame is drawn
  // over it as it burns, a dozen times a second.
  const PIXELS = 36000
  let picture = new Uint32Array(0)
  let burning = new Uint32Array(0)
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
  let flameSeen = false

  function render(fb, W, H, night) {
    const s = Math.min(1, Math.sqrt(PIXELS / (W * H)))
    const w = Math.max(8, Math.round(W * s))
    const h = Math.max(8, Math.round(H * s))
    let fresh = false
    if (pw !== w || ph !== h || sW !== W || sH !== H) {
      picture = new Uint32Array(w * h)
      burning = new Uint32Array(w * h)
      zb = new Float32Array(w * h)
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
      draw(picture, w, h, nq, zb)
      for (const l of LAMPS) halo(picture, w, h, l.x, l.y, l.z, 2.7, 0.55, 3)
      for (const l of SCONCES) halo(picture, w, h, l.x, l.y, l.z, 1.2, 0.5, 2)
      fresh = true
      flameSeen = true
    }
    const now = Math.floor(clock * 12)
    if (fresh || (flameSeen && now !== tick)) {
      tick = now
      burning.set(picture)
      flameSeen = flame(burning, w, h, now / 12)
      if (w === W && h === H) scaled.set(burning)
      else {
        for (let row = 0; row < H; row++) {
          const sy = Math.min(h - 1, ((row * h) / H) | 0) * w
          const dy = row * W
          for (let col = 0; col < W; col++) scaled[dy + col] = burning[sy + Math.min(w - 1, ((col * w) / W) | 0)]
        }
      }
    }
    fb.set(scaled)
  }

  /** build the crypt a piece at a time while he is still outside, then draw it small a few times, so the
   * browser has made its code quick before anyone walks in */
  const VIEWS = [[0, YE - 2, 0], [0, 32, Math.PI], [0, 20, 0]]
  for (let i = 0; i < 12; i++) {
    const th = (i * Math.PI) / 6 + 0.1
    VIEWS.push([11.6 * Math.sin(th), 11.6 * Math.cos(th), -th])
  }
  let warmed = 0
  function warm() {
    if (fX === fX) return // he is in already
    if (prepare() && warmed < VIEWS.length) {
      const w = 150
      const h = 96
      const keep = { x: me.x, y: me.y, yaw: me.yaw }
      const [x, y, yaw] = VIEWS[warmed++]
      Object.assign(me, { x, y, yaw })
      draw(new Uint32Array(w * h), w, h, 0, new Float32Array(w * h))
      Object.assign(me, keep)
    }
    if (warmed < VIEWS.length) window.setTimeout(warm, ready ? 150 : 40)
  }
  if (typeof window !== 'undefined') window.setTimeout(warm, 4000)

  return { enter, step, render, me, prepare }
}
