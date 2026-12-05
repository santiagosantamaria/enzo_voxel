// Inside the library: one hall, seen in first person. Dark wood cases of books line both long walls and
// the ends, in two storeys, with a wrought-iron gallery between them and fluted pilasters dividing the
// bays. The ceiling is a cream vault of octagonal coffers, each with a rosette, and the far end holds a
// painted lunette. A long oak table runs down the middle with green chairs along it. The floor is a
// herringbone parquet. The door out is in the middle of the near wall.
//
// It has its own renderer, a ray caster, as the museum does: the hall is a box, so each column of the
// frame finds the wall its ray meets, and each row above or below it the ceiling or the floor. The table,
// the chairs, the pilasters and the gallery rails are boxes drawn over that.
//
// Room units are the world's: the man is about 5.5 tall. x runs across the hall, y from the far wall
// (y = 0) to the door wall (y = LD). Forward is (sin yaw, −cos yaw), as outside.

const LW = 24
const LD = 40
const EYE = 4.4
const CEIL = 14
const DOOR_U = LW / 2
const DOOR_HW = 1.6
const DOOR_H = 6.6
const BODY = 0.85
const WALK = 9
const TURN = 2.1
const GALLERY = 6.7 // the iron rail, between the two storeys of books

const WOOD = [96, 62, 38]
const WOOD_DK = [62, 38, 24]
const WOOD_HI = [128, 86, 52]
const CREAM = [228, 220, 204]
const CREAM_DK = [196, 184, 164]
const PANEL = [176, 168, 154]
const ROSETTE = [120, 110, 98]
const IRON = [42, 40, 44]
const GREEN = [78, 112, 82]
const GREEN_DK = [52, 82, 58]
const GREEN_HI = [112, 146, 112]
const SPINES = [
  [148, 52, 46], [52, 74, 122], [168, 142, 78], [58, 98, 66],
  [122, 74, 48], [86, 58, 44], [156, 144, 118], [44, 52, 68],
  [176, 112, 64], [72, 48, 64],
]

