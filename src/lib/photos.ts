import { clamp, hash, noise, smooth } from './voxels.ts'

// The photographs on the villa's side table: black and white prints of the 1910s and 1920s, drawn once in
// code. Each is a square of greys, 0 to 1, with smaller copies of itself for seeing it from far away.

export const PHOTO = 128 // a print is this many dots each way, whatever the shape of its frame

/** a print being made: shapes laid over each other, their edges soft. Across and down run 0 to 1. */
class Print {
  constructor(shape) {
    this.k = shape // how much wider than high the frame is, so that a circle stays round
    this.d = new Float32Array(PHOTO * PHOTO)
  }
  /** at(x, y, was) gives the grey, for the dots of a box; cover(x, y) how much of it is laid on */
  lay(x0, x1, y0, y1, cover, at) {
    const i0 = Math.max(0, Math.floor(x0 * PHOTO))
    const i1 = Math.min(PHOTO, Math.ceil(x1 * PHOTO))
    const j0 = Math.max(0, Math.floor(y0 * PHOTO))
    const j1 = Math.min(PHOTO, Math.ceil(y1 * PHOTO))
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const x = (i + 0.5) / PHOTO
        const y = (j + 0.5) / PHOTO
        const c = cover(x, y)
        if (c <= 0) continue
        const o = j * PHOTO + i
        this.d[o] += (at(x, y, this.d[o]) - this.d[o]) * Math.min(1, c)
      }
    }
  }
  fill(at) { this.lay(0, 1, 0, 1, () => 1, at) }
  /** an egg shape, rx by ry (both of the height): round to the light at the upper left, or flat (round = 0) */
  egg(cx, cy, rx, ry, tone, { round = 1, soft = 0.012, a = 1, tilt = 0 } = {}) {
    const k = this.k
    const c = Math.cos(tilt)
    const s = Math.sin(tilt)
    const R = Math.max(rx, ry) + soft
    let u = 0
    let v = 0
    this.lay(cx - R / k, cx + R / k, cy - R, cy + R, (x, y) => {
      const X = (x - cx) * k
      const Y = y - cy
      u = (X * c + Y * s) / rx
      v = (Y * c - X * s) / ry
      const r = Math.sqrt(u * u + v * v)
      return clamp((1 - r) * Math.min(rx, ry) / soft + 0.5, 0, 1) * a
    }, () => {
      if (!round) return tone
      const n = Math.sqrt(Math.max(0, 1 - u * u - v * v))
      return tone * (1 - round + round * (0.42 + 0.72 * Math.max(0, -u * 0.5 - v * 0.42 + n * 0.72)))
    })
  }
  /** a shape with straight sides, its corners [x, y] in order */
  poly(p, tone, { soft = 0.01, a = 1, at = null } = {}) {
    const k = this.k
    let x0 = 1
    let x1 = 0
    let y0 = 1
    let y1 = 0
    for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    this.lay(x0 - soft, x1 + soft, y0 - soft, y1 + soft, (x, y) => {
      let near = 9
      let inside = false
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const [ax, ay] = p[i]
        const [bx, by] = p[j]
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
        const ex = (bx - ax) * k
        const ey = by - ay
        const px = (x - ax) * k
        const py = y - ay
        const t = clamp((px * ex + py * ey) / (ex * ex + ey * ey || 1), 0, 1)
        near = Math.min(near, Math.hypot(px - ex * t, py - ey * t))
      }
      return clamp((inside ? near : -near) / soft + 0.5, 0, 1) * a
    }, at || (() => tone))
  }
  line(x0, y0, x1, y1, w, tone, a = 1) {
    const k = this.k
    const ex = (x1 - x0) * k
    const ey = y1 - y0
    const m = w + 0.01
    this.lay(Math.min(x0, x1) - m / k, Math.max(x0, x1) + m / k, Math.min(y0, y1) - m, Math.max(y0, y1) + m, (x, y) => {
      const px = (x - x0) * k
      const py = y - y0
      const t = clamp((px * ex + py * ey) / (ex * ex + ey * ey || 1), 0, 1)
      return clamp((w / 2 - Math.hypot(px - ex * t, py - ey * t)) / 0.008 + 0.5, 0, 1) * a
    }, () => tone)
  }
}

