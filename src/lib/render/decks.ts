// The preview's video players. A few <video> elements take turns: some hold the shots on screen while the
// others are already cued to the first frame of the shots coming up, because finding a frame in the
// middle of a clip can take longer than a short shot lasts. A player also takes a moment to get going, so
// the next shot starts playing just before its cut, unseen, and is already moving when it comes up. A shot
// that falls behind catches up by playing slightly fast, since jumping stops the picture and lands late again.

/** Two shots on screen (in a transition) and three to come. */
const DECKS = 5
/** Further out than this many seconds, catching up would take too long: jump. */
const JUMP = 0.4
/** Closer than this many seconds is in sync: about a frame. */
const IN_SYNC = 0.035
/** Seconds a catch-up takes, and how far it may bend the speed. */
const CATCH_UP = 0.4
const MAX_BEND = 0.5
/** Dropping back is gentler: a shot that comes up in slow motion looks stuck. */
const MAX_DROP = 0.15
/** Slower than this a shot is held on a frame: browsers can't play it. */
export const SLOWEST = 0.0625
const FASTEST = 16
/** Seconds of a shot to play before it comes up, besides what the player needs to show it moving. */
const RUN_UP = 0.08
/** A frame's time can be this much before the cut it follows, in seconds. */
const EARLY = 0.02
/** The longest a player is given to get going, in seconds. */
const SLOW_START = 0.6

/** A shot as the players need it. */
export interface Cue {
  shotId: string
  clipId: string
  url: string
  /** Seconds into the file. */
  at: number
  /** Where its scene starts in the file, in seconds: a picture from before that never shows. */
  from?: number
}

/** A shot that's coming up: `at` is its first frame on screen. */
export interface NextCue extends Cue {
  /** How fast it plays as it comes up. */
  rate: number
  /** Seconds until it does. */
  wait: number
}

type Player = Pick<
  HTMLVideoElement,
  'currentTime' | 'playbackRate' | 'paused' | 'seeking' | 'readyState' | 'src' | 'play' | 'pause' | 'load' | 'removeAttribute'
> &
  Pick<EventTarget, 'addEventListener'> & {
    /** Absent in older browsers. */
    requestVideoFrameCallback?: (run: (now: number, frame: { mediaTime: number }) => void) => number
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
  /** When it was told to play and from where, until its picture moves. */
  started: { at: number; from: number } | null
  /** When in the file the picture it's showing is from, where the browser says. */
  shows: number | null
  /** The number of the picture it's showing: each new picture on any player gets the next one. */
  frame: number
}

/** The speed to play at to be back in sync shortly, `drift` seconds behind (or ahead, when negative). */
export function catchUpRate(rate: number, drift: number): number {
  const bend = Math.abs(drift) < IN_SYNC ? 0 : Math.max(-MAX_DROP, Math.min(MAX_BEND, drift / CATCH_UP))
  // In steps: each change of speed costs the player some work, and a ramp would change it every frame.
  const stepped = Math.round((rate + rate * bend) * 20) / 20
  return Math.min(FASTEST, Math.max(SLOWEST, stepped))
}

export class Decks<V extends Player = HTMLVideoElement> {
  private decks: Deck<V>[] = []
  /** How long a jump takes on this machine with this footage, in seconds, so the next one can aim ahead. */
  private jumpTime = 0.1
  /** How long a paused player takes to show a new picture, in seconds, and how much of that its clock stands still for. */
  private startTime = 0.1
  private startLag = 0.03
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
  assign(onScreen: Cue[], coming: NextCue[] = []) {
    const wanted = [...onScreen, ...coming.map((c) => ({ ...c, at: this.parkAt(c) }))].slice(0, DECKS)
    const showing = new Set(onScreen.map((c) => c.shotId))
    const ids = new Set(wanted.map((c) => c.shotId))
    for (const cue of wanted) {
      if (this.find(cue)) continue
      if (!showing.has(cue.shotId) && !onScreen.every((c) => this.picture(c))) break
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

  /** Have a shot that's coming up wait a little before its first frame, and set off in time to be playing when it's on. */
  prepare(cue: NextCue) {
    const { at, rate, wait } = cue
    if (rate <= SLOWEST) return this.hold(cue, 0.05)
    const deck = this.find(cue)
    if (!deck || deck.sentAt !== null) return
    const ahead = (at - deck.video.currentTime) / rate
    if (!deck.video.paused) {
      // Under way. Playback jumped back or the edit moved: line it up again.
      if (Math.abs(ahead - wait) > JUMP) this.hold({ ...cue, at: this.parkAt(cue) })
      else this.roll({ ...cue, at: at - wait * rate }, rate)
    } else if (ahead < -0.05 || ahead > this.runUp + 0.1) this.hold({ ...cue, at: this.parkAt(cue) })
    else if (wait <= Math.max(ahead + this.startLag, this.startTime)) this.roll({ ...cue, at: at - wait * rate }, rate)
  }

  /** Keep a shot playing at `rate`, in step with where it should be now. */
  roll({ at, ...shot }: Cue, rate: number) {
    const deck = this.find(shot)
    if (!deck) return
    const { video } = deck
    if (video.paused) {
      deck.started = { at: this.now(), from: video.currentTime }
      if (video.playbackRate !== rate) video.playbackRate = rate
      void video.play()?.catch(() => {})
    }
    if (deck.sentAt === null) {
      const drift = at - video.currentTime
      const far = Math.abs(drift) > JUMP
      if (far) this.jump(deck, at + this.jumpTime * rate)
      // Nothing to put right until it's moving.
      const starting = deck.started !== null && this.now() - deck.started.at < SLOW_START
      const speed = catchUpRate(rate, far || starting ? 0 : drift)
      if (video.playbackRate !== speed) video.playbackRate = speed
    }
  }

  /** The shot's player once it has the right picture to show. */
  picture(shot: Pick<Cue, 'shotId' | 'url' | 'from'>): V | null {
    const deck = this.find(shot)
    // Still running up through the scene before.
    if (deck && deck.shows !== null && deck.shows < (shot.from ?? 0) - EARLY) return null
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

  private get runUp() {
    return this.startTime + RUN_UP
  }

  /** Where a shot waits to come up: a little before its first frame, when there is a before. */
  private parkAt({ at, rate }: NextCue) {
    return rate > SLOWEST ? Math.max(0, at - this.runUp * rate) : at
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
    const deck: Deck<V> = {
      video: this.create(),
      shotId: null,
      clipId: '',
      url: '',
      open: false,
      sentAt: null,
      started: null,
      shows: null,
      frame: 0,
    }
    const arrived = () => {
      if (deck.video.seeking) return
      // Opening the clip isn't part of a jump.
      if (deck.sentAt !== null && deck.open) this.jumpTime += (Math.min(1, this.now() - deck.sentAt) - this.jumpTime) * 0.3
      deck.open = true
      deck.sentAt = null
      deck.shows = null
      deck.frame = ++this.pictures
      this.onPicture()
    }
    const shown = (_now: number, frame: { mediaTime: number }) => {
      deck.shows = deck.video.seeking ? null : frame.mediaTime
      const { started, video } = deck
      if (started && !video.paused && video.currentTime > started.from) {
        const took = Math.min(SLOW_START, this.now() - started.at)
        const lag = Math.min(took, Math.max(0, took - (video.currentTime - started.from) / video.playbackRate))
        this.startTime += (took - this.startTime) * 0.3
        this.startLag += (lag - this.startLag) * 0.3
        deck.started = null
      }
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
