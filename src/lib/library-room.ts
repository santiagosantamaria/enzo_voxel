import { charWidth, glyphInk, measure } from './pixel-font.ts'

// Inside the library: one long hall, seen in first person, after the baroque reading rooms of Rome. Dark
// walnut cases of books line the two long walls and the far end in two storeys. The lower cases stand
// forward, divided into bays by fluted pilasters with carved consoles, and carry a gallery with a wrought-
// iron railing of scrolls; behind it the upper cases are set back against the wall, with pilasters of
// their own. Over the cornice a shallow barrel vault, cream, with octagonal coffers and rosettes, and a
// strip of daylight along each side where it springs from the walls. The far end holds a painted lunette.
// A long table runs down the middle with green chairs along it, and between the table and the far end a
// wooden book stand holds an open book: walk up to it and the book opens; walk away, or turn, and it closes
// before the view may turn. A lit
// iron lantern stands beside it, glowing at the far end of the hall to draw the eye there. The
// floor is terracotta in herringbone. The door out is in the middle of the near wall.
//
// It has its own renderer, a ray caster, as the museum does: the hall is a box with a vault on it, so each
// column of the frame finds the wall its ray meets, and each row above or below it the vault or the floor.
// The cases, the table, the chairs, the pilasters, the railing and the book stand are boxes drawn over that.
//
// Room units are the world's: the man is about 5.5 tall. x runs across the hall, y from the far wall
// (y = 0) to the door wall (y = LD). Forward is (sin yaw, −cos yaw), as outside.

const LW = 24
const LD = 40
const EYE = 4.4
const ZS = 12.6 // where the vault springs from the walls
const VA = LW / 2 // the vault's half span
const VH = 5.4 // and its rise
const DOOR_U = LW / 2
const DOOR_HW = 1.6
const DOOR_H = 6.6
const BODY = 0.85
const WALK = 9
const TURN = 2.1
const CASE = 1.2 // how far the lower cases stand out from the walls
const LOW_TOP = 6.2 // top of the lower cases
const GAL = 6.6 // the gallery's floor, on top of them
const UP_TOP = 11.85 // top of the upper cases' books

const WOOD = [96, 62, 38]
const WOOD_DK = [62, 38, 24]
const WOOD_HI = [128, 86, 52]
const CREAM = [232, 224, 208]
const CREAM_DK = [200, 188, 168]
const PANEL = [184, 174, 158]
const ROSETTE = [124, 112, 98]
const IRON = [40, 38, 42]
const GOLD = [204, 168, 98]
const GREEN = [78, 112, 82]
const GREEN_HI = [112, 146, 112]
const LEATHER = [112, 40, 32]
const LEATHER_HI = [150, 58, 42]
const PAGE = [238, 228, 200]
const PAGE_EDGE = [218, 206, 176]
const INK = [72, 54, 42]
const SEPIA = [[46, 32, 24], [110, 88, 66], [176, 160, 128], [238, 226, 192]] // the engraving's four tones
const SPINES = [
  [148, 52, 46], [52, 74, 122], [168, 142, 78], [58, 98, 66],
  [122, 74, 48], [86, 58, 44], [156, 144, 118], [44, 52, 68],
  [176, 112, 64], [72, 48, 64],
]