/** the painted cloth behind a sitter: lighter round the head */
const cloth = (p, cx, cy, light, dark) => p.fill((x, y) => {
  const r = Math.hypot((x - cx) * p.k, (y - cy) * 0.8)
  return dark + (light - dark) * smooth(clamp(1.1 - r * 1.5, 0, 1)) + (noise(x * 3 + 2, y * 3) - 0.5) * 0.09
})

/** a face, h from its middle to its chin, turned a little to one side (turn, −1 to 1) */
function face(p, cx, cy, h, { turn = 0.3, skin = 0.82, brow = 0.2, lash = 0, lips = 0.42, child = 0 } = {}) {
  const k = p.k
  const w = h * (child ? 0.86 : 0.74)
  const at = (u, v) => [cx + (u * w) / k, cy + v * h]
  const dot = (u, v, rx, ry, tone, o) => { const [x, y] = at(u, v); p.egg(x, y, rx * w, ry * h, tone, o) }
  // the neck in the shadow of the chin, and the ear
  p.poly([at(-0.5, 0.5), at(0.5, 0.5), at(0.56, 1.5), at(-0.56, 1.5)], skin * 0.62, { soft: 0.02 })
  dot(turn > 0 ? -0.98 : 0.98, 0.1, 0.13, 0.2, skin * 0.8)
  dot(0, -0.12, 1, 0.92, skin)
  dot(0, 0.28, 0.8, 0.74, skin, { soft: 0.03 })
  const m = turn * 0.24 // the middle of the face
  // the far cheek falls into shade
  dot(0.86, 0.2, 0.42, 0.8, skin * 0.55, { round: 0, soft: 0.05, a: 0.5 })
  dot(-0.42 + m, 0.3, 0.26, 0.16, Math.min(1, skin * 1.16), { round: 0, soft: 0.05, a: 0.5 })
  for (const s of [-1, 1]) {
    const e = m + s * 0.4
    dot(e, -0.03, 0.27, 0.14, skin * 0.5, { round: 0, soft: 0.03, a: 0.6 }) // the socket
    dot(e, 0.02, 0.19, child ? 0.1 : 0.075, 0.93, { round: 0 })
    dot(e + turn * 0.03, 0.015, child ? 0.1 : 0.085, 0.085, 0.07, { round: 0, soft: 0.008 })
    const [a, b] = [at(e - 0.21, -0.02), at(e + 0.21, -0.02)]
    p.line(a[0], a[1], b[0], b[1], 0.007 + lash * 0.007, 0.1, 0.8)
    const [c, d] = [at(e - 0.25, -0.2 - (s > 0 ? 0.04 : 0)), at(e + 0.25, -0.2 - (s < 0 ? 0.04 : 0))]
    p.line(c[0], c[1], d[0], d[1], child || lash ? 0.008 : 0.016, brow, child ? 0.5 : 0.85)
  }
  // the nose: a light ridge, and shade under it and down its far side
  const [n0, n1] = [at(m + turn * 0.06, -0.1), at(m + turn * 0.2, 0.3)]
  p.line(n0[0] + (0.1 * w) / k, n0[1], n1[0] + (0.12 * w) / k, n1[1], 0.022, skin * 0.6, 0.5)
  p.line(n0[0], n0[1], n1[0], n1[1], 0.016, Math.min(1, skin * 1.15), 0.7)
  dot(m + turn * 0.2, 0.36, 0.17, 0.045, skin * 0.42, { round: 0, soft: 0.02, a: 0.8 })
  // the mouth, and the shade under the lower lip
  dot(m + turn * 0.08, 0.61, child ? 0.2 : 0.25, 0.06, lips, { round: 0, soft: 0.014 })
  dot(m + turn * 0.08, 0.75, 0.2, 0.04, skin * 0.6, { round: 0, soft: 0.03, a: 0.6 })
  return at
}