// walls: 0 the far end (y = 0), 1 the right (x = LW), 2 the door (y = LD), 3 the left (x = 0).
// u runs along each from left to right as seen from inside.
const WALL_LIGHT = [0.92, 0.84, 0.8, 0.88]
const BAYS = [4, 10, 16, 22, 28, 34] // pilasters along the long walls, in y

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
function hash(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

const BOXES = []
const SOLID = []
function add(b, solid) {
  BOXES.push(b)
  if (solid) SOLID.push(b)
}

// the table down the middle, and four green chairs along each side
const TX0 = 8.6
const TX1 = 15.4
const TY0 = 12
const TY1 = 30
add({ x0: TX0, x1: TX1, y0: TY0, y1: TY1, z0: 1.42, h: 1.58, c: WOOD, top: WOOD_HI }, true)
for (const [sx, sy] of [[TX0, TY0], [TX1, TY0], [TX0, TY1], [TX1, TY1], [TX0, 21], [TX1, 21]]) {
  add({ x0: sx - 0.18, x1: sx + 0.18, y0: sy - 0.18, y1: sy + 0.18, z0: 0, h: 1.42, c: WOOD_DK, top: WOOD }, false)
}
for (const side of [-1, 1]) {
  const cx = side < 0 ? 7.15 : 16.85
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
// a fluted pilaster in each bay, standing proud of the shelves
for (const y of BAYS) {
  for (const x0 of [0.15, LW - 1.05]) {
    add({ x0, x1: x0 + 0.9, y0: y - 0.38, y1: y + 0.38, z0: 0, h: 12.4, c: WOOD, top: WOOD_HI }, true)
    add({ x0: x0 - 0.08, x1: x0 + 0.98, y0: y - 0.5, y1: y + 0.5, z0: 6.15, h: 6.85, c: WOOD_HI, top: WOOD_HI }, false)
    add({ x0: x0 - 0.06, x1: x0 + 0.96, y0: y - 0.48, y1: y + 0.48, z0: 11.7, h: 12.55, c: WOOD_HI, top: CREAM }, false)
  }
}
// the iron gallery, a thin screen in front of each long wall: paint leaves the gaps empty
function railPaint(xFace, s, z) {
  if (!xFace) return null
  const u = s - Math.floor(s)
  const wave = Math.sin(s * 2.4)
  if (z > GALLERY + 0.28 || z < GALLERY - 0.22) return IRON
  if (Math.abs(wave) > 0.55 && u > 0.15 && u < 0.85) return IRON
  if (Math.abs(u - 0.5) < 0.04) return IRON
  return null
}
add({ x0: 1.05, x1: 1.22, y0: 2, y1: LD - 2, z0: GALLERY - 0.35, h: GALLERY + 0.42, c: IRON, top: IRON, paint: railPaint }, false)
add({ x0: LW - 1.22, x1: LW - 1.05, y0: 2, y1: LD - 2, z0: GALLERY - 0.35, h: GALLERY + 0.42, c: IRON, top: IRON, paint: railPaint }, false)

export function createLibraryRoom() {
  const me = { x: LW / 2, y: LD - 2, yaw: 0 }
  let R = 0, G = 0, B = 0
  let dark = 0
  let skyC = [200, 222, 240]
  let zb = new Float32Array(0)

  function set(c, k = 1) {
    R = c[0] * k
    G = c[1] * k
    B = c[2] * k
  }

  function enter() {
    me.x = DOOR_U
    me.y = LD - 1.6
    me.yaw = 0
  }

  /** walk: turn and move from -1 to 1. True when the man has walked out through the door. */
  function step(dt, turn, move, side = 0) {
    me.yaw += turn * TURN * dt
    if (move === 0 && side === 0) return false
    const sn = Math.sin(me.yaw)
    const cs = Math.cos(me.yaw)
    const k = (WALK * dt) / Math.max(1, Math.hypot(move, side))
    const nx = me.x + (sn * move + cs * side) * k
    const ny = me.y + (-cs * move + sn * side) * k
    if (ny > LD - BODY && Math.abs(nx - DOOR_U) < DOOR_HW - 0.15) return true
    const blocked = (x, y) => SOLID.some((b) => x > b.x0 - BODY && x < b.x1 + BODY && y > b.y0 - BODY && y < b.y1 + BODY)
    const cx = clamp(nx, BODY, LW - BODY)
    const cy = clamp(ny, BODY, LD - BODY)
    if (!blocked(cx, cy)) { me.x = cx; me.y = cy } else if (!blocked(cx, me.y)) me.x = cx
    else if (!blocked(me.x, cy)) me.y = cy
    return false
  }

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
    let r = 188 + (h - 0.5) * 30
    let g = 132 + (h - 0.5) * 24
    let b = 78 + (h - 0.5) * 16
    if (edge) { r -= 40; g -= 32; b -= 22 }
    const t = clamp((dist - 10) / 14, 0, 1)
    R = r + (180 - r) * t
    G = g + (126 - g) * t
    B = b + (74 - b) * t
  }

  /** a bay of books: shelf boards, spines, and the wood of the case */
  function books(u, z) {
    if (z < 0.4 || z > 12.15) return set(z > 12.15 ? CREAM_DK : WOOD_DK)
    const row = (z - 0.4) / 0.62
    const fr = row - Math.floor(row)
    if (fr > 0.84) return set(WOOD)
    const col = Math.floor(u / 0.28)
    const h = hash(col + 3, Math.floor(row) + 5)
    const gap = u / 0.28 - col
    if (gap < 0.07) return set(WOOD_DK)
    const spine = SPINES[(h * SPINES.length) | 0]
    const tall = h > 0.82 && fr < 0.5
    set(tall ? WOOD_HI : spine, 0.82 + (1 - fr) * 0.2)
  }

  function wallAt(w, u, z) {
    const len = w & 1 ? LD : LW
    if (w === 2) {
      const du = Math.abs(u - DOOR_U)
      if (du < DOOR_HW && z < DOOR_H) {
        if (z > 3.4) { set(skyC, 1); return }
        if (z > 2.2) { set([118, 146, 96], 1 - dark * 0.75); return }
        set([196, 188, 170], 1 - dark * 0.7)
        return
      }
      if (du < DOOR_HW + 0.45 && z < DOOR_H + 0.55) {
        set(WOOD_DK)
        return
      }
    }
    // the painted lunette over the far shelves
    if (w === 0 && z > 8.2) {
      const du = u - LW / 2
      const arch = 5.2 * Math.sqrt(Math.max(0, 1 - ((z - 8.2) / 4.6) ** 2))
      if (Math.abs(du) < arch) {
        const r = Math.hypot(du / 5.2, (z - 10.4) / 2.4)
        if (r < 0.45) set([186, 150, 110])
        else if (r < 0.7) set([150, 120, 90])
        else set([168, 186, 204])
        return
      }
    }
    // pilasters are boxes; between them the cases of books
    let nearPost = false
    if (w === 1) {
      for (const y of BAYS) if (Math.abs(u - y) < 0.42) nearPost = true
    } else if (w === 3) {
      for (const y of BAYS) if (Math.abs(u - (LD - y)) < 0.42) nearPost = true
    } else if (Math.abs(u - len / 2) < 0.45 || u < 0.7 || u > len - 0.7) nearPost = true
    if (nearPost && z < 12.4) {
      const flute = Math.abs(u * 8 - Math.round(u * 8)) < 0.18
      set(flute ? WOOD_DK : WOOD, z > GALLERY && z < GALLERY + 0.7 ? 1.05 : 1)
      return
    }
    if (z > 12.15 && z < 12.7) { set(CREAM_DK); return }
    if (z >= 12.7) { set(CREAM); return }
    books(u, z)
  }

  function ceilingAt(x, y) {
    const S = 4.6
    const u = x / S
    const v = y / S
    const fu = Math.abs(u - Math.floor(u) - 0.5)
    const fv = Math.abs(v - Math.floor(v) - 0.5)
    const oct = Math.max(fu, fv, (fu + fv) * 0.72)
    if (oct > 0.44) { set(CREAM); return }
    if (oct > 0.38) { set(CREAM_DK); return }
    const r = Math.hypot(fu, fv)
    const mid = Math.hypot(x - LW / 2, y - LD / 2)
    const light = 1.05 - Math.min(0.12, mid * 0.004)
    if (r < 0.06) set(ROSETTE, light)
    else if (Math.abs(r - 0.12) < 0.025 || Math.abs(r - 0.2) < 0.02) set(ROSETTE, light)
    else set(r < 0.16 ? PANEL : [210, 202, 186], light)
  }

  function render(fb, W, H, night) {
    dark = clamp(night, 0, 1)
    skyC = [200 + (24 - 200) * dark, 222 + (34 - 222) * dark, 240 + (70 - 240) * dark]
    if (zb.length !== W * H) zb = new Float32Array(W * H)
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
    for (let col = 0; col < W; col++) {
      const cam = (2 * (col + 0.5)) / W - 1
      const dx = fx + rx * cam
      const dy = fy + ry * cam
      let t = 1e9
      let w = 0
      if (dx > 1e-6) { t = (LW - me.x) / dx; w = 1 } else if (dx < -1e-6) { t = -me.x / dx; w = 3 }
      if (dy > 1e-6) { const ty = (LD - me.y) / dy; if (ty < t) { t = ty; w = 2 } }
      else if (dy < -1e-6) { const ty = -me.y / dy; if (ty < t) { t = ty; w = 0 } }
      const hx = me.x + dx * t
      const hy = me.y + dy * t
      const u = w === 0 ? hx : w === 1 ? hy : w === 2 ? LW - hx : LD - hy
      const top = cy - ((CEIL - EYE) * focal) / t
      const bot = cy + (EYE * focal) / t
      const fade = 1 - Math.min(0.28, t * 0.006)
      for (let row = 0; row < H; row++) {
        let d
        let k = fade
        if (row < top) {
          d = ((CEIL - EYE) * focal) / (cy - row - 0.5)
          ceilingAt(me.x + dx * d, me.y + dy * d)
          k = 1 - Math.min(0.28, d * 0.006)
        } else if (row >= bot) {
          d = (EYE * focal) / (row + 0.5 - cy)
          floorAt(me.x + dx * d, me.y + dy * d, d)
          k = 1 - Math.min(0.28, d * 0.006)
        } else {
          d = t
          wallAt(w, u, EYE + ((cy - row - 0.5) * t) / focal)
          k *= WALL_LIGHT[w]
        }
        const o = row * W + col
        zb[o] = d
        fb[o] = (255 << 24 | (clamp(B * k * lb, 0, 255) << 16) | (clamp(G * k * lg, 0, 255) << 8) | clamp(R * k * lr, 0, 255)) >>> 0
      }
      for (const b of BOXES) {
        let tn = -1e9
        let tf = 1e9
        let xFace = false
        if (Math.abs(dx) < 1e-9) { if (me.x < b.x0 || me.x > b.x1) continue }
        else {
          const a1 = (b.x0 - me.x) / dx
          const a2 = (b.x1 - me.x) / dx
          tn = Math.min(a1, a2)
          tf = Math.max(a1, a2)
          xFace = true
        }
        if (Math.abs(dy) < 1e-9) { if (me.y < b.y0 || me.y > b.y1) continue }
        else {
          const a1 = (b.y0 - me.y) / dy
          const a2 = (b.y1 - me.y) / dy
          const n = Math.min(a1, a2)
          if (n > tn) { tn = n; xFace = false }
          tf = Math.min(tf, Math.max(a1, a2))
        }
        if (tn >= tf || tf <= 0.05 || tn <= 0.05) continue
        const shade = (xFace ? 0.82 : 0.94) * (1 - Math.min(0.28, tn * 0.006))
        const zFoot = b.z0 || 0
        const rTop = Math.max(0, Math.ceil(cy - ((b.h - EYE) * focal) / tn - 0.5))
        const rBot = Math.min(H, Math.ceil(cy + ((EYE - zFoot) * focal) / tn - 0.5))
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
        if (EYE > b.h) {
          const e = EYE - b.h
          const r0 = Math.max(0, Math.ceil(cy + (e * focal) / tf - 0.5))
          const r1 = Math.min(H, Math.ceil(cy + (e * focal) / tn - 0.5))
          const kk = 1.05 * (1 - Math.min(0.28, tn * 0.006))
          for (let row = r0; row < r1; row++) {
            const tt = (e * focal) / (row + 0.5 - cy)
            const o = row * W + col
            if (tt < tn || tt > tf || zb[o] <= tt) continue
            const c = b.top
            zb[o] = tt
            fb[o] = (255 << 24 | (clamp(c[2] * kk * lb, 0, 255) << 16) | (clamp(c[1] * kk * lg, 0, 255) << 8) | clamp(c[0] * kk * lr, 0, 255)) >>> 0
          }
        }
      }
    }
  }

  return { enter, step, render, me }
}
