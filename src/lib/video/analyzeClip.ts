// Watch (and listen to) one clip: decode small frames a few times a second with WebCodecs via
// Mediabunny, measure motion, detail, brightness and the soundtrack's loudness, find cuts inside the
// clip, and grab poster frames. Long clips are scouted first and only watched where it's worth it (see
// scout.ts). Runs in a worker.

import {
  ALL_FORMATS,
  AudioSampleSink,
  BlobSource,
  CanvasSink,
  EncodedPacketSink,
  Input,
  VideoSampleSink,
  type InputVideoTrack,
  type VideoSample,
} from 'mediabunny'
import { pacer } from '../../workers/turns'
import type { ClipAnalysis } from '../types'
import { change, comesBack, cutsAmong, dissolves, mini, WORTH_A_LOOK } from './cuts'
import { LumaReader } from './luma'
import { brightness, interestScore, motion, sharpness, smoothSeries, toGray, type Gray } from './metrics'
import { bytesPerSecond, chooseRanges, likelyCuts, scout, SCOUT_FROM, type FrameSize, type Scouted } from './scout'
import { rangeSeconds, type Range } from './watched'

export interface ClipResult {
  analysis: ClipAnalysis
  /** Poster frames, or none when the ones from the first glance will do. */
  thumbs: Blob[]
}

const SAMPLE_WIDTH = 96
/** Seconds between looks. Motion is measured from one to the next, so it has to stay this short. */
const STEP = 0.2
/** Frames held between two looks, in case there's a cut to find among them: every one, up to 30 a second. */
const BETWEEN = 5
/** Asked for a little late, so rounding never gets the frame before. */
const LATE = 0.01
/** Parts of one clip decoded side by side, and the least footage worth splitting. */
const LANES = 3
const LANE_MIN = 20
const THUMB_COUNT = 4
const THUMB_WIDTH = 320
/** Frames looked at in a first glance. */
const GLANCES = 12

async function toBlob(canvas: OffscreenCanvas | HTMLCanvasElement): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('thumbnail failed'))), 'image/jpeg', 0.8))
}

export async function analyzeImage(file: Blob): Promise<ClipResult> {
  const bmp = await createImageBitmap(file)
  const w = SAMPLE_WIDTH
  const h = Math.max(2, Math.round((bmp.height / bmp.width) * w))
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0, w, h)
  const g = toGray(ctx.getImageData(0, 0, w, h).data, w, h)
  const thumbW = 320
  const thumb = new OffscreenCanvas(thumbW, Math.round((bmp.height / bmp.width) * thumbW))
  thumb.getContext('2d')!.drawImage(bmp, 0, 0, thumb.width, thumb.height)
  const analysis: ClipAnalysis = {
    duration: 0,
    width: bmp.width,
    height: bmp.height,
    fps: 0,
    times: [0],
    motion: [0.15],
    brightness: [brightness(g)],
    sharpness: [Math.min(1, sharpness(g) / 0.08)],
    loudness: [0],
    focusX: [0.5],
    focusY: [0.5],
    interest: [0.4],
    cuts: [],
  }
  bmp.close()
  return { analysis, thumbs: [await toBlob(thumb)] }
}

/** How loud each sample is, 0–1. A long clip is decoded in a few parts at once. */
async function loudnessSeries(input: Input, times: number[], dt: number, onProgress: (fraction: number) => void): Promise<number[]> {
  const track = await input.getPrimaryAudioTrack()
  if (!track || !(await track.canDecode())) return times.map(() => 0)
  const sums = new Float64Array(times.length)
  const counts = new Float64Array(times.length)
  const parts = times.length * dt > SCOUT_FROM ? LANES : 1
  const each = Math.ceil(times.length / parts)
  let heard = 0
  const listen = async (first: number) => {
    const last = Math.min(times.length, first + each)
    let data = new Float32Array(0)
    let bin = first
    let samples = 0
    const rest = pacer()
    // Samples, not AudioBuffers: those don't exist in a worker.
    for await (const sample of new AudioSampleSink(track).samples(first * dt, last * dt)) {
      if (data.length !== sample.numberOfFrames) data = new Float32Array(sample.numberOfFrames)
      sample.copyTo(data, { planeIndex: 0, format: 'f32-planar' })
      const { timestamp, sampleRate } = sample
      sample.close()
      // Decimate: one sample in eight is plenty for an RMS envelope.
      for (let i = 0; i < data.length; i += 8) {
        const at = Math.floor((timestamp + i / sampleRate) / dt)
        if (at < first || at >= last) continue
        if (at > bin) {
          heard += at - bin
          bin = at
          if (heard % 50 === 0) onProgress(heard / times.length)
        }
        sums[at] += data[i] * data[i]
        counts[at]++
      }
      if (++samples % 100 === 0) await rest()
    }
  }
  await Promise.all(Array.from({ length: parts }, (_, p) => listen(p * each)))
  const db = Array.from(sums, (s, i) => (counts[i] ? 10 * Math.log10(s / counts[i] + 1e-9) : -90))
  const top = [...db].sort((a, b) => a - b)[Math.floor(db.length * 0.98)] ?? 0
  return db.map((d) => Math.min(1, Math.max(0, (d - (top - 36)) / 36)))
}

