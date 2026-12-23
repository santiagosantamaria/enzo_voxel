// What the first-person rooms made of voxels share (the crypt, the villa's salon): blocks of voxels and a
// quick march of a ray through one, a table of smooth noise, and a few small sums.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
export const frac = (v) => v - Math.floor(v)
export const len = (a, b) => Math.sqrt(a * a + b * b)
export const smooth = (t) => t * t * (3 - 2 * t)
export function hash(x, y) {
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
export const noise = (x, y) => NOISE[((Math.floor(y * 16) & 255) << 8) | (Math.floor(x * 16) & 255)]

const FAR = 24 // cells: as far as the way to the nearest full cell is counted

export class Vox {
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

export let hitCell = 0 // the cell march() stopped at
/** along (ox, oy, oz) + t (dx, dy, dz) from t0 to t1, the t of the first cell of V that holds something, or -1 */
export function march(V, ox, oy, oz, dx, dy, dz, t0, t1) {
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
