// Stories: what the edit is about, on top of how it is cut. A story gives every shot a mood (beaten,
// posed, fighting, winning), holds the shots that need room to breathe, and dresses each one to match.
// The classic arc has no moods: it cares about energy and nothing else.

import type { Mood, ShotFx, SongAnalysis, SpeedRamp, StoryId } from '../types'
import type { AssignableClip } from './assign'
import { dramaOf } from './nature'
import type { StylePreset } from './presets'
import { onRepeat, type Grid } from './repeat'
import type { Slot } from './slots'
import type { SongWindow } from './window'

export type StoryChoice = StoryId | 'auto'

export interface Story {
  id: StoryId
  name: string
  note: string
  /** The story in three beats: before, on and after the drop. */
  beats: [string, string, string]
}

export const STORIES: Story[] = [
  {
    id: 'classic',
    name: 'Highlights',
    note: 'The build, the biggest moment, then the action',
    beats: ['Set the scene', 'Biggest moment', 'Non-stop action'],
  },
  {
    id: 'comeback',
    name: 'Comeback',
    note: 'Down and out, then everything turns on the drop',
    beats: ['Beaten, in grey', 'The turn', 'On top'],
  },
  {
    id: 'downfall',
    name: 'Downfall',
    note: 'On top of the world until the drop takes it away',
    beats: ['Winning', 'Caught', 'The colour drains'],
  },
  {
    id: 'aura',
    name: 'Aura',
    note: 'Still, cold stares cut against bursts of action',
    beats: ['The stare', 'The pose', 'Action, pose, action'],
  },
  {
    id: 'rise',
    name: 'The rise',
    note: 'From nothing to the top, colour coming in on the way',
    beats: ['The work', 'The breakthrough', 'The top'],
  },
  {
    id: 'heart',
    name: 'Slow burn',
    note: 'Looks held a little too long, until it all comes out',
    beats: ['Unspoken', 'It lands', 'Let it breathe'],
  },
  {
    id: 'play',
    name: 'One play',
    note: 'The whole play in one take, then every angle of it',
    beats: ['No cuts', 'The moment', 'The replays'],
  },
  {
    id: 'repeat',
    name: 'On repeat',
    note: 'One clip going round and round, then the slideshow',
    beats: ['On a loop', 'First picture', 'Stills, then one that moves'],
  },
]

export const getStory = (id: StoryId) => STORIES.find((s) => s.id === id) ?? STORIES[0]

/** The shortest a posed or beaten shot is held after the drop, in seconds: less and it isn't a pose. */
const HOLD = 1.1
/** A slow burn holds everything at least this long. */
const LINGER = 1.6
/** After the drop, one posed shot for this many cuts of action. */
const POSE_EVERY = 4

function moodOf(story: StoryId, slot: Slot, afterDrop: boolean, nth: number): Mood | undefined {
  const rising = (slot.buildProgress ?? 0) > 0.45
  switch (story) {
    case 'classic':
      return undefined
    case 'comeback':
      if (slot.role === 'tease' || slot.role === 'hero') return 'fight'
      if (!afterDrop) return slot.role === 'build' && rising ? 'fight' : 'low'
      if (slot.role === 'flurry') return nth % POSE_EVERY === POSE_EVERY - 1 ? 'aura' : 'fight'
      return 'triumph'
    case 'downfall':
      if (slot.role === 'hero') return 'fight'
      if (afterDrop) return 'low'
      return slot.role === 'build' ? 'fight' : 'triumph'
    case 'aura':
      if (slot.role === 'tease') return 'fight'
      if (slot.role === 'flurry' || slot.role === 'ride') return nth % POSE_EVERY === POSE_EVERY - 1 ? 'aura' : 'fight'
      return slot.role === 'build' && rising ? 'fight' : 'aura'
    case 'rise':
      if (slot.role === 'outro') return 'triumph'
      if (slot.role === 'ride') return afterDrop ? 'aura' : 'calm'
      return slot.role === 'intro' || (slot.role === 'build' && !rising) ? 'calm' : 'fight'
    case 'heart':
      // The drop takes the strongest feeling in the footage, whichever it is.
      if (slot.role === 'hero') return undefined
      if (!afterDrop) return nth % 2 ? 'low' : 'aura'
      return nth % 3 === 2 ? 'calm' : 'triumph'
    case 'play':
    case 'repeat':
      return undefined
  }
}