/** Every stored frame's time and size, read from the file's index: nothing is decoded. */
async function frameSizes(track: InputVideoTrack): Promise<FrameSize[]> {
  const out: FrameSize[] = []
  for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true }))
    out.push({ time: Math.max(0, packet.timestamp), bytes: packet.byteLength, key: packet.type === 'key' })
  return out.sort((a, b) => a.time - b.time)
}

/** Fold a series into one mean per second. */
function perSecond(xs: number[], dt: number, seconds: number): number[] {
  const sums = new Array<number>(seconds).fill(0)
  const counts = new Array<number>(seconds).fill(0)
  xs.forEach((x, i) => {
    const s = Math.min(seconds - 1, Math.floor(i * dt))
    sums[s] += x
    counts[s]++
  })
  return sums.map((s, i) => (counts[i] ? s / counts[i] : 0))
}

/** A run of samples [from, to), read by index. */
interface Span {
  from: number
  to: number
}

/** Deal spans out into lanes of about the same length, splitting the ones that straddle two. */
function intoLanes(spans: Span[], lanes: number): Span[][] {
  const each = Math.ceil(spans.reduce((n, s) => n + s.to - s.from, 0) / lanes)
  const out: Span[][] = [[]]
  let room = each
  for (const span of spans) {
    for (let from = span.from; from < span.to;) {
      if (!room) {
        out.push([])
        room = each
      }
      const to = Math.min(span.to, from + room)
      out[out.length - 1].push({ from, to })
      room -= to - from
      from = to
    }
  }
  return out
}

/** What was measured at each sample; samples outside the spans stay at zero. */
class Measurements {
  motion: number[]
  sharpness: number[]
  brightness: number[]
  focusX: number[]
  focusY: number[]
  /** A small copy of every look. */
  minis: Gray[] = []
  /** Jumps between a look and the one before it: the time of each first frame after one, by look. */
  jumps = new Map<number, number[]>()

  constructor(length: number) {
    const zeros = () => new Array<number>(length).fill(0)
    this.motion = zeros()
    this.sharpness = zeros()
    this.brightness = zeros()
    this.focusX = zeros()
    this.focusY = zeros()
  }

  set(i: number, g: Gray, prev: Gray | null) {
    const m = prev ? motion(prev, g) : { amount: 0, x: 0.5, y: 0.5 }
    this.motion[i] = m.amount
    this.focusX[i] = m.x
    this.focusY[i] = m.y
    this.sharpness[i] = sharpness(g)
    this.brightness[i] = brightness(g)
    this.minis[i] = mini(g)
  }

  /** No frame here (past the last decodable one): carry on with the one before. */
  repeat(i: number, first: boolean) {
    for (const xs of [this.motion, this.sharpness, this.brightness]) xs[i] = first ? 0 : xs[i - 1]
    for (const xs of [this.focusX, this.focusY]) xs[i] = first ? 0.5 : xs[i - 1]
    if (!first && this.minis[i - 1]) this.minis[i] = this.minis[i - 1]
  }
}

