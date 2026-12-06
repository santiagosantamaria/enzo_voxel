// The paintings in the museum: sacred subjects by the old masters, photographs of the real ones, cropped and
// downscaled (src/assets/paintings): a small one for the wall (loadWallPainting) and a larger one for the close
// view in front of it (loadDetail, for ArtworkView.jsx). Each is fetched only when it is first wanted, and
// kept once it has come.

// arch: the real one is round at the top, a half circle as wide as it is. wall: the size of the one for the
// wall, in its pixels, so the room can lay it out before it comes.
export const PAINTINGS = [
  { id: 'assumption', title: 'The Assumption of the Virgin', after: 'after Rubens', arch: true, wall: [36, 55] },
  { id: 'supper', title: 'The Last Supper', after: 'after Leonardo', wall: [88, 46] },
  { id: 'annunciation', title: 'The Annunciation', after: 'after Fra Angelico', wall: [48, 41] },
  { id: 'madonna', title: 'The Madonna of the Meadow', after: 'after Raphael', wall: [32, 41] },
  { id: 'crucifixion', title: 'The Crucifixion', after: 'after Raphael', arch: true, wall: [32, 54] },
  { id: 'adoration', title: 'The Adoration of the Magi', after: 'after Botticelli', wall: [52, 42] },
  { id: 'baptism', title: 'The Baptism of Christ', after: 'after Verrocchio and Leonardo', wall: [32, 38] },
  { id: 'pieta', title: 'Pietà', after: 'after Annibale Carracci', arch: true, wall: [44, 47] },
  { id: 'prayer', title: 'The Virgin in Prayer', after: 'after Sassoferrato', wall: [24, 30] },
]

const ART_URLS = import.meta.glob('../assets/paintings/*.png', { eager: true, query: '?url', import: 'default' })
const artUrl = (name) => ART_URLS[`../assets/paintings/${name}.png`]
const loading = new Map() // url → its pixels, on the way or come

/** a picture's pixels: { w, h, px (packed 0xAABBGGRR, alpha 0 where it is clear) } */
function loadPixels(url) {
  let p = loading.get(url)
  if (!p) {
    p = new Promise((resolve, reject) => {
      const im = new Image()
      im.onload = () => {
        const c = document.createElement('canvas')
        c.width = im.naturalWidth
        c.height = im.naturalHeight
        const ctx = c.getContext('2d')
        ctx.drawImage(im, 0, 0)
        const d = ctx.getImageData(0, 0, c.width, c.height)
        resolve({ w: c.width, h: c.height, px: new Uint32Array(d.data.buffer) })
      }
      im.onerror = () => reject(new Error('could not load ' + url))
      im.src = url
    })
    loading.set(url, p)
    // a failure is not kept, so it can be tried again
    p.catch(() => loading.delete(url))
  }
  return p
}

/** the painting as it hangs on the wall: { id, title, w, h, px, mask (1 where it is painted, or null) }, or null */
export async function loadWallPainting(id) {
  const d = PAINTINGS.find((q) => q.id === id)
  const url = artUrl(id + '-wall')
  if (!d || !url) return null
  try {
    const { w, h, px } = await loadPixels(url)
    let mask = null
    if (d.arch) {
      mask = new Uint8Array(w * h)
      for (let o = 0; o < px.length; o++) mask[o] = px[o] >>> 24 ? 1 : 0
    }
    return { id, title: d.title, w, h, px, mask }
  } catch {
    return null
  }
}

/** the painting for the close view: { id, title, after, w, h, px, arch }, or null if it cannot be had */
export async function loadDetail(id) {
  const d = PAINTINGS.find((q) => q.id === id)
  const url = artUrl(id)
  if (!d || !url) return null
  try {
    const { w, h, px } = await loadPixels(url)
    return { id, title: d.title, after: d.after || '', w, h, px, arch: !!d.arch }
  } catch {
    return null
  }
}
