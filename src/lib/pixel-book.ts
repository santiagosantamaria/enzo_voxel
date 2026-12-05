// The book on the library's stand, drawn in pixels for FaustBook.jsx: a leather binding tooled in gilt with
// a rosette in a lozenge, an engraving on the left page and the verses on the right. The cover swings open on its
// spine one column of pixels at a time, the free edge growing taller as it lifts towards the eye.
//
// Everything is drawn at the book's own resolution (BOOK_W × BOOK_H) and shown scaled up by a whole number,
// as the game is.

import { drawText, measure, wrap, LINE } from './pixel-font.ts'
import plateUrl from '../assets/spirit-plate.png'

const PW = 144 // a page: wide enough that each line of verse turns over at most once
const PH = 184
const RIM = 5 // the boards stand out this far round the pages
const CW = PW + RIM // half the book, board and all
const CH = PH + 2 * RIM
const TOP = 10 // room over the book for the cover's lifted edge
const P = 0.1 // how much taller the cover's free edge looks, upright
export const BOOK_W = 2 * CW + 12
export const BOOK_H = CH + 2 * TOP + 4

const LEATHER = [104, 36, 26]
const LEATHER_DK = [70, 22, 16]
const LEATHER_HI = [130, 50, 34]
const GILT = [216, 174, 90]
const GILT_HI = [246, 214, 142]
const GILT_DK = [150, 110, 50]
const PAPER = [238, 226, 192]
const PAPER_DK = [222, 206, 166]
const EDGE = [204, 186, 146]
const EDGE_DK = [168, 148, 108]
const INK = [46, 32, 24]
const INK_SOFT = [128, 104, 80]
const RED = [146, 40, 26]

