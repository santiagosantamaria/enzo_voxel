// The close view of an artwork, for ArtworkView.jsx: the picture in a carved gilt frame, with a card under it
// giving its title (and after whom) in the pixel font. Everything is drawn in pixels at the picture's own
// resolution, to be shown scaled up by a whole number as the game is. Any picture will do:
// { w, h, px (packed 0xAABBGGRR, alpha 0 where it is clear), arch (its top a half circle as wide as it is) }.

import { drawText, measure } from './pixel-font.ts'

const FRAME = 9 // the moulding, from the picture out
const GAP = 7 // from the frame down to the card
const PAD = 6 // round it all, for the shadows
const SHADOW = [3, 4] // how far the shadows fall, right and down

// the moulding from the picture out, a colour a pixel: the sight edge, a bead, a hollow, a carved flat,
// a raised round and the outer edge in a deeper gold. 'carve' is the flat's leaf and tongue.
const GILT = [184, 144, 64]
const GILT_HI = [226, 190, 104]
const GILT_DK = [126, 90, 38]
const BANDS = [[70, 52, 28], GILT_HI, GILT, GILT_DK, 'carve', 'carve', GILT, GILT_HI, [150, 112, 48]]

const CARD = [232, 226, 210]
const CARD_EDGE = [196, 184, 156]
const INK = [46, 32, 24]
const INK_SOFT = [128, 104, 80]

const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`
const pack = (c, k = 1) => ((255 << 24) | (Math.min(255, c[2] * k) << 16) | (Math.min(255, c[1] * k) << 8) | Math.min(255, c[0] * k)) >>> 0

/** the screen for a picture and its title: a canvas, drawn once */
export function composeArtwork(pic, title, after = '') {
  const { w, h } = pic
  const fw = w + 2 * FRAME
  const fh = h + 2 * FRAME
  // the card: the title, and under it after whom in a lighter ink
  const tw = Math.max(measure(title), after ? measure(after) : 0)
  const cw = tw + 16
  const ch = 6 + 9 + (after ? 3 + 9 : 0) + 3
  const W = Math.max(fw, cw) + 2 * PAD
  const H = fh + GAP + ch + 2 * PAD
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  const img = ctx.createImageData(W, H)
  const out = new Uint32Array(img.data.buffer)

  const fx = Math.round((W - fw) / 2) // the frame's corner
  const fy = PAD
  const px0 = fx + FRAME // the picture's
  const py0 = fy + FRAME
  const cx0 = Math.round((W - cw) / 2) // the card's
  const cy0 = fy + fh + GAP
  const r = w / 2 // the arch: its middle, and its radius
  const ax = px0 + r
  const ay = py0 + r

  /**
   * how far (x, y) is out from the picture's edge (≤ 0 inside it), the way out from there (for the light),
   * and how far along the edge
   */
  const out3 = [0, 0, 0, 0]
  function from(x, y) {
    const u = x + 0.5
    const v = y + 0.5
    const dl = px0 - u
    const dr = u - (px0 + w)
    const dt = py0 - v
    const db = v - (py0 + h)
    let d = Math.max(dl, dr, dt, db)
    let nx = 0
    let ny = 0
    let along = 0
    if (pic.arch && v < ay) {
      const dist = Math.hypot(u - ax, v - ay)
      d = Math.max(dl, dr, dist - r)
      nx = (u - ax) / (dist || 1)
      ny = (v - ay) / (dist || 1)
      along = Math.atan2(v - ay, u - ax) * r
    } else if (d === dl || d === dr) {
      nx = d === dl ? -1 : 1
      along = v
    } else {
      ny = d === dt ? -1 : 1
      along = u
    }
    out3[0] = d
    out3[1] = nx
    out3[2] = ny
    out3[3] = along
    return out3
  }
  const inFrame = (x, y) => x >= fx - 1 && x <= fx + fw && y >= fy - 1 && y <= fy + fh && from(x, y)[0] <= FRAME
  const inCard = (x, y) => x >= cx0 && x < cx0 + cw && y >= cy0 && y < cy0 + ch

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = y * W + x
      if (inCard(x, y)) {
        const edge = x === cx0 || y === cy0 || x === cx0 + cw - 1 || y === cy0 + ch - 1
        out[o] = pack(edge ? CARD_EDGE : CARD)
        continue
      }
      const [d, nx, ny, along] = from(x, y)
      if (d <= 0 && x >= px0 && x < px0 + w && y >= py0 && y < py0 + h) {
        const p = pic.px[(y - py0) * w + (x - px0)]
        if (p >>> 24) { out[o] = p | 0xff000000; continue }
      }
      if (d > 0 && d <= FRAME && x >= fx && x < fx + fw && y >= fy && y < fy + fh) {
        const band = Math.min(FRAME - 1, Math.floor(d))
        let col = BANDS[band]
        if (col === 'carve') {
          // leaves and tongues along the flat, in turn
          const t = ((Math.floor(along) % 4) + 4) % 4
          col = t === 0 ? GILT_DK : t === 1 || (t === 2 && band === 4) ? GILT_HI : GILT
        }
        // lit from the upper left: the sides facing it bright, the others in shade
        const lit = 1 + 0.15 * (-nx - ny) * 0.7071
        out[o] = pack(col, lit)
        continue
      }
      // the shadows of the frame and of the card, on whatever is under them
      const sx = x - SHADOW[0]
      const sy = y - SHADOW[1]
      if (inFrame(sx, sy) || inCard(sx, sy)) out[o] = (0x61 << 24) >>> 0
    }
  }
  ctx.putImageData(img, 0, 0)

  // the words on the card
  const mid = cx0 + cw / 2
  ctx.fillStyle = rgb(INK)
  drawText(ctx, title, Math.round(mid - measure(title) / 2), cy0 + 6)
  if (after) {
    ctx.fillStyle = rgb(INK_SOFT)
    drawText(ctx, after, Math.round(mid - measure(after) / 2), cy0 + 6 + 9 + 3, { lean: true })
  }
  return c
}