// walls: 0 the far end (y = 0), 1 the right (x = LW), 2 the door (y = LD), 3 the left (x = 0).
// u runs along each from left to right as seen from inside.
const WALL_LIGHT = [0.92, 0.84, 0.8, 0.88]
const BAYS = [4, 10, 16, 22, 28, 34] // pilasters along the long walls, in y
const FAR_BAYS = [4.5, 12, 19.5] // and along the far end, in x

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const frac = (v) => v - Math.floor(v)
/** sqrt(a² + b²): len is slow, and these run for every pixel */
const len = (a, b) => Math.sqrt(a * a + b * b)
function hash(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

// one colour handed back by the paint functions; the renderer uses it at once
const tmp = [0, 0, 0]
function put(c, k = 1) {
  tmp[0] = c[0] * k
  tmp[1] = c[1] * k
  tmp[2] = c[2] * k
  return tmp
}

/** a case of books between z0 and z1: shelf boards, spines, upright dividers, the wood of the case */
function bookCol(u, z, z0, z1) {
  if (z < z0 || z > z1) return put(WOOD_DK)
  if (frac(u / 2.4) < 0.035) return put(WOOD)
  const row = (z - z0) / 0.62
  const fr = row - Math.floor(row)
  if (fr > 0.84) return put(WOOD)
  const col = Math.floor(u / 0.28)
  const h = hash(col + 3, Math.floor(row) + 5)
  const gap = u / 0.28 - col
  if (gap < 0.07) return put(WOOD_DK)
  const spine = SPINES[(h * SPINES.length) | 0]
  const short = h > 0.82 && fr > 0.62 // a shorter book: the dark back of the shelf shows over it
  if (short) return put(WOOD_DK, 0.8)
  // a band of gilt on some spines
  if (h > 0.4 && h < 0.55 && Math.abs(fr - 0.22) < 0.04) return put(GOLD, 0.85)
  return put(spine, 0.82 + (1 - fr) * 0.2)
}

const BOXES = []
const SOLID = []
function add(b, solid) {
  BOXES.push(b)
  if (solid) SOLID.push(b)
  return b
}

// ── the cases ──
// the lower cases stand forward along both long walls and the far end; the door wall has none
function lowerPaint(face) {
  return (xFace, s, z) => {
    if (xFace !== face) return put(WOOD)
    if (z < 0.55) return put(WOOD_DK)
    if (z > 5.65) return put(z > 6.0 ? WOOD_HI : WOOD)
    return bookCol(s + (face ? 0.6 : 0), z, 0.55, 5.65)
  }
}
add({ x0: 0, x1: CASE, y0: 0, y1: LD, z0: 0, h: LOW_TOP, c: WOOD, top: WOOD_HI, paint: lowerPaint(true) }, true)
add({ x0: LW - CASE, x1: LW, y0: 0, y1: LD, z0: 0, h: LOW_TOP, c: WOOD, top: WOOD_HI, paint: lowerPaint(true) }, true)
add({ x0: CASE, x1: LW - CASE, y0: 0, y1: CASE, z0: 0, h: LOW_TOP, c: WOOD, top: WOOD_HI, paint: lowerPaint(false) }, true)

// the gallery's floor: a moulded ledge on top of the lower cases, with dentils under it
function ledgePaint(_xFace, s, z) {
  const zz = z - LOW_TOP
  if (zz < 0.12) return frac(s * 5) < 0.5 ? put(WOOD_DK) : put(WOOD_HI)
  if (zz < 0.2) return put(WOOD_DK)
  if (zz > 0.34) return put(WOOD_HI, 1.08)
  return put(WOOD)
}
add({ x0: 0, x1: CASE + 0.28, y0: 0, y1: LD, z0: LOW_TOP, h: GAL, c: WOOD, top: WOOD_HI, paint: ledgePaint }, false)
add({ x0: LW - CASE - 0.28, x1: LW, y0: 0, y1: LD, z0: LOW_TOP, h: GAL, c: WOOD, top: WOOD_HI, paint: ledgePaint }, false)
add({ x0: 0, x1: LW, y0: 0, y1: CASE + 0.28, z0: LOW_TOP, h: GAL, c: WOOD, top: WOOD_HI, paint: ledgePaint }, false)

// the wrought-iron railing along the gallery: a top and a bottom rail, bars, and a pair of scrolls in each
// panel; paint leaves the gaps empty
function railPaint(_xFace, s, z) {
  const zz = z - GAL
  if (zz > 1.04 || zz < 0.09) return IRON
  const f = frac(s / 0.7)
  if (f < 0.045 || f > 0.955) return IRON
  const lx = (f - 0.5) * 0.7
  const a = len(lx, zz - 0.34)
  const b = len(lx, zz - 0.8)
  if (Math.abs(a - 0.17) < 0.032 || Math.abs(b - 0.17) < 0.032) return IRON
  if (Math.abs(lx) < 0.025 && zz > 0.5 && zz < 0.63) return IRON
  return null
}
const RAIL_X = CASE + 0.1
add({ x0: RAIL_X, x1: RAIL_X + 0.08, y0: RAIL_X, y1: LD, z0: GAL, h: GAL + 1.14, c: IRON, top: IRON, paint: railPaint }, false)
add({ x0: LW - RAIL_X - 0.08, x1: LW - RAIL_X, y0: RAIL_X, y1: LD, z0: GAL, h: GAL + 1.14, c: IRON, top: IRON, paint: railPaint }, false)
add({ x0: RAIL_X, x1: LW - RAIL_X, y0: RAIL_X, y1: RAIL_X + 0.08, z0: GAL, h: GAL + 1.14, c: IRON, top: IRON, paint: railPaint }, false)

// fluted pilasters: a tall one in front of the lower cases in each bay, with a base and a carved console
// under the gallery; a slimmer one against the wall behind the railing, with its own console under the cornice
function flutePaint(_xFace, s, z) {
  if (z < 0.6) return put(WOOD_DK, 1.05)
  return Math.abs(frac(s * 6) - 0.5) < 0.17 ? put(WOOD_DK) : put(WOOD)
}
function consolePaint(_xFace, s, z) {
  const b = frac(z * 4)
  if (b < 0.22) return put(WOOD_DK)
  // a scroll cut into the face
  const r = len(frac(s * 2.2) - 0.5, b - 0.6)
  if (Math.abs(r - 0.22) < 0.07) return put(WOOD_DK, 1.1)
  return put(WOOD_HI)
}
/** a pilaster against a wall: (cx, cy) is its middle at the wall, (nx, ny) points out of the wall */
function pilaster(cx, cy, nx, ny) {
  const box = (off0, off1, half, z0, h, paint, solid) => {
    const a0 = Math.min(off0 * nx, off1 * nx)
    const a1 = Math.max(off0 * nx, off1 * nx)
    const b0 = Math.min(off0 * ny, off1 * ny)
    const b1 = Math.max(off0 * ny, off1 * ny)
    add({
      x0: nx ? cx + a0 : cx - half, x1: nx ? cx + a1 : cx + half,
      y0: ny ? cy + b0 : cy - half, y1: ny ? cy + b1 : cy + half,
      z0, h, c: WOOD, top: WOOD_HI, paint,
    }, solid)
  }
  // the lower order, standing out from the case
  box(CASE, CASE + 0.7, 0.42, 0, 5.4, flutePaint, true)
  box(CASE, CASE + 0.85, 0.52, 0, 0.6, null, false)
  box(CASE - 0.02, CASE + 0.92, 0.5, 5.4, GAL + 0.06, consolePaint, false)
  // the upper order, against the wall behind the railing
  box(0, 0.5, 0.34, GAL, 11.25, flutePaint, false)
  box(0, 0.72, 0.42, 11.25, 12.2, consolePaint, false)
}
for (const y of BAYS) {
  pilaster(0, y, 1, 0)
  pilaster(LW, y, -1, 0)
}
for (const x of FAR_BAYS) pilaster(x, 0, 0, 1)

// ── the table down the middle, and four green chairs along each side ──
const TX0 = 8.6
const TX1 = 15.4
const TY0 = 12
const TY1 = 30
add({ x0: TX0, x1: TX1, y0: TY0, y1: TY1, z0: 1.42, h: 1.58, c: WOOD, top: WOOD_HI }, true)
for (const [sx, sy] of [[TX0, TY0], [TX1, TY0], [TX0, TY1], [TX1, TY1], [TX0, 21], [TX1, 21]]) {
  add({ x0: sx - 0.18, x1: sx + 0.18, y0: sy - 0.18, y1: sy + 0.18, z0: 0, h: 1.42, c: WOOD_DK, top: WOOD }, false)
}
for (const side of [-1, 1]) {
  // tucked under the top: the back stands just clear of it, so the aisle is the table's own width
  const cx = side < 0 ? TX0 - 0.18 + 0.42 : TX1 + 0.18 - 0.42
  for (const cy of [14.2, 18.6, 23.4, 27.8]) {
    const x0 = cx - 0.42
    const x1 = cx + 0.42
    const y0 = cy - 0.42
    const y1 = cy + 0.42
    add({ x0, x1, y0, y1, z0: 0.85, h: 1.12, c: GREEN, top: GREEN_HI }, true)
    add({
      x0: side < 0 ? x0 : x1 - 0.12, x1: side < 0 ? x0 + 0.12 : x1, y0, y1, z0: 1.12, h: 2.15, c: GREEN, top: GREEN_HI,
    }, false)
    for (const dx of [-0.28, 0.28]) {
      for (const dy of [-0.28, 0.28]) {
        add({
          x0: cx + dx - 0.06, x1: cx + dx + 0.06, y0: cy + dy - 0.06, y1: cy + dy + 0.06,
          z0: 0, h: 0.85, c: WOOD_DK, top: WOOD,
        }, false)
      }
    }
  }
}

// ── the book stand ──
// a turned walnut column on a plinth, a desk on top with a raised back and a lip at the front, and the
// book on it. The reader stands on the door side, looking towards the far end, so the spine runs along y.
const LX = LW / 2
const LY = 6.4
const READ_R = 3.5 // this near, the book opens
function turnedPaint(_xFace, _s, z) {
  const b = frac(z * 1.6)
  if (z < 0.5 || z > 2.75) return put(WOOD_DK)
  if (b < 0.14) return put(WOOD_DK)
  if (b < 0.3) return put(WOOD_HI)
  return put(WOOD)
}
add({ x0: LX - 0.85, x1: LX + 0.85, y0: LY - 0.65, y1: LY + 0.65, z0: 0, h: 0.32, c: WOOD_DK, top: WOOD }, true)
add({ x0: LX - 0.5, x1: LX + 0.5, y0: LY - 0.35, y1: LY + 0.35, z0: 0.32, h: 0.55, c: WOOD, top: WOOD_HI }, false)
add({ x0: LX - 0.24, x1: LX + 0.24, y0: LY - 0.24, y1: LY + 0.24, z0: 0.55, h: 3.0, c: WOOD, top: WOOD_HI, paint: turnedPaint }, true)
add({ x0: LX - 1.1, x1: LX + 1.1, y0: LY - 0.65, y1: LY + 0.65, z0: 3.0, h: 3.35, c: WOOD_HI, top: WOOD }, true)
add({ x0: LX - 1.1, x1: LX + 1.1, y0: LY - 0.65, y1: LY - 0.45, z0: 3.35, h: 3.72, c: WOOD_HI, top: WOOD_HI }, false)
add({ x0: LX - 1.1, x1: LX + 1.1, y0: LY + 0.52, y1: LY + 0.65, z0: 3.35, h: 3.46, c: WOOD_HI, top: WOOD_HI }, false)

// the motto on the front of the desk, in the same pixel capitals as the book, facing the door
const MOTTO = 'SCIENTIA POTENTIA EST'
const MOTTO_W = measure(MOTTO)
const MOTTO_PX = 1.96 / MOTTO_W
const MOTTO_INK = new Uint8Array(MOTTO_W * 7)
const MOTTO_Z = 3.175 + (7 * MOTTO_PX) / 2 // top of the capitals, centred on the front
{
  let x = 0
  for (let i = 0; i < MOTTO.length; i++) {
    const ch = MOTTO[i]
    const w = charWidth(ch)
    if (ch !== ' ') {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < w; c++) if (glyphInk(ch, c, r)) MOTTO_INK[r * MOTTO_W + x + c] = 1
      }
    }
    x += w + 1
  }
}
const MOTTO_X = LX - (MOTTO_W * MOTTO_PX) / 2
function mottoPaint(xFace, along, z) {
  if (xFace) return put(WOOD_HI)
  const col = Math.floor((along - MOTTO_X) / MOTTO_PX)
  const row = Math.floor((MOTTO_Z - z) / MOTTO_PX)
  if (col >= 0 && col < MOTTO_W && row >= 0 && row < 7 && MOTTO_INK[row * MOTTO_W + col]) return put([36, 20, 12])
  return put(WOOD_HI)
}
add({
  x0: LX - 1.05, x1: LX + 1.05, y0: LY + 0.66, y1: LY + 0.74,
  z0: 3.04, h: 3.31, c: WOOD_HI, top: WOOD_HI, paint: mottoPaint,
}, false)