/** Decode and measure every sample in the spans, a few parts of the clip at a time. */
async function watch(track: InputVideoTrack, height: number, times: number[], spans: Span[], onProgress: (fraction: number) => void) {
  const out = new Measurements(times.length)
  const total = spans.reduce((n, s) => n + s.to - s.from, 0)
  const starts = new Set(spans.map((s) => s.from))
  let done = 0
  const lane = async (parts: Span[]) => {
    // A span picked up halfway starts one sample early, so its first motion has something to compare with.
    const looks = parts.flatMap(({ from, to }) => {
      const first = starts.has(from) ? from : from - 1
      return Array.from({ length: to - first }, (_, k) => ({ i: first + k, warmUp: first + k < from }))
    })
    const sink = new VideoSampleSink(track)
    const reader = new LumaReader(SAMPLE_WIDTH, height)
    const rest = pacer()
    let prev: Gray | null = null
    // The frames on the way to each look come by anyway; they're only read when there's a cut among them.
    const stops = looks.flatMap(({ i }, k) => {
      const from = k && looks[k - 1].i === i - 1 ? times[i - 1] : times[i]
      const between =
        from < times[i] ? Array.from({ length: BETWEEN }, (_, n) => from + ((n + 1) * (times[i] - from)) / (BETWEEN + 1) + LATE) : []
      return [...between.map((time) => ({ time, look: null })), { time: times[i], look: k }]
    })
    let held: VideoSample[] = []
    let n = 0
    for await (const sample of sink.samplesAtTimestamps(stops.map((s) => s.time))) {
      const { look } = stops[n++]
      if (look === null) {
        // Asking more often than there are frames gets the same one again.
        if (sample && sample.timestamp !== held.at(-1)?.timestamp) held.push(sample)
        else sample?.close()
        continue
      }
      const { i, warmUp } = looks[look]
      const first = starts.has(i)
      if (first) prev = null
      const gray = sample && (await reader.read(sample))
      if (prev && gray && !warmUp && change(mini(prev), mini(gray)) > WORTH_A_LOOK) {
        const frames = [mini(prev)]
        for (const h of held) frames.push(mini(await reader.read(h)))
        frames.push(mini(gray))
        const found = cutsAmong(frames)
        if (found.length)
          out.jumps.set(
            i,
            found.map((at) => (held[at - 1] ?? sample).timestamp),
          )
      }
      for (const h of held) h.close()
      held = []
      sample?.close()
      if (!warmUp) {
        if (gray) out.set(i, gray, prev)
        else out.repeat(i, first)
        if (++done % 10 === 0) onProgress(done / total)
      }
      prev = gray ?? prev
      await rest()
    }
  }
  const lanes = Math.max(1, Math.min(LANES, Math.floor((total * STEP) / LANE_MIN)))
  await Promise.all(intoLanes(spans, lanes).map(lane))
  return out
}

/** Every cut in what was watched: the first look after it, and the exact times of the cuts just before that look. */
function cutsIn({ minis, jumps }: Measurements, spans: Span[]): { look: number; at: number[] }[] {
  return [...jumps]
    .map(([look, at]) => ({ look, at }))
    .filter(({ look }) => {
      const span = spans.find((s) => look > s.from && look < s.to)
      return span && !comesBack(minis.slice(span.from, span.to), look - span.from)
    })
    .sort((a, b) => a.look - b.look)
}

/** Poster times: evenly spread through a short clip, the best moment of each quarter of a long one. */
function posterTimes(duration: number, times: number[], interest: number[], seen: number[] | null): number[] {
  if (!seen) return Array.from({ length: THUMB_COUNT }, (_, k) => (duration * (k + 0.5)) / THUMB_COUNT)
  const each = Math.ceil(seen.length / THUMB_COUNT)
  return Array.from({ length: THUMB_COUNT }, (_, k) => seen.slice(k * each, (k + 1) * each))
    .filter((part) => part.length)
    .map((part) => times[part.reduce((a, b) => (interest[b] > interest[a] ? b : a))])
}

/** How much a roaring crowd adds to a moment of a long clip. */
const ROAR_WORTH = 0.25
/** A skimmed second is only a guess, so it counts for less than one that was watched. */
const GUESS = 0.6