/** The longest and shortest a single take can run into the drop, in seconds, and how soon before it the moment comes. */
const TAKE = { longest: 10, shortest: 1.5, lands: 0.4 }

/** The whole play in one shot: every cut before the drop goes, back to where the footage has a take long enough. */
function onePlay(slots: Slot[], longestTake: number): Slot[] {
  const hero = slots.findIndex((s) => s.role === 'hero')
  if (hero < 1) return slots
  const drop = slots[hero].start
  let from = hero
  while (from > 0 && drop - slots[from - 1].start <= Math.min(TAKE.longest, longestTake - 0.2)) from--
  if (from === hero || drop - slots[from].start < TAKE.shortest) return slots
  const { start } = slots[from]
  const take: Slot = {
    ...slots[from],
    role: 'intro',
    end: drop,
    accent: drop - start - TAKE.lands,
    take: true,
    hit: undefined,
    buildProgress: undefined,
    reason: 'The whole play, without a cut',
  }
  const after = slots
    .slice(hero)
    .map((s) => (s.role === 'hero' || s.role === 'flurry' ? { ...s, replay: true, reason: `The replay. ${s.reason}` } : s))
  return [...slots.slice(0, from), take, ...after]
}

/** What a story needs to know besides the slots: the footage's longest take in seconds (0 when it's all photos), and the song's grid. */
export interface Telling {
  longestTake: number
  grid: Grid
  pace?: number
}

/** Give every slot its mood, and hold the ones that need time by running them over the cuts after. */
export function tellStory(slots: Slot[], story: StoryId, { longestTake, grid, pace }: Telling): Slot[] {
  if (story === 'classic') return slots
  if (story === 'play') return onePlay(slots, longestTake)
  if (story === 'repeat') return onRepeat(slots, grid, { pace, moving: longestTake > 0 })
  const out: Slot[] = []
  let afterDrop = false
  let nth = 0
  for (const planned of slots) {
    // A slow burn doesn't open on a flash of what's coming.
    const slot: Slot = story === 'heart' && planned.role === 'tease' ? { ...planned, role: 'intro' } : planned
    const last = out[out.length - 1]
    if (last && last.role === slot.role && last.end - last.start < holdFor(story, last)) {
      last.end = slot.end
      last.energy = Math.max(last.energy, slot.energy)
      continue
    }
    const mood = moodOf(story, slot, afterDrop, nth)
    out.push({ ...slot, mood, reason: mood ? `${REASONS[mood]} ${slot.reason}` : slot.reason })
    if (slot.role === 'hero') {
      afterDrop = true
      nth = 0
    } else if (afterDrop) nth++
  }
  return out
}

/** The shortest a slot may be before it runs on over the next cut, in seconds. */
function holdFor(story: StoryId, { mood, role }: Slot): number {
  if (story === 'heart') return LINGER
  return (mood === 'aura' || mood === 'low') && (role === 'flurry' || role === 'ride') ? HOLD : 0
}

const REASONS: Record<Mood, string> = {
  low: 'A low point.',
  calm: 'A quiet moment.',
  aura: 'A held pose.',
  fight: 'In full flow.',
  triumph: 'On top.',
}

