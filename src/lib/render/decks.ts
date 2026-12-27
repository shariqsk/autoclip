// The preview's video players. A few <video> elements take turns: some hold the shots on screen while the
// others are already cued to the first frame of the shots coming up, because finding a frame in the
// middle of a clip can take longer than a short shot lasts. A shot that falls behind catches up by
// playing slightly fast, since jumping stops the picture and lands late again.

/** Two shots on screen (in a transition) and three to come. */
const DECKS = 5
/** Further out than this many seconds, catching up would take too long: jump. */
const JUMP = 0.4
/** Closer than this many seconds is in sync: about a frame. */
const IN_SYNC = 0.035
/** Seconds a catch-up takes, and how far it may bend the speed. */
const CATCH_UP = 0.4
const MAX_BEND = 0.5
/** Slower than this a shot is held on a frame: browsers can't play it. */
export const SLOWEST = 0.0625
const FASTEST = 16

/** A shot as the players need it. */
export interface Cue {
  shotId: string
  clipId: string
  url: string
  /** Seconds into the file. */
  at: number
}

type Player = Pick<
  HTMLVideoElement,
  'currentTime' | 'playbackRate' | 'paused' | 'seeking' | 'readyState' | 'src' | 'play' | 'pause' | 'load' | 'removeAttribute'
> &
  Pick<EventTarget, 'addEventListener'> & {
    /** Absent in older browsers. */
    requestVideoFrameCallback?: (run: () => void) => number
  }

interface Deck<V> {
  video: V
  shotId: string | null
  clipId: string
  url: string
  /** Whether the clip has opened since it was put on. */
  open: boolean
  /** When it was sent to another frame, until it gets there. */
  sentAt: number | null
  /** The number of the picture it's showing: each new picture on any player gets the next one. */
  frame: number
}

/** The speed to play at to be back in sync shortly, `drift` seconds behind (or ahead, when negative). */
export function catchUpRate(rate: number, drift: number): number {
  const bend = Math.abs(drift) < IN_SYNC ? 0 : Math.max(-MAX_BEND, Math.min(MAX_BEND, drift / CATCH_UP))
  // In steps: each change of speed costs the player some work, and a ramp would change it every frame.
  const stepped = Math.round((rate + rate * bend) * 20) / 20
  return Math.min(FASTEST, Math.max(SLOWEST, stepped))
}

export class Decks<V extends Player = HTMLVideoElement> {
  private decks: Deck<V>[] = []
  /** How long a jump takes on this machine with this footage, in seconds, so the next one can aim ahead. */
  private jumpTime = 0.1
  private pictures = 0
  private readonly create: () => V
  private readonly onPicture: () => void
  private readonly now: () => number

  constructor(create: () => V, onPicture: () => void, now = () => performance.now() / 1000) {
    this.create = create
    this.onPicture = onPicture
    this.now = now
  }

  /**
   * Give the shots on screen and the ones coming up a player each, soonest first, and send the new ones to
   * their frame. The ones on screen have the decoder to themselves until they're showing.
   */
  assign(onScreen: Cue[], coming: Cue[] = []) {
    const wanted = [...onScreen, ...coming].slice(0, DECKS)
    const ids = new Set(wanted.map((c) => c.shotId))
    for (const cue of wanted) {
      if (this.find(cue)) continue
      if (coming.includes(cue) && !onScreen.every((c) => this.picture(c))) break
      const deck = this.free(cue, ids)
      deck.shotId = cue.shotId
      if (!deck.video.paused) deck.video.pause()
      if (deck.url !== cue.url) {
        deck.clipId = cue.clipId
        deck.url = cue.url
        deck.open = false
        deck.video.src = cue.url
      }
      this.jump(deck, cue.at)
    }
    for (const d of this.decks) if (!(d.shotId && ids.has(d.shotId)) && !d.video.paused) d.video.pause()
  }