/** Open a clip's picture and lay out the times to look at. */
async function openVideo(input: Input) {
  const track = await input.getPrimaryVideoTrack()
  if (!track) throw new Error('This file has no video track.')
  if (!(await track.canDecode())) throw new Error(`This browser can't decode ${track.codec ?? 'this'} video. Try an H.264 MP4.`)
  const duration = await input.computeDuration()
  const width = await track.getDisplayWidth()
  const height = await track.getDisplayHeight()
  const stats = await track.computePacketStats(120)
  const fps = Math.round(stats.averagePacketRate) || 30
  const times: number[] = []
  for (let i = 0; i * STEP < duration - 0.02; i++) times.push(Math.round(i * STEP * 1000) / 1000)
  if (!times.length) times.push(0)
  return { track, duration, width, height, fps, times, sampleH: Math.max(2, Math.round((height / width) * SAMPLE_WIDTH)) }
}

/**
 * A first idea of a clip in a fraction of a second, good enough for a first cut: where it's busy and where
 * its scenes change from the size of its frames, and how it looks from a few that can be decoded on their
 * own. analyzeVideo watches it properly.
 */
export async function glanceAtVideo(file: Blob): Promise<ClipResult> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const { track, duration, width, height, fps, times, sampleH } = await openVideo(input)
    const frames = await frameSizes(track)
    const survey = scout({ bytes: bytesPerSecond(frames, duration), loudness: [] })
    const ranges = chooseRanges(survey, duration)

    const keys = frames.filter((f) => f.key)
    const count = Math.min(GLANCES, keys.length)
    const looks = Array.from({ length: count }, (_, k) => keys[Math.floor(((k + 0.5) * keys.length) / count)].time)
    const posters = new Set(Array.from({ length: THUMB_COUNT }, (_, k) => Math.floor(((k + 0.5) * count) / THUMB_COUNT)))
    const reader = new LumaReader(SAMPLE_WIDTH, sampleH)
    const seen: { time: number; brightness: number; sharpness: number }[] = []
    const thumbs: Blob[] = []
    let k = 0
    for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(looks)) {
      const i = k++
      if (!sample) continue
      const gray = await reader.read(sample)
      seen.push({ time: looks[i], brightness: brightness(gray), sharpness: Math.min(1, sharpness(gray) / 0.08) })
      if (posters.has(i)) {
        const thumb = new OffscreenCanvas(THUMB_WIDTH, Math.round((height / width) * THUMB_WIDTH))
        sample.draw(thumb.getContext('2d')!, 0, 0, thumb.width, thumb.height)
        thumbs.push(await toBlob(thumb))
      }
      sample.close()
    }

    const second = (t: number) => Math.min(survey.score.length - 1, Math.floor(t))
    let near = 0
    const nearest = times.map((t) => {
      while (near < seen.length - 1 && Math.abs(seen[near + 1].time - t) <= Math.abs(seen[near].time - t)) near++
      return seen[near] ?? { brightness: 0.5, sharpness: 0.5 }
    })
    const flat = (value: number) => times.map(() => value)
    return {
      analysis: {
        duration,
        width,
        height,
        fps,
        times,
        motion: times.map((t) => GUESS * survey.activity[second(t)]),
        brightness: nearest.map((n) => n.brightness),
        sharpness: nearest.map((n) => n.sharpness),
        loudness: flat(0),
        focusX: flat(0.5),
        focusY: flat(0.5),
        interest: times.map((t) => GUESS * survey.score[second(t)]),
        cuts: likelyCuts(frames),
        ...(rangeSeconds(ranges) < duration ? { watched: ranges } : {}),
      },
      thumbs,
    }
  } finally {
    input.dispose()
  }
}