/** How a mood plays, where the style's own speed for that part of the arc doesn't suit it. */
export function moodSpeed(slot: Slot): SpeedRamp | null {
  if (slot.role === 'hero' || !slot.mood) return null
  if (slot.mood === 'low') return { kind: 'constant', speed: 0.75 }
  if (slot.mood === 'aura') return { kind: 'constant', speed: 0.7 }
  if (slot.mood === 'triumph' && slot.role !== 'intro') return { kind: 'constant', speed: 0.8 }
  return null
}

/** Dress a shot for its story: where the colour goes, and quieter cameras on quiet moments. */
export function moodFx(fx: ShotFx, story: StoryId, slot: Slot, dropAt: number): ShotFx {
  if (!slot.mood && story !== 'heart') return fx
  const quiet = story === 'heart' || slot.mood === 'low' || slot.mood === 'calm' || slot.mood === 'aura'
  const out: ShotFx = quiet ? { ...fx, pulse: fx.pulse * 0.4, shake: fx.shake * 0.2, rgb: 0, push: Math.max(fx.push, 0.06) } : { ...fx }
  const before = slot.start < dropAt - 0.01
  if (story === 'comeback') out.mono = before && slot.role !== 'tease' ? 0.95 : 0
  if (story === 'downfall') out.mono = before || slot.role === 'hero' ? 0 : 0.95
  if (story === 'heart') Object.assign(out, { mono: 0, strobe: 0 })
  if (story === 'rise') out.mono = before ? Math.max(0, 1 - slot.start / Math.max(1, dropAt)) : 0
  return out
}

/** Seconds of footage that clearly have something, for deciding whether a story can be told. */
const secondsOf = (clips: AssignableClip[], has: (c: AssignableClip, i: number) => boolean) =>
  clips.reduce((sum, c) => {
    const { times } = c.analysis
    const dt = times.length > 1 ? times[1] - times[0] : 0
    return sum + times.filter((_, i) => has(c, i)).length * dt
  }, 0)

/**
 * The story this footage and this part of the song tell best. Only faces say whether someone is beaten
 * or posing, so until they've been found, or when they show neither, it's the highlights.
 */
export function pickStory(song: SongAnalysis, window: SongWindow, clips: AssignableClip[]): StoryId {
  const usable = clips.filter((c) => c.pin !== 'skip' && c.faces)
  if (!usable.length) return 'classic'
  const length = window.end - window.start
  const sad = secondsOf(usable, (c, i) => c.faces!.sad[i] > 0.5 && c.faces!.size[i] > 0.25)
  const happy = secondsOf(usable, (c, i) => c.faces!.happy[i] > 0.5 && c.faces!.size[i] > 0.25)
  const posed = secondsOf(usable, (c, i) => c.faces!.steely[i] > 0.6 && c.faces!.size[i] > 0.35 && c.analysis.motion[i] < 0.35)
  const action = secondsOf(clips, (c, i) => c.analysis.interest[i] > 0.6)
  const drop = song.drops.find((d) => d.time > window.start && d.time < window.end)?.time ?? window.start + length * 0.35
  // Footage about people is told through them. Stares need something to be cut against, or they're a slow burn too.
  if (dramaOf(clips) > 0.5) return posed > sad + happy && action > length * 0.2 ? 'aura' : 'heart'
  const level = (from: number, to: number) => {
    const part = song.envelope.slice(Math.floor(from / song.envelopeRate), Math.max(1, Math.ceil(to / song.envelopeRate)))
    return part.reduce((a, b) => a + b, 0) / Math.max(1, part.length)
  }
  const quietStart = level(window.start, drop) < level(drop, window.end) - 0.12
  if (quietStart && sad > length * 0.08 && (happy > length * 0.05 || action > length * 0.3)) return 'comeback'
  if (posed > length * 0.2 && action > length * 0.2) return 'aura'
  return 'classic'
}

/** What Auto goes with: the story the style is made for, or the one the footage tells best. */
export const autoStory = (style: StylePreset, song: SongAnalysis, window: SongWindow, clips: AssignableClip[]): StoryId =>
  style.story ?? pickStory(song, window, clips)
