import operaUrl from '../assets/opera-1919.mp3'
import { log } from './log.ts'

// The record on the villa's gramophone: an opera recording of 1919. It is fetched only when it is first
// played. Its loudness follows where the man stands, and it fades away when he leaves the villa; the next
// time it is played it starts from the beginning. Stopped at the gramophone, it goes on from where it was.

const LOUD = 0.9
const recordLog = log.child('record')

/** onChange(on) is called when the record starts or stops, by the player or by itself at its end */
export function createRecord(onChange) {
  let audio = null
  let on = false
  let loud = 0
  function set(now) {
    if (on === now) return
    on = now
    recordLog.info(on ? 'playing' : 'stopped', { at: audio ? Math.round(audio.currentTime) : 0 })
    onChange(on)
  }
  function toggle() {
    if (on) {
      audio.pause()
      set(false)
      return
    }
    if (!audio) {
      audio = new Audio(operaUrl)
      audio.addEventListener('ended', () => {
        audio.currentTime = 0
        set(false)
      })
      // stopped from outside the page: a headset's button, a phone call
      // (the event comes a moment late, when he may have started it again)
      audio.addEventListener('pause', () => { if (audio?.paused) set(false) })
    }
    audio.volume = loud * LOUD
    set(true)
    // play has to be called in the key press or the tap itself, or the browser will not allow it
    audio.play().catch((e) => {
      if (e.name === 'AbortError') return // stopped again before it had begun
      recordLog.warn('would not play', { why: e.message })
      set(false)
    })
  }
  /** each frame: want is how loud it is where he stands, 0 when he is not in the villa */
  function step(dt, want) {
    loud += (want - loud) * (1 - Math.exp(-dt * 5))
    if (!on) return
    if (want === 0 && loud < 0.02) {
      audio.pause()
      audio.currentTime = 0
      set(false)
      return
    }
    const v = Math.min(1, loud * LOUD)
    if (Math.abs(audio.volume - v) > 0.004) audio.volume = v
  }
  function dispose() {
    audio?.pause()
    audio = null
    on = false
  }
  return { toggle, step, dispose, get audio() { return audio } }
}
