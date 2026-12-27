// What actually gets rendered: the active draft's plan with captions and effect intensity applied,
// the look (style defaults with your overrides), caption options and the audio mix settings.

import type { CaptionOptions } from '../lib/captions/render'
import { getStyle, type StylePreset } from '../lib/edit/presets'
import { insideScene, roomForTransitions } from '../lib/edit/scenes'
import { chooseTransitions, styleTransitions } from '../lib/edit/transitions'
import { applyStack, effectLevel, packFor, type Dress } from '../lib/fx/stack'
import { readShot, UNREAD, type ShotRead } from '../lib/fx/moments'
import type { Look } from '../lib/render/compositor'
import type { EditPlan, Shot } from '../lib/types'
import { captionsFor, type CaptionInputs } from './actions'
import { clipContent } from './content'
import { clipFaceMoods } from './people'
import type { Settings } from './settings'
import type { AppState, Draft } from './store'

export const dressOf = (style: Draft['style'], s: Settings): Dress => ({ style: getStyle(style), pack: s.pack, levels: s.effects })

/** The colour and texture before your own changes: a pack you've picked brings its own, otherwise it's the style's. */
export function baseLook(style: Draft['style'], s: Settings): StylePreset['look'] {
  const dress = dressOf(style, s)
  return s.pack === 'style' ? dress.style.look : { ...dress.style.look, ...packFor(dress).look }
}

export function lookFor(style: Draft['style'], s: Settings): Look {
  const dress = dressOf(style, s)
  const base = baseLook(style, s)
  return {
    grade: s.grade === 'style' ? base.grade : s.grade,
    grain: s.grain === 'style' ? base.grain : s.grain,
    vignette: s.vignette === 'style' ? base.vignette : s.vignette,
    // A style's cinema bars belong on a widescreen frame; on a tall one they only eat the picture.
    // Turned on by hand, they're drawn whatever the shape.
    letterbox: s.letterbox === 'style' ? base.letterbox && s.aspect === '16:9' : s.letterbox,
    fit: s.framing === 'style' ? (base.fit ?? 'fill') : s.framing,
    glow: effectLevel(dress, 'glow'),
    leaks: effectLevel(dress, 'leaks'),
    blur: effectLevel(dress, 'blur'),
    tint: s.effectColor ?? packFor(dress).tint ?? null,
  }
}

export function captionOptionsFor(style: Draft['style'], s: Settings): CaptionOptions {
  const c = s.captions
  return {
    style: c.style === 'style' ? getStyle(style).captions : c.style,
    position: c.position,
    scale: c.scale,
    accent: c.accent,
    handle: s.handle.trim(),
    titleLook: c.titleLook === 'style' ? (getStyle(style).title ?? 'slam') : c.titleLook,
    titleBehind: c.titleBehind === 'style' ? !!getStyle(style).titleBehind : c.titleBehind,
  }
}

/** What's in the footage, as far as it has been looked at. */
export type FootageInputs = Pick<AppState, 'clips' | 'faces' | 'content' | 'people'>

/** What each shot shows, for deciding what suits it. */
function readShots(shots: Shot[], { clips, ...known }: FootageInputs): ShotRead[] {
  const footage = new Map(
    clips.flatMap(({ id, kind, analysis }) => {
      if (!analysis || !shots.some((s) => s.clipId === id)) return []
      const clip = { id, analysis }
      return [
        [
          id,
          { kind, analysis, searched: !!known.faces[id], faces: clipFaceMoods(clip, known), content: clipContent(clip, known) },
        ] as const,
      ]
    }),
  )
  return shots.map((shot) => {
    const clip = footage.get(shot.clipId)
    return clip ? readShot(shot, clip) : UNREAD
  })
}

/** The shots, each kept inside one scene of its clip, with footage to play through the transitions either side. */
function inScenes(shots: Shot[], clips: FootageInputs['clips'], speaker?: string): Shot[] {
  const byId = new Map(clips.map((c) => [c.id, c]))
  const placed = shots.map((shot) => {
    const clip = byId.get(shot.clipId)
    return clip?.kind === 'video' && clip.analysis ? insideScene(shot, clip.analysis) : shot
  })
  // Someone saying a line stays in step with the words.
  return roomForTransitions(placed, (s) => !!s.locked || s.clipId === speaker)
}

export function renderPlan(d: Draft, state: CaptionInputs & FootageInputs): EditPlan {
  const { intensity, transitions, pack } = state.settings
  const dress = dressOf(d.style, state.settings)
  const reads = readShots(d.plan.shots, state)
  const pool = transitions ?? (pack === 'style' ? styleTransitions(dress.style) : packFor(dress).transitions)
  const shots = chooseTransitions(d.plan, { pool, reads, picked: !!transitions, planned: !transitions && pack === 'style' })
  return {
    ...d.plan,
    captions: captionsFor(d, state),
    shots: inScenes(applyStack(shots, { ...dress, intensity, hits: d.plan.hits, reads }), state.clips, d.plan.line?.clipId),
  }
}

/** When the voiceover plays, in edit seconds. "Drop" lines finish right as the first drop lands. */
export function voiceoverAt(plan: EditPlan, placement: 'intro' | 'drop', duration: number): number {
  if (placement === 'drop') {
    const drop = plan.hits.find((h) => h.kind === 'drop')
    if (drop) return Math.max(0.1, drop.time - duration - 0.08)
  }
  return 0.2
}