function* gentleman(p) {
  cloth(p, 0.45, 0.35, 0.66, 0.26)
  // the coat, its lapels, the shirt front and the stiff collar
  p.poly([[0.02, 1.02], [0.08, 0.84], [0.3, 0.73], [0.7, 0.73], [0.93, 0.84], [0.99, 1.02]], 0.12, { soft: 0.02, at: (x, y) => 0.1 + 0.1 * clamp(0.6 - x, 0, 1) + noise(x * 9, y * 9) * 0.04 })
  p.poly([[0.38, 0.7], [0.62, 0.7], [0.53, 1.02], [0.47, 1.02]], 0.9)
  yield
  face(p, 0.5, 0.42, 0.235, { turn: 0.35 })
  yield
  p.poly([[0.355, 0.66], [0.5, 0.72], [0.645, 0.66], [0.65, 0.745], [0.5, 0.79], [0.35, 0.745]], 0.95)
  p.poly([[0.5, 0.775], [0.39, 0.735], [0.39, 0.83]], 0.07)
  p.poly([[0.5, 0.775], [0.61, 0.735], [0.61, 0.83]], 0.05)
  p.egg(0.5, 0.782, 0.02, 0.022, 0.2)
  p.line(0.36, 0.745, 0.46, 1.0, 0.012, 0.32)
  p.line(0.64, 0.745, 0.54, 1.0, 0.012, 0.24)
  p.poly([[0.68, 0.9], [0.8, 0.885], [0.79, 0.93], [0.69, 0.935]], 0.86) // the handkerchief
  // hair parted at the side and oiled, and a waxed moustache
  p.egg(0.49, 0.235, 0.18, 0.085, 0.1, { round: 0.5 })
  p.egg(0.315, 0.325, 0.032, 0.1, 0.13, { round: 0 })
  p.egg(0.69, 0.325, 0.03, 0.095, 0.08, { round: 0 })
  p.line(0.36, 0.215, 0.5, 0.18, 0.018, 0.42, 0.6)
  p.egg(0.475, 0.532, 0.062, 0.021, 0.1, { round: 0.2, tilt: -0.2 })
  p.egg(0.585, 0.532, 0.06, 0.021, 0.08, { round: 0.2, tilt: 0.2 })
  p.line(0.4, 0.535, 0.375, 0.508, 0.01, 0.1)
  p.line(0.66, 0.535, 0.685, 0.508, 0.01, 0.1)
}

function* lady(p) {
  cloth(p, 0.5, 0.4, 0.8, 0.42)
  p.poly([[0.08, 1.02], [0.16, 0.86], [0.36, 0.77], [0.64, 0.77], [0.85, 0.86], [0.94, 1.02]], 0.6, { soft: 0.03, at: (x, y) => 0.68 - x * 0.3 + noise(x * 12, y * 5) * 0.12 })
  p.egg(0.5, 0.8, 0.13, 0.11, 0.8, { round: 0.4, soft: 0.02 }) // the open neck of the dress
  face(p, 0.5, 0.47, 0.22, { turn: -0.35, skin: 0.9, brow: 0.22, lash: 1, lips: 0.14 })
  yield
  // short waved hair on her cheeks, and the cloche pulled down to her brows
  p.egg(0.325, 0.49, 0.045, 0.12, 0.12, { round: 0.3, tilt: -0.15 })
  p.egg(0.68, 0.49, 0.045, 0.12, 0.08, { round: 0.3, tilt: 0.15 })
  p.egg(0.5, 0.285, 0.215, 0.165, 0.36)
  p.poly([[0.225, 0.345], [0.5, 0.31], [0.775, 0.345], [0.8, 0.42], [0.64, 0.37], [0.5, 0.36], [0.36, 0.37], [0.2, 0.42]], 0.3, { at: (x) => 0.4 - x * 0.24 })
  p.poly([[0.25, 0.28], [0.5, 0.242], [0.75, 0.28], [0.765, 0.335], [0.5, 0.3], [0.235, 0.335]], 0.08) // its ribbon …
  p.egg(0.71, 0.29, 0.05, 0.055, 0.85, { round: 0.8 }) // … and a silk flower
  p.egg(0.71, 0.29, 0.018, 0.02, 0.3)
  for (let i = -7; i <= 7; i++) p.egg(0.5 + i * 0.024, 0.885 - 0.0021 * i * i, 0.0135, 0.0135, 1) // pearls
}