  /** Keep a waiting shot paused on its first frame. */
  hold({ at, ...shot }: Cue, tolerance = 0.02) {
    const deck = this.find(shot)
    if (!deck) return
    if (!deck.video.paused) deck.video.pause()
    if (deck.sentAt === null && Math.abs(deck.video.currentTime - at) > tolerance) this.jump(deck, at)
  }

  /** Keep a shot playing at `rate`, in step with where it should be now. */
  roll({ at, ...shot }: Cue, rate: number) {
    const deck = this.find(shot)
    if (!deck) return
    const { video } = deck
    if (deck.sentAt === null) {
      const drift = at - video.currentTime
      if (Math.abs(drift) > JUMP) this.jump(deck, at + this.jumpTime * rate)
      const speed = catchUpRate(rate, Math.abs(drift) > JUMP ? 0 : drift)
      if (video.playbackRate !== speed) video.playbackRate = speed
    }
    if (video.paused) void video.play()?.catch(() => {})
  }

  /** The shot's player once it has the right picture to show. */
  picture(shot: Pick<Cue, 'shotId' | 'url'>): V | null {
    const deck = this.find(shot)
    return deck && deck.sentAt === null && deck.video.readyState >= 2 ? deck.video : null
  }

  /** A number that changes whenever the shot's player shows another picture. Undefined where the browser can't say. */
  frame(shot: Pick<Cue, 'shotId' | 'url'>): number | undefined {
    const deck = this.find(shot)
    return deck?.video.requestVideoFrameCallback ? deck.frame : undefined
  }

  pause() {
    for (const d of this.decks) if (!d.video.paused) d.video.pause()
  }

  /** Let go of clips that have left the project. */
  keepOnly(has: (clipId: string, url: string) => boolean) {
    this.decks = this.decks.filter((d) => {
      if (has(d.clipId, d.url)) return true
      this.close(d)
      return false
    })
  }

  dispose() {
    for (const d of this.decks) this.close(d)
    this.decks = []
  }

  private find({ shotId, url }: Pick<Cue, 'shotId' | 'url'>) {
    return this.decks.find((d) => d.shotId === shotId && d.url === url)
  }

  /** A player no wanted shot is using: ideally one with the clip already open, near the right place. */
  private free(cue: Cue, wanted: Set<string>): Deck<V> {
    const idle = this.decks.filter((d) => !d.shotId || !wanted.has(d.shotId) || (d.shotId === cue.shotId && d.url !== cue.url))
    const distance = (d: Deck<V>) => Math.abs(d.video.currentTime - cue.at)
    const open = idle.filter((d) => d.url === cue.url).sort((a, b) => distance(a) - distance(b))[0]
    if (open) return open
    if (this.decks.length < DECKS) return this.open()
    return idle[0]
  }

  private open(): Deck<V> {
    const deck: Deck<V> = { video: this.create(), shotId: null, clipId: '', url: '', open: false, sentAt: null, frame: 0 }
    const arrived = () => {
      if (deck.video.seeking) return
      // Opening the clip isn't part of a jump.
      if (deck.sentAt !== null && deck.open) this.jumpTime += (Math.min(1, this.now() - deck.sentAt) - this.jumpTime) * 0.3
      deck.open = true
      deck.sentAt = null
      deck.frame = ++this.pictures
      this.onPicture()
    }
    const shown = () => {
      deck.frame = ++this.pictures
      this.onPicture()
      deck.video.requestVideoFrameCallback?.(shown)
    }
    deck.video.requestVideoFrameCallback?.(shown)
    deck.video.addEventListener('seeked', arrived)
    deck.video.addEventListener('loadeddata', arrived)
    this.decks.push(deck)
    return deck
  }

  private jump(deck: Deck<V>, to: number) {
    deck.sentAt = this.now()
    deck.video.currentTime = Math.max(0, to)
  }

  private close({ video }: Deck<V>) {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}
