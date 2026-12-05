import { useEffect, useRef, useState } from 'react'
import { BOOK_W, BOOK_H, createPixelBook } from './lib/pixel-book.ts'

// The book on the library's stand, laid over the view while Enzo stands at it, drawn in pixels
// (lib/pixel-book.ts) and scaled up by a whole number as the game is. Walking up, the book rises in shut,
// slides to the middle and its cover swings open, then the words come up; walking away, the cover swings
// shut and the book sinks away.
const RISE = 450 // ms to rise in or sink away
const SWING = 1.15 // seconds for the cover to swing

const smooth = (t) => t * t * (3 - 2 * t)

export default function FaustBook({ reading }) {
  const [shown, setShown] = useState(false) // drawn at all
  const [up, setUp] = useState(false) // risen into view
  const [scale, setScale] = useState(2)
  const canvasRef = useRef(null)
  const bookRef = useRef(null)
  const st = useRef({ k: 0, want: 0, reading: false, up: false, sinking: false, timers: [] })

  // walking up or away
  useEffect(() => {
    const s = st.current
    const later = (ms, fn) => s.timers.push(window.setTimeout(fn, ms))
    s.timers.forEach((t) => window.clearTimeout(t))
    s.timers = []
    s.reading = reading
    if (reading) {
      s.sinking = false
      setShown(true)
      if (s.up) s.want = 1
      else {
        later(40, () => {
          s.up = true
          setUp(true)
        })
        later(40 + RISE, () => { s.want = 1 })
      }
    } else s.want = 0
  }, [reading])
  useEffect(() => () => st.current.timers.forEach((t) => window.clearTimeout(t)), [])

  // as large as fits, each of its pixels a whole number of the screen's own
  useEffect(() => {
    const fit = () => {
      const dpr = window.devicePixelRatio || 1
      const k = Math.min((window.innerWidth * 0.94) / BOOK_W, (window.innerHeight * 0.94) / BOOK_H)
      // under two of the screen's pixels each, the book would be too small to read: let it fill the room
      const whole = Math.floor(k * dpr)
      setScale(whole >= 2 ? whole / dpr : k)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  // the cover turns, and the book is drawn, while it is shown
  useEffect(() => {
    if (!shown) return
    const s = st.current
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    if (!bookRef.current) bookRef.current = createPixelBook()
    const book = bookRef.current
    let raf = 0
    let last = performance.now()
    let drawn = ''
    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (s.k !== s.want) s.k = s.want > s.k ? Math.min(1, s.k + dt / SWING) : Math.max(0, s.k - dt / SWING)
      const e = smooth(s.k)
      // the words come up over the last part of the opening, and go over the first part of the closing
      const a = Math.min(1, Math.max(0, (s.k - 0.82) / 0.18))
      const key = `${Math.round(e * 1000)} ${Math.round(a * 3)} ${book.version}`
      if (key !== drawn) {
        book.draw(ctx, e, a)
        drawn = key
      }
      if (!s.reading && s.k === 0 && s.up && !s.sinking) {
        s.sinking = true
        s.up = false
        setUp(false)
        s.timers.push(window.setTimeout(() => {
          s.sinking = false
          if (!s.reading) setShown(false)
        }, RISE))
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [shown])

  if (!shown) return null
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <canvas
        ref={canvasRef}
        width={BOOK_W}
        height={BOOK_H}
        className={`faust-lift ${up ? '' : 'is-out'}`}
        style={{ width: BOOK_W * scale, height: BOOK_H * scale, imageRendering: 'pixelated' }}
        role="img"
        aria-label="An old book open on the stand: on the left page an engraving of a scholar starting back from a spirit in a burst of light, a skeleton behind him; on the right page verses."
      />
      <div className="sr-only">
        <p>Night.</p>
        <p>Faust: Thou, who around the wide world wendest, Thou busy Spirit, how near I feel to thee!</p>
        <p>Spirit: Thou’rt like the Spirit which thou comprehendest, Not me! (Disappears.)</p>
      </div>
    </div>
  )
}