function* child(p) {
  cloth(p, 0.5, 0.45, 0.86, 0.5)
  p.poly([[0.1, 1.02], [0.18, 0.84], [0.38, 0.75], [0.62, 0.75], [0.83, 0.84], [0.92, 1.02]], 0.88, { soft: 0.02, at: (x, y) => 0.95 - x * 0.22 - noise(x * 8, y * 6) * 0.06 })
  face(p, 0.5, 0.45, 0.235, { turn: 0.2, skin: 0.9, child: 1, brow: 0.45, lips: 0.4 })
  yield
  // a sailor's collar with its white lines, and the knot
  p.poly([[0.22, 0.79], [0.38, 0.72], [0.5, 0.9], [0.62, 0.72], [0.78, 0.79], [0.55, 0.99], [0.45, 0.99]], 0.2)
  p.line(0.27, 0.8, 0.47, 0.965, 0.009, 0.92)
  p.line(0.73, 0.8, 0.53, 0.965, 0.009, 0.92)
  p.egg(0.5, 0.955, 0.034, 0.04, 0.1)
  // fair hair cut in a fringe
  p.egg(0.5, 0.29, 0.196, 0.115, 0.62)
  p.egg(0.296, 0.38, 0.03, 0.115, 0.56, { round: 0.3 })
  p.egg(0.704, 0.38, 0.03, 0.115, 0.42, { round: 0.3 })
  for (let i = 0; i < 11; i++) p.line(0.32 + i * 0.036, 0.27, 0.315 + i * 0.037, 0.355 + 0.01 * (i % 2), 0.024, 0.54 + 0.1 * hash(i, 4), 0.7)
}

function* wedding(p) {
  // the church door behind them
  p.fill((x, y) => (y > 0.84 ? 0.56 + noise(x * 12, y * 20) * 0.12 : 0.52 + (noise(Math.floor(x * 7 + (Math.floor(y * 14) % 2) * 0.5) * 1.7, Math.floor(y * 14) * 1.3) - 0.5) * 0.14))
  p.egg(0.5, 0.36, 0.3, 0.3, 0.17, { round: 0 })
  p.poly([[0.5 - 0.3 / p.k, 0.36], [0.5 + 0.3 / p.k, 0.36], [0.5 + 0.3 / p.k, 0.85], [0.5 - 0.3 / p.k, 0.85]], 0.17)
  // him: a dark suit, a white shirt, his hat in his hand
  p.poly([[0.55, 0.38], [0.79, 0.38], [0.84, 0.66], [0.78, 0.68], [0.78, 0.95], [0.58, 0.95]], 0.06, { at: (x, y) => 0.07 + 0.07 * clamp((0.62 - x) * 12, 0, 1) + (Math.abs(x - 0.68) < 0.008 && y > 0.68 ? -0.05 : 0) })
  p.line(0.545, 0.4, 0.545, 0.94, 0.012, 0.34, 0.6)
  p.line(0.8, 0.41, 0.845, 0.67, 0.012, 0.32, 0.8)
  p.poly([[0.63, 0.37], [0.71, 0.37], [0.67, 0.53]], 0.94)
  p.poly([[0.655, 0.385], [0.685, 0.385], [0.67, 0.5]], 0.1)
  p.egg(0.67, 0.27, 0.066, 0.085, 0.84)
  p.egg(0.672, 0.203, 0.068, 0.04, 0.08, { round: 0.3 })
  p.egg(0.655, 0.3, 0.026, 0.009, 0.12, { round: 0 })
  for (const x of [0.638, 0.683]) p.egg(x, 0.262, 0.01, 0.009, 0.12, { round: 0 })
  p.egg(0.84, 0.7, 0.07, 0.022, 0.3)
  p.egg(0.62, 0.955, 0.045, 0.018, 0.04)
  p.egg(0.74, 0.955, 0.045, 0.018, 0.04)
  yield
  // her: a long veil, the dress to the ground, and flowers
  p.poly([[0.28, 0.24], [0.42, 0.22], [0.56, 0.6], [0.56, 0.96], [0.1, 0.97], [0.17, 0.6]], 0.8, { soft: 0.03, a: 0.85, at: (x, y) => 0.7 + noise(x * 16, y * 2) * 0.24 })
  p.poly([[0.28, 0.4], [0.43, 0.4], [0.44, 0.58], [0.53, 0.95], [0.18, 0.95], [0.27, 0.58]], 0.96, { at: (x, y) => 0.99 - clamp((x - 0.36) * 1.6, 0, 0.3) - (y > 0.58 ? noise(x * 22, y * 1.5) * 0.16 : 0) })
  p.egg(0.355, 0.3, 0.056, 0.074, 0.88)
  p.egg(0.355, 0.245, 0.066, 0.036, 0.2, { round: 0.2 })
  p.line(0.29, 0.243, 0.42, 0.243, 0.022, 0.96)
  for (const x of [0.336, 0.378]) p.egg(x, 0.298, 0.009, 0.008, 0.12, { round: 0 })
  p.egg(0.36, 0.336, 0.014, 0.007, 0.25, { round: 0 })
  for (let i = 0; i < 16; i++) p.egg(0.4 + (hash(i, 1) - 0.5) * 0.14, 0.585 + (hash(i, 2) - 0.5) * 0.11 + (i > 11 ? 0.07 : 0), 0.02, 0.02, i % 3 ? 0.95 : 0.4)
}

