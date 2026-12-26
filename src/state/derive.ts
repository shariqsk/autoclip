// What actually gets rendered: the active draft's plan with captions and effect intensity applied,
// the look (style defaults with your overrides), caption options and the audio mix settings.

import type { CaptionOptions } from '../lib/captions/render'
import { getStyle } from '../lib/edit/presets'
import { chooseTransitions } from '../lib/edit/transitions'
import { applyStack, effectLevel } from '../lib/fx/stack'
import type { Look } from '../lib/render/compositor'
import type { EditPlan } from '../lib/types'
import { captionsFor, type CaptionInputs } from './actions'
import type { Settings } from './settings'
import type { Draft } from './store'

export function lookFor(style: Draft['style'], s: Settings): Look {
  const preset = getStyle(style)
  const base = preset.look
  return {
    grade: s.grade === 'style' ? base.grade : s.grade,
    grain: s.grain === 'style' ? base.grain : s.grain,
    vignette: s.vignette === 'style' ? base.vignette : s.vignette,
    // A style's cinema bars belong on a widescreen frame; on a tall one they only eat the picture.
    // Turned on by hand, they're drawn whatever the shape.
    letterbox: s.letterbox === 'style' ? base.letterbox && s.aspect === '16:9' : s.letterbox,
    fit: s.framing === 'style' ? (base.fit ?? 'fill') : s.framing,
    glow: effectLevel(preset, s.effects, 'glow'),
    leaks: effectLevel(preset, s.effects, 'leaks'),
    blur: effectLevel(preset, s.effects, 'blur'),
    tint: s.effectColor,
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
  const { effects, intensity, transitions } = state.settings
  const shots = transitions ? chooseTransitions(d.plan, transitions) : d.plan.shots
  return {
    ...d.plan,
    captions: captionsFor(d, state),
    shots: applyStack(shots, { style: getStyle(d.style), levels: effects, intensity }),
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
