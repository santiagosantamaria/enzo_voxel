import { useEffect, useRef, useState } from 'react'
import { composeArtwork } from './lib/artwork-screen.ts'

// The close view of an artwork, laid over the game while Enzo stands before it: the picture painted finely, in
// a gilt frame with a card giving its title (lib/artwork-screen.ts), scaled up by a whole number as the game is.
// It rises in when he comes up to a picture and sinks away when he leaves it; going straight from one to the
// next, the first sinks before the next rises.
//
// It serves any artwork: art is { key, title, after, picture() }, picture giving (or promising) { w, h, px,
// arch } (as paintings.ts's loadDetail does), or null for none. Nothing is fetched or painted until it is first
// looked at, and each screen is kept once made, so a picture is made at most once; while it is up nothing is
// drawn at all.
const RISE = 450 // ms to rise in or sink away
const made = new Map() // key → the screen, composed (or on its way)

function screenFor(art) {
  let c = made.get(art.key)
  if (!c) {
    c = Promise.resolve(art.picture()).then((pic) => (pic ? composeArtwork(pic, art.title, art.after) : null))
    made.set(art.key, c)
    c.then((screen) => { if (!screen) made.delete(art.key) }, () => made.delete(art.key))
  }
  return c
}

export default function ArtworkView({ art }) {
  const [shown, setShown] = useState(null) // { art, screen } while it is drawn at all
  const [up, setUp] = useState(false) // risen into view
  const [scale, setScale] = useState(2)
  const canvasRef = useRef(null)
  const st = useRef({ key: null, timers: [], art: null })
  st.current.art = art
  const key = art ? art.key : null

  // coming up to a picture, leaving it, or going on to the next
  useEffect(() => {
    const s = st.current
    s.timers.forEach((t) => window.clearTimeout(t))
    s.timers = []
    const later = (ms, fn) => s.timers.push(window.setTimeout(fn, ms))
    const open = () => {
      const want = s.art
      if (!want) return
      screenFor(want).then((screen) => {
        // he may have walked on while it came
        if (!screen || s.art !== want || s.key !== null) return
        s.key = want.key
        setShown({ art: want, screen })
        later(30, () => setUp(true))
      }, () => {})
    }
    if (key && s.key === key) {
      setUp(true)
      return
    }
    if (s.key === null) {
      // painted a moment after, so the step that brought him here is drawn first
      if (key) later(0, open)
      return
    }
    setUp(false)
    later(RISE, () => {
      s.key = null
      setShown(null)
      if (key) open()
    })
  }, [key])
  useEffect(() => () => st.current.timers.forEach((t) => window.clearTimeout(t)), [])

  // the screen onto the canvas, once, and as large as fits with each of its pixels a whole number of the screen's
  useEffect(() => {
    if (!shown) return
    const cv = canvasRef.current
    const src = shown.screen
    if (cv) {
      cv.width = src.width
      cv.height = src.height
      const ctx = cv.getContext('2d')
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(src, 0, 0)
    }
    const fit = () => {
      const dpr = window.devicePixelRatio || 1
      const k = Math.min((window.innerWidth * 0.92) / src.width, (window.innerHeight * 0.86) / src.height)
      const whole = Math.floor(k * dpr)
      setScale(whole >= 2 ? whole / dpr : k)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [shown])

  if (!shown) return null
  const { art: a, screen } = shown
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <canvas
        ref={canvasRef}
        className={`art-lift ${up ? '' : 'is-out'}`}
        style={{ width: screen.width * scale, height: screen.height * scale, imageRendering: 'pixelated' }}
        role="img"
        aria-label={a.after ? `${a.title}, ${a.after}` : a.title}
      />
    </div>
  )
}