function* biplane(p) {
  p.fill((x, y) => (y > 0.7
    ? 0.4 + noise(x * 26, y * 40) * 0.16 - (y - 0.7) * 0.3
    : 0.9 - y * 0.12 - smooth(clamp(noise(x * 3 + 4, y * 5) * 1.6 - 0.75, 0, 1)) * 0.16))
  p.lay(0, 1, 0.58, 0.72, (x, y) => clamp((y - 0.665 + noise(x * 5, 3) * 0.06) * 60, 0, 1), () => 0.5) // trees far off
  p.egg(0.5, 0.83, 0.6, 0.032, 0.17, { round: 0, soft: 0.03 }) // its shadow
  // seen from the side, its nose to the left: tail, body, engine
  p.poly([[0.2, 0.48], [0.5, 0.45], [0.92, 0.545], [0.93, 0.585], [0.52, 0.645], [0.22, 0.635]], 0.4, { at: (x, y) => 0.66 - clamp((y - 0.46) * 2.6, 0, 0.42) })
  p.poly([[0.85, 0.555], [0.9, 0.385], [0.955, 0.4], [0.965, 0.58]], 0.72)
  p.line(0.915, 0.395, 0.925, 0.57, 0.01, 0.3)
  p.poly([[0.8, 0.55], [0.97, 0.555], [0.97, 0.575], [0.8, 0.572]], 0.24)
  p.egg(0.205, 0.558, 0.075, 0.084, 0.5)
  for (let i = 0; i < 7; i++) p.line(0.205, 0.558, 0.205 + Math.cos(i * 0.9) * 0.05, 0.558 + Math.sin(i * 0.9) * 0.07, 0.012, 0.14)
  yield
  // the wings, one over the other, their struts and wires
  p.poly([[0.2, 0.315], [0.56, 0.3], [0.575, 0.33], [0.2, 0.352]], 0.8)
  p.line(0.2, 0.353, 0.575, 0.332, 0.013, 0.2)
  p.poly([[0.24, 0.625], [0.58, 0.61], [0.59, 0.636], [0.24, 0.66]], 0.7)
  p.line(0.24, 0.662, 0.59, 0.638, 0.013, 0.14)
  for (const x of [0.27, 0.51]) p.line(x, 0.34, x + 0.02, 0.63, 0.014, 0.15)
  for (const x of [0.35, 0.44]) p.line(x, 0.34, x, 0.47, 0.01, 0.2)
  p.line(0.27, 0.345, 0.53, 0.625, 0.005, 0.25, 0.8)
  p.line(0.51, 0.345, 0.29, 0.635, 0.005, 0.25, 0.8)
  // the wheels, the skid and the propeller
  p.line(0.31, 0.65, 0.28, 0.76, 0.014, 0.14)
  p.line(0.4, 0.65, 0.3, 0.76, 0.014, 0.14)
  p.egg(0.29, 0.765, 0.062, 0.062, 0.08, { round: 0 })
  p.egg(0.29, 0.765, 0.04, 0.04, 0.6)
  p.line(0.89, 0.585, 0.91, 0.66, 0.012, 0.15)
  p.line(0.145, 0.39, 0.15, 0.73, 0.022, 0.16)
  p.egg(0.148, 0.558, 0.02, 0.024, 0.8)
  // the pilot by the wing, in a leather coat and a cap with goggles, a scarf at his neck
  p.poly([[0.635, 0.55], [0.735, 0.55], [0.755, 0.77], [0.62, 0.77]], 0.14, { at: (x) => 0.3 - clamp((x - 0.64) * 2, 0, 0.2) })
  p.line(0.655, 0.76, 0.65, 0.88, 0.036, 0.12)
  p.line(0.715, 0.76, 0.722, 0.88, 0.036, 0.09)
  p.line(0.64, 0.57, 0.615, 0.7, 0.03, 0.28)
  p.line(0.732, 0.57, 0.757, 0.7, 0.03, 0.12)
  p.egg(0.685, 0.475, 0.046, 0.056, 0.86)
  p.egg(0.685, 0.44, 0.052, 0.04, 0.12, { round: 0.4 })
  p.line(0.66, 0.448, 0.712, 0.448, 0.02, 0.75)
  p.line(0.655, 0.54, 0.717, 0.54, 0.028, 0.97)
  p.line(0.712, 0.545, 0.735, 0.62, 0.02, 0.92)
}