// the book: a block of pages on each side of the spine, and the front cover, which swings over from the
// right to the left as the book opens, drawn as four short pieces along the board
const BW = 0.92 // each half's width
const BY0 = LY - 0.42
const BY1 = LY + 0.46
const BZ = 3.35
const BT = 0.14 // the block of pages
/** a page seen from above: text runs across x, lines go down the page towards the reader (+y) */
function pagePaint(x, y) {
  const right = x >= LX
  const lx = right ? x - LX : LX - x // out from the spine
  const ly = y - BY0
  if (lx > BW - 0.045 || ly < 0.035 || ly > BY1 - BY0 - 0.035) return put(LEATHER)
  if (lx < 0.05) return put(PAGE, 0.78 + lx * 3)
  const k = 0.94 + Math.min(0.06, lx * 0.2)
  const tx = right ? lx : BW - lx // left to right on the page
  if (!right) {
    // an engraving in sepia: dark below and to the left, a burst of light at the top right
    const px = (tx - 0.14) / (BW - 0.3)
    const py = (ly - 0.1) / 0.66
    if (px < -0.04 || px > 1.04 || py < -0.04 || py > 1.04) return put(PAGE, k)
    if (px < 0 || px > 1 || py < 0 || py > 1) return put(SEPIA[1])
    const light = len(px - 0.62, py - 0.3)
    const t = clamp(1.1 - light * 1.6 - Math.max(0, py - 0.55) * 0.8 + (hash((px * 24) | 0, (py * 30) | 0) - 0.5) * 0.35, 0, 0.99)
    return put(SEPIA[(t * SEPIA.length) | 0])
  }
  const line = Math.floor((ly - 0.1) / 0.058)
  const fl = (ly - 0.1) / 0.058 - line
  if (line < 0 || line > 11 || fl > 0.45) return put(PAGE, k)
  if (tx < 0.13 || tx > BW - 0.1) return put(PAGE, k)
  if (line === 0 && tx < 0.2) return put(LEATHER_HI) // a red initial
  const end = line === 11 ? 0.4 : line === 5 ? 0.58 : BW - 0.1
  if (tx > end) return put(PAGE, k)
  const word = Math.floor(tx / 0.11 + line * 3.7)
  return hash(word, line) > 0.18 && frac(tx / 0.11 + line * 3.7) < 0.86 ? put(INK) : put(PAGE, k)
}
function coverPaint(x, y) {
  const ly = y - BY0
  const lx = x - LX
  const edge = Math.min(lx, BW - lx, ly, BY1 - BY0 - ly)
  if (edge > 0.07 && edge < 0.1) return put(GOLD)
  if (len(lx - BW / 2, ly - (BY1 - BY0) / 2) < 0.12) return put(GOLD, 0.9)
  return put(LEATHER)
}
const pagesR = add({ x0: LX, x1: LX + BW, y0: BY0, y1: BY1, z0: BZ, h: BZ + BT, c: PAGE_EDGE, top: PAGE, topPaint: coverPaint }, false)
const pagesL = add({ x0: LX - BW, x1: LX, y0: BY0, y1: BY1, z0: BZ, h: BZ + BT, c: PAGE_EDGE, top: PAGE, topPaint: pagePaint, hidden: true }, false)
const coverBits = []
for (let i = 0; i < 4; i++) {
  coverBits.push(add({ x0: LX, x1: LX, y0: BY0, y1: BY1, z0: BZ, h: BZ, c: LEATHER, top: LEATHER, hidden: true }, false))
}
/** lay the book out for how open it is, 0 shut to 1 open */
function poseBook(k) {
  const open = k > 0.985
  const shut = k < 0.015
  pagesR.topPaint = shut ? coverPaint : pagePaint
  pagesR.c = shut ? LEATHER : PAGE_EDGE
  pagesL.hidden = !open
  const th = k * Math.PI
  const cs = Math.cos(th)
  const sn = Math.sin(th)
  for (let i = 0; i < 4; i++) {
    const b = coverBits[i]
    b.hidden = open || shut
    if (b.hidden) continue
    const r = ((i + 0.5) * BW) / 4
    const cx = LX + r * cs
    const cz = BZ + BT + r * sn
    const ex = Math.abs(cs) * (BW / 8) + 0.035
    const ez = Math.abs(sn) * (BW / 8) + 0.035
    b.x0 = cx - ex
    b.x1 = cx + ex
    b.z0 = Math.max(BZ, cz - ez)
    b.h = cz + ez
    // past upright, the inside of the cover faces up: the endpaper
    b.top = th < Math.PI / 2 ? LEATHER : PAGE_EDGE
  }
}
poseBook(0)

