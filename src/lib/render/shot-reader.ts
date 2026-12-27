// Steps through one shot's decoded frames in order, always decoding the next one while the current one
// is on screen.

/** What the decoder hands back: a drawn frame, or null where the clip has none at that time. */
type Frame<C> = { canvas: C; timestamp?: number } | null

export class ShotReader<C = HTMLCanvasElement | OffscreenCanvas> {
  private index = -1
  private canvas: C | null = null
  /** Where in the footage the frame on hand is from, so the same one twice can be told from a new one. */
  timestamp: number | undefined
  private ended = false
  private pending: Promise<IteratorResult<Frame<C>, void>> | null = null
  private readonly frames: AsyncGenerator<Frame<C>, void, unknown>

  constructor(frames: AsyncGenerator<Frame<C>, void, unknown>) {
    this.frames = frames
  }

  /** Start decoding the next frame without waiting for it. */
  prefetch() {
    if (this.pending || this.ended) return
    this.pending = this.frames.next()
    // Whoever asks for the frame gets the error; until then it isn't unhandled.
    this.pending.catch(() => {})
  }

  /** The frame at `index` (never earlier than the last one asked for). Gaps hold the frame before. */
  async at(index: number): Promise<C | null> {
    while (this.index < index && !this.ended) {
      this.prefetch()
      const next = await this.pending!
      this.pending = null
      this.index++
      if (next.done) this.ended = true
      else if (next.value) {
        this.canvas = next.value.canvas
        this.timestamp = next.value.timestamp
      }
    }
    this.prefetch()
    return this.canvas
  }

  async close() {
    this.ended = true
    await this.frames.return()
  }
}