function* lake(p) {
  p.fill((x, y) => 0.92 - y * 0.2 - smooth(clamp(noise(x * 2.4 + 9, y * 7) * 1.7 - 0.8, 0, 1)) * 0.14)
  const hill = (y0, hgt, f, seed, tone) => p.lay(0, 1, 0, 0.62, (x, y) => clamp((y - (y0 - hgt * noise(x * f + seed, seed) - hgt * 0.25 * noise(x * f * 4, seed + 3))) * 90, 0, 1), (x, y) => tone + (noise(x * 14, y * 14) - 0.5) * 0.12)
  hill(0.56, 0.42, 1.7, 3.3, 0.66)
  hill(0.6, 0.3, 2.6, 7.6, 0.45)
  p.lay(0, 1, 0.58, 1, (x, y) => clamp((y - 0.6) * 90, 0, 1), (x, y) => 0.6 + (y - 0.6) * 0.2 + (noise(x * 5, y * 44) - 0.5) * 0.34)
  yield
  // a town on the far shore, with its bell tower
  for (let i = 0; i < 9; i++) p.poly([[0.5 + i * 0.05, 0.605], [0.5 + i * 0.05, 0.565 - hash(i, 8) * 0.03], [0.54 + i * 0.05, 0.565 - hash(i, 8) * 0.03], [0.54 + i * 0.05, 0.605]], 0.72 + hash(i, 3) * 0.24)
  p.poly([[0.69, 0.6], [0.69, 0.44], [0.705, 0.405], [0.72, 0.44], [0.72, 0.6]], 0.9)
  // a boat under sail
  p.egg(0.3, 0.87, 0.13, 0.018, 0.3, { round: 0, soft: 0.02, a: 0.7 })
  p.poly([[0.3, 0.8], [0.3, 0.42], [0.42, 0.77]], 0.97, { at: (x) => 1 - (x - 0.3) * 1.4 })
  p.poly([[0.285, 0.8], [0.285, 0.47], [0.2, 0.785]], 0.86)
  p.line(0.293, 0.4, 0.293, 0.83, 0.01, 0.12)
  p.poly([[0.19, 0.815], [0.44, 0.805], [0.4, 0.862], [0.225, 0.862]], 0.12)
  // a cypress and a wall, close by
  p.egg(0.93, 0.62, 0.07, 0.42, 0.1, { round: 0.3, soft: 0.02 })
  p.poly([[0.7, 1.01], [0.7, 0.93], [1.01, 0.9], [1.01, 1.01]], 0.3)
}

const DRAW = { gentleman, lady, child, wedding, biplane, lake }

/** the print of that name for a frame so much wider than high: its greys, then half as large, and so on down.
 *  Made in a few steps, so that the game does not stop for it. */
export function* photograph(name, shape) {
  const p = new Print(shape)
  yield* DRAW[name](p)
  yield
  const base = p.d
  for (let j = 0; j < PHOTO; j++) {
    for (let i = 0; i < PHOTO; i++) {
      const o = j * PHOTO + i
      const x = (i + 0.5) / PHOTO - 0.5
      const y = (j + 0.5) / PHOTO - 0.5
      // darker to its edges, the blacks a little faded, and grain
      const b = clamp(base[o], 0, 1)
      const v = (b * 0.35 + smooth(b) * 0.65) * (1.06 - 1.1 * (x * x + y * y) ** 1.4)
      base[o] = clamp(0.055 + 0.9 * v + (hash(o, 6) - 0.5) * 0.035, 0, 1)
    }
  }
  const sizes = [base]
  for (let n = PHOTO / 2; n >= 16; n /= 2) {
    const from = sizes[sizes.length - 1]
    const to = new Float32Array(n * n)
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const o = j * 4 * n + i * 2
        to[j * n + i] = (from[o] + from[o + 1] + from[o + 2 * n] + from[o + 2 * n + 1]) / 4
      }
    }
    sizes.push(to)
  }
  return sizes
}