// ── the lantern ──
// a wrought-iron floor lantern beside the book stand, always lit: amber glass round a flame that flickers.
// It warms whatever is near it and glows in the gloom at the far end of the hall, to draw the eye there.
const LAMP_X = LX + 2.0
const LAMP_Y = LY - 0.6
const LAMP_Z = 5.5 // the middle of its glass
const LAMP_R = 9 // how far its light reaches
const FLAME = [255, 236, 170]
const AMBER = [214, 132, 44]
const AMBER_HI = [255, 196, 96]
let lampFlick = 1 // how bright it burns this frame, about 1
function postPaint(_xFace, _s, z) {
  // a twisted shaft: a light turn every so often
  return frac(z * 2.2) < 0.18 ? put(IRON, 1.6) : put(IRON)
}
/** the glass: a flame in the middle, amber round it, an iron frame at the corners and edges */
function glassPaint(xFace, s, z) {
  const u = s - (xFace ? LAMP_Y : LAMP_X)
  const a = Math.abs(u)
  if (a > 0.25 || z < 5.11 || z > 5.98) return put(IRON, 1.2)
  if (Math.abs(z - 5.55) < 0.02) return put(IRON, 1.2) // a band round its middle
  const fz = (z - 5.3) / (0.42 * lampFlick)
  if (fz > 0 && fz < 1 && a < 0.075 * Math.sin(Math.PI * Math.pow(fz, 0.7))) return put(FLAME)
  const g = (1 - a / 0.25) * (1 - Math.abs(z - 5.45) / 0.55)
  return g > 0.42 ? put(AMBER_HI, 0.9 + 0.1 * lampFlick) : put(AMBER, 0.78 + g * 0.5)
}
add({ x0: LAMP_X - 0.42, x1: LAMP_X + 0.42, y0: LAMP_Y - 0.42, y1: LAMP_Y + 0.42, z0: 0, h: 0.18, c: IRON, top: [58, 56, 62] }, true)
add({ x0: LAMP_X - 0.22, x1: LAMP_X + 0.22, y0: LAMP_Y - 0.22, y1: LAMP_Y + 0.22, z0: 0.18, h: 0.45, c: IRON, top: IRON }, false)
add({ x0: LAMP_X - 0.07, x1: LAMP_X + 0.07, y0: LAMP_Y - 0.07, y1: LAMP_Y + 0.07, z0: 0.45, h: 4.95, c: IRON, top: IRON, paint: postPaint }, false)
add({ x0: LAMP_X - 0.2, x1: LAMP_X + 0.2, y0: LAMP_Y - 0.2, y1: LAMP_Y + 0.2, z0: 4.95, h: 5.06, c: IRON, top: IRON }, false)
add({ x0: LAMP_X - 0.3, x1: LAMP_X + 0.3, y0: LAMP_Y - 0.3, y1: LAMP_Y + 0.3, z0: 5.06, h: 6.04, c: AMBER, top: IRON, paint: glassPaint, glow: true }, false)
for (const [w, z0, z1] of [[0.38, 6.04, 6.16], [0.26, 6.16, 6.3], [0.14, 6.3, 6.42], [0.04, 6.42, 6.78]]) {
  add({ x0: LAMP_X - w, x1: LAMP_X + w, y0: LAMP_Y - w, y1: LAMP_Y + w, z0, h: z1, c: IRON, top: IRON }, false)
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
// the boxes that can show this frame, and the columns each can cover
const VIS = new Array(BOXES.length)
const VC0 = new Int32Array(BOXES.length)
const VC1 = new Int32Array(BOXES.length)

// colours the room paints with, made once
const C_118_146_96 = [118, 146, 96]
const C_120_92_60 = [120, 92, 60]
const C_122_96_140 = [122, 96, 140]
const C_150_166_190 = [150, 166, 190]
const C_170_54_44 = [170, 54, 44]
const C_190_176_128 = [190, 176, 128]
const C_196_150_84 = [196, 150, 84]
const C_196_188_170 = [196, 188, 170]
const C_200_222_240 = [200, 222, 240]
const C_212_204_188 = [212, 204, 188]
const C_214_178_146 = [214, 178, 146]
const C_222_184_150 = [222, 184, 150]
const C_236_228_212 = [236, 228, 212]
const C_252_248_236 = [252, 248, 236]
const C_52_74_140 = [52, 74, 140]

export function createLibraryRoom() {
  const me = { x: LW / 2, y: LD - 2, yaw: 0 }
  let R = 0, G = 0, B = 0
  let dark = 0
  let skyC = C_200_222_240
  let glowC = C_252_248_236
  let zb = new Float32Array(0)
  let bookK = 0 // how open the book on the stand is
  let near = false
  let dismissed = false // he turned: the book stays shut until he leaves the stand and comes back
  let clock = 0
  let dirty = true // something in the hall has changed (the book): draw it again

  function set(c, k = 1) {
    R = c[0] * k
    G = c[1] * k
    B = c[2] * k
  }

  function enter() {
    me.x = DOOR_U
    me.y = LD - 1.6
    me.yaw = 0
    near = false
    dismissed = false
    bookK = 0
    poseBook(0)
    dirty = true
  }

  /** walk: turn and move from -1 to 1. True when the man has walked out through the door. */
  function step(dt, turn, move, side = 0) {
    clock += dt
    const at = Math.hypot(me.x - LX, me.y - LY) < READ_R
    if (!at) dismissed = false
    // turning shuts the book first; the view does not turn until it is shut
    if (turn !== 0 && bookK > 0) dismissed = true
    near = at && !dismissed
    const goal = near ? 1 : 0
    if (bookK !== goal) {
      // as long as the book on the page takes: about a second either way
      bookK = goal > bookK ? Math.min(1, bookK + dt / 1.15) : Math.max(0, bookK - dt / 1.0)
      poseBook(bookK * bookK * (3 - 2 * bookK))
      dirty = true
    }
    if (bookK === 0) me.yaw += turn * TURN * dt
    if (move === 0 && side === 0) return false
    const sn = Math.sin(me.yaw)
    const cs = Math.cos(me.yaw)
    const k = (WALK * dt) / Math.max(1, Math.hypot(move, side))
    const nx = me.x + (sn * move + cs * side) * k
    const ny = me.y + (-cs * move + sn * side) * k
    if (ny > LD - BODY && Math.abs(nx - DOOR_U) < DOOR_HW - 0.15) {
      near = false
      return true
    }
    const blocked = (x, y) => SOLID.some((b) => x > b.x0 - BODY && x < b.x1 + BODY && y > b.y0 - BODY && y < b.y1 + BODY)
    const cx = clamp(nx, BODY, LW - BODY)
    const cy = clamp(ny, BODY, LD - BODY)
    if (!blocked(cx, cy)) { me.x = cx; me.y = cy } else if (!blocked(cx, me.y)) me.x = cx
    else if (!blocked(me.x, cy)) me.y = cy
    return false
  }

  /** terracotta bricks in herringbone */
  function floorAt(x, y, dist) {
    const s = 0.45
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
    let r = 194 + (h - 0.5) * 34
    let g = 124 + (h - 0.5) * 26
    let b = 80 + (h - 0.5) * 18
    if (edge) { r -= 46; g -= 36; b -= 24 }
    // a pool of light from the windows above, down the middle of the hall
    const mid = 1.06 - Math.min(0.12, Math.abs(x - LW / 2) * 0.012)
    r *= mid
    g *= mid
    b *= mid
    const t = clamp((dist - 10) / 14, 0, 1)
    R = r + (184 - r) * t
    G = g + (120 - g) * t
    B = b + (78 - b) * t
  }

  function books(u, z, z0, z1) {
    const c = bookCol(u, z, z0, z1)
    R = c[0]
    G = c[1]
    B = c[2]
  }

  /** the upper storey against a wall: books, a frieze over them, and the cornice the vault springs from */
  function upperWall(u, z) {
    if (z > 12.15) {
      if (z < 12.34) set(CREAM_DK, frac(u * 4) < 0.5 ? 0.9 : 1)
      else set(z > 12.5 ? CREAM : CREAM_DK)
      return
    }
    if (z > UP_TOP) { set(WOOD); return }
    books(u, z, GAL + 0.15, UP_TOP)
  }

  /** the painted lunette over the far end: a gilt frame, a sky, and a figure in a medallion with two more
   * kneeling either side on clouds. (du, dz) from the middle of the spring line. */
  function fresco(du, dz) {
    const r = len(du / VA, dz / VH)
    if (r > 0.955) { set(CREAM_DK); return }
    if (r > 0.915) { set(GOLD, r > 0.94 ? 0.82 : 1); return }
    if (r > 0.9) { set(C_120_92_60); return }
    // the medallion
    const mr = len(du / 1.9, (dz - 2.55) / 2.1)
    if (mr < 1.12 && mr > 1) { set(GOLD, mr > 1.07 ? 0.8 : 1); return }
    if (mr <= 1) {
      // halo, head, a red robe and a blue mantle over it
      const hr = len(du, dz - 3.45)
      if (hr < 0.3) { set(C_222_184_150); return }
      if (Math.abs(hr - 0.5) < 0.06) { set(GOLD); return }
      if (dz > 0.75 && dz < 3.15) {
        const half = 0.32 + (3.15 - dz) * 0.3
        const a = Math.abs(du)
        if (a < half) {
          if (a > half * 0.55 || (dz < 1.6 && a > half * 0.25)) { set(C_52_74_140); return }
          set(C_170_54_44)
          return
        }
      }
      set(dz > 2.6 ? C_190_176_128 : C_150_166_190, 1 + (dz - 2.5) * 0.04)
      return
    }
    // the figures either side, kneeling towards the middle
    for (const sx of [-1, 1]) {
      const fx = du - sx * 6.4
      if (len(fx, dz - 2.3) < 0.28) { set(C_214_178_146); return }
      if (dz > 0.5 && dz < 2.05) {
        const half = 0.25 + (2.05 - dz) * 0.42
        if (Math.abs(fx + sx * (2.05 - dz) * 0.3) < half) { set(sx < 0 ? C_196_150_84 : C_122_96_140); return }
      }
    }
    // clouds along the bottom, sky above
    const cloud = 0.9 + Math.sin(du * 1.3) * 0.35 + Math.sin(du * 0.47 + 1) * 0.3
    if (dz < cloud) { set(C_236_228_212, 0.94 + dz * 0.05); return }
    const k = clamp(dz / VH, 0, 1)
    R = 214 - k * 50
    G = 196 - k * 24
    B = 156 + k * 40
  }

  function wallAt(w, u, z) {
    const span = w & 1 ? LD : LW
    if (z > ZS) {
      // above the cornice: only an end wall, inside the vault's arch
      const du = u - LW / 2
      const dz = z - ZS
      if (w === 0) { fresco(du, dz); return }
      // over the door, a round window
      const r = len(du, dz - 2.5)
      if (r < 1.3) {
        if (Math.abs(du) < 0.06 || Math.abs(dz - 2.5) < 0.06) set(IRON)
        else set(glowC)
        return
      }
      if (r < 1.6) { set(CREAM_DK); return }
      set(CREAM)
      return
    }
    if (w === 2) {
      const du = Math.abs(u - DOOR_U)
      if (du < DOOR_HW && z < DOOR_H) {
        if (z > 3.4) { set(skyC, 1); return }
        if (z > 2.2) { set(C_118_146_96, 1 - dark * 0.75); return }
        set(C_196_188_170, 1 - dark * 0.7)
        return
      }
      if (du < DOOR_HW + 0.45 && z < DOOR_H + 0.55) {
        set(WOOD_DK)
        return
      }
      // the door wall has one storey of books, the gallery's height
      const post = Math.abs(du - 2.4) < 0.45 || u < 1.8 || u > span - 1.8
      if (post && z < 12.15) {
        set(Math.abs(u * 8 - Math.round(u * 8)) < 0.18 ? WOOD_DK : WOOD)
        return
      }
      if (z < 12.15) {
        if (z > UP_TOP) { set(WOOD); return }
        books(u, z, 0.4, UP_TOP)
        return
      }
      upperWall(u, z)
      return
    }
    upperWall(u, z)
  }

  /** the vault: coffers in a grid laid along its curve, and daylight along the foot of each side */
  function vaultAt(x, y, z) {
    const ph = Math.atan2((z - ZS) / VH, (x - LW / 2) / VA) // 0 at the right spring, π at the left
    const foot = Math.min(ph, Math.PI - ph)
    if (foot < 0.15) {
      // the light: windows hidden in the vault's foot, with a frame between each bay
      const bay = Math.abs(frac((y - 1) / 6) - 0.5)
      if (bay > 0.46 || foot < 0.025) set(CREAM_DK)
      else set(glowC, 1.02 - foot * 0.6)
      return
    }
    if (foot < 0.2) { set(CREAM_DK, foot < 0.175 ? 0.92 : 1); return }
    const s = (ph - Math.PI / 2) * (VA + VH) * 0.5
    const S = 4.3
    const u = s / S + 0.5
    const v = (y - LD / 2) / S + 0.5
    const su = frac(u) - 0.5
    const sv = frac(v) - 0.5
    const fu = Math.abs(su)
    const fv = Math.abs(sv)
    const light = 0.9 + 0.12 * Math.sin(ph)
    // small square coffers where four ribs meet
    const cn = 1 - fu - fv
    if (cn < 0.13) { set(cn < 0.09 ? PANEL : CREAM_DK, light); return }
    const oct = Math.max(fu, fv, (fu + fv) * 0.72)
    if (oct > 0.43) { set(CREAM, light); return }
    if (oct > 0.37) { set(CREAM_DK, light); return }
    if (oct > 0.345) { set(CREAM, light * 0.96); return }
    // the rosette: a centre, petals, and two rings
    const r = len(fu, fv)
    const petal = Math.cos(Math.atan2(sv, su) * 8)
    if (r < 0.06) set(ROSETTE, light)
    else if (r < 0.2 && petal > 0.35 - r * 2) set(ROSETTE, light * (1.05 - r))
    else if (Math.abs(r - 0.24) < 0.018) set(ROSETTE, light)
    else set(r < 0.28 ? PANEL : C_212_204_188, light)
  }

  /** where a ray along (dx, ·) climbing zr a unit leaves the vault through its upper side */
  function vaultT(dx, zr) {
    const p = (me.x - LW / 2) / VA
    const q = dx / VA
    const r0 = (EYE - ZS) / VH
    const s = zr / VH
    const a = q * q + s * s
    const b = p * q + r0 * s
    const c = p * p + r0 * r0 - 1
    const disc = b * b - a * c
    if (disc < 0 || a < 1e-12) return 1e9
    return (-b + Math.sqrt(disc)) / a
  }

  /** how much of the lantern's light reaches (x, y, z): 0 out of its reach, about 1 at the glass */
  function lampAt(x, y, z) {
    const ax = x - LAMP_X
    const ay = y - LAMP_Y
    if (ax > LAMP_R || ax < -LAMP_R || ay > LAMP_R || ay < -LAMP_R) return 0
    const d = Math.sqrt(ax * ax + ay * ay + (z - LAMP_Z) * (z - LAMP_Z))
    if (d >= LAMP_R) return 0
    const q = 1 - d / LAMP_R
    return q * q * lampFlick
  }
  /** a pixel in the colour (r, g, b), lit by the room and warmed by the lantern by f */
  const pix = (r, g, b, f) =>
    (255 << 24 |
      (clamp(b * (1 + 0.1 * f) + 10 * f, 0, 255) << 16) |
      (clamp(g * (1 + 0.35 * f) + 46 * f, 0, 255) << 8) |
      clamp(r * (1 + 0.45 * f) + 72 * f, 0, 255)) >>> 0

  /** columns c0 to c1 of the hall at W × H into fb, and their depths into zb. A box behind the eye is left out. */
  function draw(fb, W, H, night, zb, c0, c1) {
    dark = clamp(night, 0, 1)
    skyC = [200 + (24 - 200) * dark, 222 + (34 - 222) * dark, 240 + (70 - 240) * dark]
    glowC = [252 + (40 - 252) * dark, 248 + (54 - 248) * dark, 236 + (96 - 236) * dark]
    const focal = Math.max(W, H * 0.75) / 2 / Math.tan(0.62)
    const cy = H * 0.52
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    const plane = W / 2 / focal
    const rx = Math.cos(me.yaw) * plane
    const ry = Math.sin(me.yaw) * plane
    const lr = 1 - dark * 0.1
    const lg = 1 - dark * 0.16
    const lb = 1 - dark * 0.28
    lampFlick = 1 // the light on things holds still; the flicker is in the glow, laid on each frame
    const cosY = Math.cos(me.yaw)
    const sinY = Math.sin(me.yaw)
    // Which boxes can show this frame, and over which columns: from the corners of each, seen from the eye.
    // One behind the eye is left out; one the eye's plane cuts through might show in any column.
    let nv = 0
    for (const b of BOXES) {
      if (b.hidden) continue
      let lo = 1e9
      let hi = -1e9
      let behind = 0
      for (let i = 0; i < 4; i++) {
        const ex = (i & 1 ? b.x1 : b.x0) - me.x
        const ey = (i & 2 ? b.y1 : b.y0) - me.y
        const tz = ex * fx + ey * fy
        if (tz <= 0.05) { behind++; continue }
        const c = ((ex * cosY + ey * sinY) / (tz * plane) + 1) * (W / 2)
        if (c < lo) lo = c
        if (c > hi) hi = c
      }
      if (behind === 4) continue
      if (behind) { lo = 0; hi = W }
      if (hi < -1 || lo > W + 1) continue
      VIS[nv] = b
      VC0[nv] = Math.floor(lo) - 1
      VC1[nv] = Math.ceil(hi) + 1
      nv++
    }
    for (let row = 0; row < H; row++) {
      const o = row * W + c0
      zb.fill(1e9, o, o + (c1 - c0))
    }
    for (let col = c0; col < c1; col++) {
      const cam = (2 * (col + 0.5)) / W - 1
      const dx = fx + rx * cam
      const dy = fy + ry * cam
      // the boxes first: each pixel takes the nearest
      for (let v = 0; v < nv; v++) {
        if (col < VC0[v] || col > VC1[v]) continue
        const b = VIS[v]
        let tn = -1e9
        let tf = 1e9
        let xFace = false
        if (Math.abs(dx) < 1e-9) { if (me.x < b.x0 || me.x > b.x1) continue }
        else {
          const a1 = (b.x0 - me.x) / dx
          const a2 = (b.x1 - me.x) / dx
          tn = a1 < a2 ? a1 : a2
          tf = a1 < a2 ? a2 : a1
          xFace = true
        }
        if (Math.abs(dy) < 1e-9) { if (me.y < b.y0 || me.y > b.y1) continue }
        else {
          const a1 = (b.y0 - me.y) / dy
          const a2 = (b.y1 - me.y) / dy
          const n = a1 < a2 ? a1 : a2
          if (n > tn) { tn = n; xFace = false }
          const fa = a1 < a2 ? a2 : a1
          if (fa < tf) tf = fa
        }
        if (tn >= tf || tf <= 0.05 || tn <= 0.05) continue
        const shade = (xFace ? 0.82 : 0.94) * (1 - Math.min(0.28, tn * 0.006))
        const zFoot = b.z0 || 0
        const rTop = Math.max(0, Math.ceil(cy - ((b.h - EYE) * focal) / tn - 0.5))
        const rBot = Math.min(H, Math.ceil(cy + ((EYE - zFoot) * focal) / tn - 0.5))
        const along = xFace ? me.y + dy * tn : me.x + dx * tn
        const hx = me.x + dx * tn
        const hy = me.y + dy * tn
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
          if (b.glow) fb[o] = (255 << 24 | (clamp(c[2], 0, 255) << 16) | (clamp(c[1], 0, 255) << 8) | clamp(c[0], 0, 255)) >>> 0
          else fb[o] = pix(c[0] * shade * lr, c[1] * shade * lg, c[2] * shade * lb, lampAt(hx, hy, z))
        }
        if (EYE > b.h) {
          const e = EYE - b.h
          const r0 = Math.max(0, Math.ceil(cy + (e * focal) / tf - 0.5))
          const r1 = Math.min(H, Math.ceil(cy + (e * focal) / tn - 0.5))
          const kk = 1.05 * (1 - Math.min(0.28, tn * 0.006))
          for (let row = r0; row < r1; row++) {
            const tt = (e * focal) / (row + 0.5 - cy)
            const o = row * W + col
            if (tt < tn || tt > tf || zb[o] <= tt) continue
            const px = me.x + dx * tt
            const py = me.y + dy * tt
            const c = b.topPaint ? b.topPaint(px, py) : b.top
            zb[o] = tt
            fb[o] = pix(c[0] * kk * lr, c[1] * kk * lg, c[2] * kk * lb, lampAt(px, py, b.h))
          }
        }
      }
      // then the hall, only where no box has drawn: every box stands inside it, so is always nearer
      let t = 1e9
      let w = 0
      if (dx > 1e-6) { t = (LW - me.x) / dx; w = 1 } else if (dx < -1e-6) { t = -me.x / dx; w = 3 }
      if (dy > 1e-6) { const ty = (LD - me.y) / dy; if (ty < t) { t = ty; w = 2 } }
      else if (dy < -1e-6) { const ty = -me.y / dy; if (ty < t) { t = ty; w = 0 } }
      const hx = me.x + dx * t
      const hy = me.y + dy * t
      const u = w === 0 ? hx : w === 1 ? hy : w === 2 ? LW - hx : LD - hy
      const bot = cy + (EYE * focal) / t
      const fade = 1 - Math.min(0.28, t * 0.006)
      for (let row = 0; row < H; row++) {
        const o = row * W + col
        if (zb[o] < 1e9) continue
        let d
        let k = fade
        let f = 0
        const zr = (cy - row - 0.5) / focal
        if (row >= bot) {
          d = (EYE * focal) / (row + 0.5 - cy)
          floorAt(me.x + dx * d, me.y + dy * d, d)
          k = 1 - Math.min(0.28, d * 0.006)
          f = lampAt(me.x + dx * d, me.y + dy * d, 0)
        } else {
          const zw = EYE + zr * t
          const tv = zw > ZS ? vaultT(dx, zr) : 1e9
          if (tv < t) {
            d = tv
            vaultAt(me.x + dx * d, me.y + dy * d, EYE + zr * d)
            k = 1 - Math.min(0.24, d * 0.005)
          } else {
            d = t
            wallAt(w, u, zw)
            k *= WALL_LIGHT[w]
            f = lampAt(hx, hy, zw)
          }
        }
        zb[o] = d
        fb[o] = pix(R * k * lr, G * k * lg, B * k * lb, f)
      }
    }
  }

  /** the lantern's glow round its glass, flickering, in dithered steps, on whatever is not in front of it */
  function halo(fb, W, H) {
    lampFlick = 0.9 + 0.06 * Math.sin(clock * 11.3) + 0.04 * Math.sin(clock * 23.7 + 1.3)
    const focal = Math.max(W, H * 0.75) / 2 / Math.tan(0.62)
    const cy = H * 0.52
    const fx = Math.sin(me.yaw)
    const fy = -Math.cos(me.yaw)
    const plane = W / 2 / focal
    const relx = LAMP_X - me.x
    const rely = LAMP_Y - me.y
    const tz = relx * fx + rely * fy
    if (tz > 0.4) {
      const lat = relx * Math.cos(me.yaw) + rely * Math.sin(me.yaw)
      const sc = (lat / (tz * plane) + 1) * (W / 2)
      const sr = cy - ((LAMP_Z - EYE) * focal) / tz
      // never smaller than a few pixels across, so it still catches the eye from the door
      const rad = Math.max((1.7 * focal) / tz, H * 0.045)
      const c0 = Math.max(0, Math.floor(sc - rad))
      const c1 = Math.min(W - 1, Math.ceil(sc + rad))
      const r0 = Math.max(0, Math.floor(sr - rad))
      const r1 = Math.min(H - 1, Math.ceil(sr + rad))
      for (let row = r0; row <= r1; row++) {
        const ry2 = (row + 0.5 - sr) * (row + 0.5 - sr)
        const span = rad * rad - ry2
        if (span <= 0) continue
        const half = Math.sqrt(span)
        const a0 = Math.max(c0, Math.floor(sc - half))
        const a1 = Math.min(c1, Math.ceil(sc + half))
        for (let col = a0; col <= a1; col++) {
          const dd = Math.sqrt((col + 0.5 - sc) * (col + 0.5 - sc) + ry2) / rad
          if (dd >= 1) continue
          const o = row * W + col
          if (!(zb[o] >= tz - 0.5)) continue
          const h = Math.floor(((1 - dd) * (1 - dd) * 0.5 * lampFlick) * 5 + BAYER[(row & 3) * 4 + (col & 3)] / 16) / 5
          if (h <= 0) continue
          const p = fb[o]
          const r = Math.min(255, (p & 255) + 255 * h)
          const g = Math.min(255, ((p >> 8) & 255) + 168 * h)
          const bb = Math.min(255, ((p >> 16) & 255) + 64 * h)
          fb[o] = (255 << 24 | (bb << 16) | (g << 8) | r) >>> 0
        }
      }
    }
  }

  // The hall is drawn whole, at one fixed size, and scaled up, so full screen costs the same as a window.
  // Turning draws that picture again. What is behind the eye is never drawn.
  const CAP_W = 240
  const CAP_H = 150
  let picture = new Uint32Array(0)
  let glowed = new Uint32Array(0)
  let pw = 0
  let ph = 0
  let fX = NaN
  let fY = NaN
  let fYaw = NaN
  let fNight = -1
  let scaled = new Uint32Array(0)
  let sW = 0
  let sH = 0
  let scaledNew = true

  /** the size the hall is drawn at: never larger than the caps, the same shape as the screen */
  function viewSize(W, H) {
    const s = Math.min(1, CAP_W / W, CAP_H / H)
    return [Math.max(8, Math.round(W * s)), Math.max(8, Math.round(H * s))]
  }

  function render(fb, W, H, night) {
    const [w, h] = viewSize(W, H)
    if (pw !== w || ph !== h) {
      picture = new Uint32Array(w * h)
      glowed = new Uint32Array(w * h)
      zb = new Float32Array(w * h)
      pw = w
      ph = h
      fX = NaN
      scaledNew = true
    }
    const nq = Math.round(clamp(night, 0, 1) * 60) / 60 // the hour, in steps too small to see
    if (me.x !== fX || me.y !== fY || me.yaw !== fYaw || nq !== fNight || dirty) {
      fX = me.x
      fY = me.y
      fYaw = me.yaw
      fNight = nq
      dirty = false
      draw(picture, w, h, nq, zb, 0, w)
      scaledNew = true
    }
    if (sW !== W || sH !== H) {
      scaled = new Uint32Array(W * H)
      sW = W
      sH = H
      scaledNew = true
    }
    if (scaledNew) {
      glowed.set(picture)
      halo(glowed, w, h)
      if (w === W && h === H) scaled.set(glowed)
      else {
        for (let row = 0; row < H; row++) {
          const sy = Math.min(h - 1, (row * h / H) | 0) * w
          const dy = row * W
          for (let col = 0; col < W; col++) scaled[dy + col] = glowed[sy + Math.min(w - 1, (col * w / W) | 0)]
        }
      }
      scaledNew = false
    }
    fb.set(scaled)
  }

  /** draw the hall a few times, small, so the browser has made its code quick before anyone walks in */
  function warm() {
    const w = 120
    const h = 90
    const f = new Uint32Array(w * h)
    const z = new Float32Array(w * h)
    const keep = { x: me.x, y: me.y, yaw: me.yaw }
    const views = [[DOOR_U, LD - 1.6, 0], [12, 20, Math.PI / 2], [12, 10, 0.3]]
    for (const [x, y, yaw] of views) {
      me.x = x
      me.y = y
      me.yaw = yaw
      draw(f, w, h, 0, z, 0, w)
      halo(f, w, h)
    }
    Object.assign(me, keep)
    dirty = true
  }
  if (typeof window !== 'undefined') window.setTimeout(warm, 2500)

  return {
    enter,
    step,
    render,
    me,
    /** standing at the book stand: the book is open (or opening) */
    get nearBook() { return near },
  }
}