/** Watch a clip properly. Poster frames are only made anew when asked for, or when a long clip's best moments are now known. */
export async function analyzeVideo(file: Blob, wantPosters: boolean, onProgress: (fraction: number) => void): Promise<ClipResult> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const { track, duration, width, height, fps, times, sampleH } = await openVideo(input)

    // Sound is read alongside the picture, except in a long clip, where it says which picture to read.
    const long = duration > SCOUT_FROM
    const scouting = long ? 0.3 : 0
    const listening = loudnessSeries(input, times, STEP, (f) => long && onProgress(scouting * f)).catch(() => times.map(() => 0))
    let survey: Scouted | null = null
    let ranges: Range[] = [[0, duration]]
    if (long) {
      const [bytes, loudness] = await Promise.all([frameSizes(track).then((f) => bytesPerSecond(f, duration)), listening])
      survey = scout({ bytes, loudness: perSecond(loudness, STEP, bytes.length) })
      ranges = chooseRanges(survey, duration)
    }
    const spans = ranges.map(([start, end]) => ({ from: Math.ceil(start / STEP), to: Math.min(times.length, Math.ceil(end / STEP)) }))
    if (!long) spans[0].to = times.length

    const raw = await watch(track, sampleH, times, spans, (f) => onProgress(scouting + (0.8 - scouting) * f))

    const hard = cutsIn(raw, spans)
    const cutIdx = hard.map((c) => c.look)
    // Nothing in a dissolve is clean, so it's fenced off from the scenes on both sides.
    const soft = spans.flatMap((s) => dissolves(raw.minis, s.from, s.to, (look) => cutIdx.includes(look)))
    const cuts = [...hard.flatMap((c) => c.at), ...soft.flat().map((look) => times[look])]
      .sort((a, b) => a - b)
      .map((t) => Math.round(t * 1000) / 1000)
    // The frame right after a cut always "moves" a lot; that's the cut, not action.
    for (const k of cutIdx) raw.motion[k] = raw.motion[k - 1] ?? 0

    onProgress(0.85)
    const loudness = await listening
    // Scores are relative to the clip, so they only look at what was watched.
    const seen = spans.flatMap(({ from, to }) => Array.from({ length: to - from }, (_, k) => from + k))
    const pick = (xs: number[]) => seen.map((i) => xs[i])
    const scored = interestScore({
      motion: pick(raw.motion),
      sharpness: pick(raw.sharpness),
      brightness: pick(raw.brightness),
      loudness: pick(loudness),
    })

    // Smart-crop focus: follow the action, but slowly, like a camera operator would, and start
    // fresh at each cut so one scene's framing doesn't drift into the next.
    const radius = Math.round(1.2 / STEP)
    const place = new Map(seen.map((i, k) => [i, k]))
    const scenes = [...cutIdx, ...spans.map((s) => s.from)].map((i) => place.get(i)!)
    const focus = (xs: number[]) =>
      smoothSeries(
        pick(xs).map((x, k) => (scored.motion[k] > 0.15 ? x : 0.5)),
        radius,
        scenes,
      )

    // Back onto the whole clip, with a guess from the survey wherever nobody looked.
    const second = (i: number) => Math.min((survey?.score.length ?? 1) - 1, Math.floor(times[i]))
    const spread = (xs: number[], guess: (i: number) => number) => {
      if (!survey) return xs
      const out = times.map((_, i) => guess(i))
      seen.forEach((i, k) => (out[i] = xs[k]))
      return out
    }
    const interest = spread(
      survey
        ? scored.interest.map((v, k) => Math.min(1, v * (1 - ROAR_WORTH / 2) + ROAR_WORTH * survey.roar[second(seen[k])]))
        : scored.interest,
      (i) => GUESS * survey!.score[second(i)],
    )

    onProgress(0.9)
    const thumbs: Blob[] = []
    const thumbSink = new CanvasSink(track, { width: THUMB_WIDTH, height: Math.round((height / width) * THUMB_WIDTH), fit: 'fill' })
    const posters = wantPosters || long ? posterTimes(duration, times, interest, survey && seen) : []
    for await (const wrapped of thumbSink.canvasesAtTimestamps(posters)) if (wrapped) thumbs.push(await toBlob(wrapped.canvas))

    onProgress(1)
    const round = (xs: number[]) => xs.map((x) => Math.round(x * 1000) / 1000)
    return {
      analysis: {
        duration,
        width,
        height,
        fps,
        times,
        motion: round(spread(scored.motion, (i) => GUESS * survey!.activity[second(i)])),
        brightness: round(spread(pick(raw.brightness), () => 0.5)),
        sharpness: round(spread(scored.sharpness, () => 0.5)),
        loudness: round(loudness),
        focusX: round(spread(focus(raw.focusX), () => 0.5)),
        focusY: round(spread(focus(raw.focusY), () => 0.5)),
        interest: round(interest),
        cuts,
        cutsToTheFrame: true,
        ...(survey && rangeSeconds(ranges) < duration
          ? { watched: spans.map((s): Range => [times[s.from], Math.min(duration, s.to * STEP)]) }
          : {}),
      },
      thumbs,
    }
  } finally {
    input.dispose()
  }
}