const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`
function hash(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}
function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
/** fill a w × h image pixel by pixel: fn(x, y) gives a colour, or null to leave it clear */
function paint(ctx, x0, y0, w, h, fn) {
  const img = ctx.getImageData(x0, y0, w, h)
  const d = img.data
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = fn(x, y)
      if (!c) continue
      const o = (y * w + x) * 4
      d[o] = c[0]
      d[o + 1] = c[1]
      d[o + 2] = c[2]
      d[o + 3] = 255
    }
  }
  ctx.putImageData(img, x0, y0)
}
/** leather with a grain to it; dark at its very edge */
function leather(x, y, w, h) {
  if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return LEATHER_DK
  const v = hash(x * 3 + 1, y * 5 + 2)
  return v < 0.1 ? LEATHER_DK : v > 0.92 ? LEATHER_HI : LEATHER
}
/** a page: paper with a little tooth to it, shading into the gutter in steps. g counts in from the spine */
function paper(x, y, g) {
  const v = hash(x + 7, y * 3 + 11)
  if (g < 2) return EDGE_DK
  if (g < 5) return EDGE
  if (g < 9) return (x + y) & 1 ? PAPER_DK : EDGE
  if (g < 13) return (x + y) & 1 && v > 0.3 ? PAPER : PAPER_DK
  return v < 0.06 ? PAPER_DK : PAPER
}

function line(ctx, x0, y0, x1, y1) {
  // Bresenham
  x0 = Math.round(x0)
  y0 = Math.round(y0)
  x1 = Math.round(x1)
  y1 = Math.round(y1)
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    ctx.fillRect(x0, y0, 1, 1)
    if (x0 === x1 && y0 === y1) break
    const e2 = 2 * err
    if (e2 >= dy) { err += dy; x0 += sx }
    if (e2 <= dx) { err += dx; y0 += sy }
  }
}
function ring(ctx, cx, cy, r) {
  for (let a = 0; a < 360; a += 1) {
    const t = (a * Math.PI) / 180
    ctx.fillRect(Math.round(cx + Math.cos(t) * r), Math.round(cy + Math.sin(t) * r), 1, 1)
  }
}
/** the tooling on the front board, drawn twice: once in shadow a pixel down and right, then in gilt */
function tooling(ctx, colour, ox, oy) {
  ctx.fillStyle = rgb(colour)
  const L = 9 + ox
  const T = 8 + oy
  const R = CW - 8 + ox
  const B = CH - 9 + oy
  for (const i of [0, 3]) {
    ctx.fillRect(L + i, T + i, R - L - 2 * i, 1)
    ctx.fillRect(L + i, B - i, R - L - 2 * i + 1, 1)
    ctx.fillRect(L + i, T + i, 1, B - T - 2 * i)
    ctx.fillRect(R - i, T + i, 1, B - T - 2 * i + 1)
  }
  // a little diamond in each corner, inside the rules
  for (const [x, y] of [[L + 8, T + 8], [R - 8, T + 8], [L + 8, B - 8], [R - 8, B - 8]]) {
    ctx.fillRect(x, y - 2, 1, 5)
    ctx.fillRect(x - 2, y, 5, 1)
    ctx.fillRect(x - 1, y - 1, 3, 3)
  }
  // the centrepiece: a double lozenge, a rosette of eight petals in it, and a leaf at each point
  const cx = Math.round((L + R) / 2)
  const cy = Math.round((T + B) / 2)
  for (const [rx, ry] of [[22, 30], [18, 25]]) {
    line(ctx, cx, cy - ry, cx + rx, cy)
    line(ctx, cx + rx, cy, cx, cy + ry)
    line(ctx, cx, cy + ry, cx - rx, cy)
    line(ctx, cx - rx, cy, cx, cy - ry)
  }
  ring(ctx, cx, cy, 2)
  ctx.fillRect(cx, cy, 1, 1)
  for (let i = 0; i < 8; i++) {
    const t = (i * Math.PI) / 4
    ring(ctx, cx + Math.cos(t) * 7, cy + Math.sin(t) * 7, 2.6)
  }
  ring(ctx, cx, cy, 11)
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    // a small leaf beyond each point of the lozenge
    const px = cx + dx * (dx ? 26 : 0)
    const py = cy + dy * (dy ? 34 : 0)
    ctx.fillRect(px - (dy ? 1 : 0), py - (dx ? 1 : 0), dy ? 3 : 1, dx ? 3 : 1)
    ctx.fillRect(px + dx * 2, py + dy * 2, 1, 1)
  }
}

function frontBoard() {
  const c = canvas(CW, CH)
  const ctx = c.getContext('2d')
  paint(ctx, 0, 0, CW, CH, (x, y) => {
    // the hinge: a groove down the board by the spine
    if (x === 3) return LEATHER_DK
    if (x < 3) return x === 0 ? LEATHER_DK : LEATHER_HI
    return leather(x, y, CW, CH)
  })
  tooling(ctx, LEATHER_DK, 1, 1)
  tooling(ctx, GILT, 0, 0)
  // a glint on the gilt
  ctx.fillStyle = rgb(GILT_HI)
  for (let i = 0; i < 40; i++) {
    const x = (hash(i, 3) * CW) | 0
    const y = (hash(i, 9) * CH) | 0
    const p = ctx.getImageData(x, y, 1, 1).data
    if (p[0] === GILT[0] && p[1] === GILT[1]) ctx.fillRect(x, y, 1, 1)
  }
  return c
}

/** the inside of the front board: the left page, with the engraving. x 0 is the outer edge, CW − 1 the spine */
function leftPage(plate) {
  const c = canvas(CW, CH)
  const ctx = c.getContext('2d')
  paint(ctx, 0, 0, CW, CH, (x, y) => {
    const inPage = x >= RIM && y >= RIM && y < RIM + PH
    if (!inPage) {
      // the edges of the pages under it, then the board
      if (x >= RIM - 2 && y >= RIM - 1 && y <= RIM + PH) return x === RIM - 1 ? EDGE : EDGE_DK
      if (y >= RIM + PH && y <= RIM + PH + 1 && x >= RIM - 2) return y === RIM + PH ? EDGE : EDGE_DK
      return leather(x, y, CW, CH)
    }
    return paper(x, y, CW - 1 - x)
  })
  const IW = 104
  const IH = 139
  const ix = RIM + 18
  const iy = RIM + 20
  if (plate) ctx.drawImage(plate, ix, iy)
  else {
    ctx.fillStyle = rgb(INK_SOFT)
    ctx.fillRect(ix, iy, IW, IH)
  }
  // a plate mark round it: a ruled line a few pixels out
  ctx.fillStyle = rgb(INK_SOFT)
  ctx.fillRect(ix - 3, iy - 3, IW + 6, 1)
  ctx.fillRect(ix - 3, iy + IH + 2, IW + 6, 1)
  ctx.fillRect(ix - 3, iy - 3, 1, IH + 6)
  ctx.fillRect(ix + IW + 2, iy - 3, 1, IH + 6)
  return c
}

/** the back board and the right page under the cover. x 0 is the spine */
function rightPage() {
  const c = canvas(CW, CH)
  const ctx = c.getContext('2d')
  paint(ctx, 0, 0, CW, CH, (x, y) => {
    const inPage = x < PW && y >= RIM && y < RIM + PH
    if (!inPage) {
      if (x <= PW + 1 && y >= RIM - 1 && y <= RIM + PH) return x === PW ? EDGE : EDGE_DK
      if (y >= RIM + PH && y <= RIM + PH + 1 && x <= PW + 1) return y === RIM + PH ? EDGE : EDGE_DK
      return leather(x, y, CW, CH)
    }
    return paper(x, y, x)
  })
  return c
}

const VERSES = [
  { who: 'FAUST', lines: ['Thou, who around the wide world wendest,', 'Thou busy Spirit, how near I feel to thee!'] },
  { who: 'SPIRIT', lines: ['Thou’rt like the Spirit which thou comprehendest,', 'Not me!'], stage: '(Disappears.)' },
]
/** the words on the right page, on their own layer so they can come up after the page is open */
function rightText() {
  const c = canvas(CW, CH)
  const ctx = c.getContext('2d')
  const X0 = 11 // from the gutter
  const TW = PW - X0 - 9
  const IND = 8
  const mid = X0 + TW / 2
  // the running head and a rule under it
  ctx.fillStyle = rgb(INK_SOFT)
  drawText(ctx, 'NIGHT', Math.round(mid - measure('NIGHT', 1) / 2), RIM + 10, { spread: 1 })
  ctx.fillRect(X0 + 6, RIM + 21, TW - 12, 1)
  // set the verses, then centre the block in the room under the rule
  const rows = []
  for (const v of VERSES) {
    rows.push({ who: v.who, gap: rows.length ? 8 : 0 })
    v.lines.forEach((ln, i) => {
      const last = i === v.lines.length - 1
      const parts = wrap(ln + (last && v.stage ? ' ' + v.stage : ''), TW, IND)
      parts.forEach((p, j) => rows.push({ text: p, indent: j > 0, first: rows.length === 1 && j === 0, stage: last && v.stage }))
    })
  }
  const height = rows.reduce((h, r) => h + (r.who ? LINE + 4 + r.gap : LINE), 0)
  let y = Math.round(RIM + 24 + (PH - 24 - 12 - height) / 2)
  for (const r of rows) {
    if (r.who) {
      y += r.gap
      ctx.fillStyle = rgb(RED)
      drawText(ctx, r.who, Math.round(mid - measure(r.who, 1) / 2), y, { spread: 1 })
      y += LINE + 4
      continue
    }
    let x = X0 + (r.indent ? IND : 0)
    let text = r.text
    if (r.first) {
      // a red initial
      ctx.fillStyle = rgb(RED)
      x += drawText(ctx, text[0], x, y) + 1
      text = text.slice(1)
    }
    const cut = r.stage ? text.indexOf(r.stage) : -1
    ctx.fillStyle = rgb(INK)
    if (cut < 0) drawText(ctx, text, x, y)
    else {
      x += drawText(ctx, text.slice(0, cut), x, y) + 1
      ctx.fillStyle = rgb(INK_SOFT)
      drawText(ctx, r.stage, x, y, { lean: true })
    }
    y += LINE
  }
  return c
}

export function createPixelBook() {
  const plate = new Image()
  let ready = false
  let tex = null
  let version = 0 // goes up when the engraving arrives, so the book is drawn again
  const build = () => {
    tex = { front: frontBoard(), left: leftPage(ready ? plate : null), right: rightPage(), text: rightText() }
  }
  plate.onload = () => {
    ready = true
    if (tex) tex.left = leftPage(plate)
    version++
  }
  plate.src = plateUrl

  /** the book open by k (0 shut, 1 open), the words showing by a (0 to 1) */
  function draw(ctx, k, a) {
    if (!tex) build()
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, BOOK_W, BOOK_H)
    // the spine: the shut book stands in the middle, the open one opens about it
    const sx = Math.round(BOOK_W / 2 - ((1 - k) * CW) / 2)
    const y0 = TOP
    const th = k * Math.PI
    const cs = Math.cos(th)
    const sn = Math.sin(th)
    const span = Math.round(Math.abs(cs) * CW)
    // shadows on whatever is under the book
    ctx.fillStyle = 'rgba(0,0,0,0.38)'
    ctx.fillRect(sx + 3, y0 + 4, CW, CH)
    if (cs < 0) ctx.fillRect(sx - span + 3, y0 + 4, span, CH)
    // the thickness of the pages and the back board along the foot of the book
    const thick = k < 0.5 ? 3 : 2
    for (let i = 0; i < thick; i++) {
      ctx.fillStyle = rgb(i === thick - 1 ? LEATHER_DK : i & 1 ? EDGE_DK : EDGE)
      ctx.fillRect(sx, y0 + CH + i, CW, 1)
      if (k > 0.995) ctx.fillRect(sx - CW, y0 + CH + i, CW, 1)
    }
    ctx.drawImage(tex.right, sx, y0)
    if (a > 0) {
      ctx.globalAlpha = Math.round(a * 3) / 3
      ctx.drawImage(tex.text, sx, y0)
      ctx.globalAlpha = 1
    }
    // the cover, column by column, from the spine out
    const front = cs >= 0
    const face = front ? tex.front : tex.left
    const n = Math.max(1, span)
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n
      const u = front ? f : 1 - f
      const tx = Math.min(CW - 1, (u * CW) | 0)
      const h = Math.round(CH * (1 + P * sn * f))
      const top = y0 + Math.round((CH - h) / 2)
      const x = front ? sx + i : sx - 1 - i
      ctx.drawImage(face, tx, 0, 1, CH, x, top, 1, h)
      // turned away from the light as it rises
      if (sn > 0.05) {
        ctx.fillStyle = `rgba(20,8,4,${(sn * (front ? 0.32 : 0.18)).toFixed(3)})`
        ctx.fillRect(x, top, 1, h)
      }
    }
    if (span < 2) {
      // edge on: just the board's thickness
      ctx.fillStyle = rgb(LEATHER_DK)
      const h = Math.round(CH * (1 + P))
      ctx.fillRect(sx - 1, y0 + Math.round((CH - h) / 2), 2, h)
    }
  }

  return {
    draw,
    get version() { return version },
  }
}
