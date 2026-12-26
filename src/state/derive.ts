// What actually gets rendered: the active draft's plan with captions and effect intensity applied,
// the look (style defaults with your overrides), caption options and the audio mix settings.

import type { CaptionOptions } from '../lib/captions/render'
import { getStyle, type StylePreset } from '../lib/edit/presets'
import { chooseTransitions } from '../lib/edit/transitions'
import { applyStack, effectLevel, packFor, type Dress } from '../lib/fx/stack'
import type { Look } from '../lib/render/compositor'
import type { EditPlan } from '../lib/types'
import { captionsFor, type CaptionInputs } from './actions'
import type { Settings } from './settings'
import type { Draft } from './store'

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

export function renderPlan(d: Draft, state: CaptionInputs): EditPlan {
  const { intensity, transitions, pack } = state.settings
  const dress = dressOf(d.style, state.settings)
  const pool = transitions ?? (pack === 'style' ? null : packFor(dress).transitions)
  const shots = pool ? chooseTransitions(d.plan, pool) : d.plan.shots
  return {
    ...d.plan,
    captions: captionsFor(d, state),
    shots: applyStack(shots, { ...dress, intensity }),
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
