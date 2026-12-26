// Adding, removing and mixing effects and transitions. None of this re-cuts the edit: it changes how the
// cut is dressed, so everything here shows at once.

import { getStyle, type StylePreset } from '../lib/edit/presets'
import { styleTransitions } from '../lib/edit/transitions'
import { EFFECT_PACKS, packLevels, type EffectId } from '../lib/fx/catalog'
import { effectLevel, styleLevel } from '../lib/fx/stack'
import type { TransitionType } from '../lib/types'
import { playhead } from './playhead'
import { activeDraft, getState, toast, updateSettings } from './store'

/** How strong an effect comes in when the style doesn't already say. */
const ADDED = 0.8

export function setEffect(id: EffectId, level: number) {
  updateSettings((s) => ({ effects: { ...s.effects, [id]: level } }))
}

/** Put an effect on, or take it off. Back on, a style's own effect returns at the style's strength. */
export function toggleEffect(style: StylePreset, id: EffectId) {
  const { effects } = getState().settings
  const on = effectLevel(style, effects, id) > 0
  setEffect(id, on ? 0 : styleLevel(style, id) || ADDED)
  if (!on) showOff()
}

export function choosePack(id: string) {
  const pack = EFFECT_PACKS.find((p) => p.id === id)
  if (!pack) return
  updateSettings({ effects: packLevels(pack) })
  showOff()
}

/** While paused, jump to the drop, where most effects are. */
function showOff() {
  if (playhead.playing) return
  const drop = activeDraft()?.plan.shots.find((s) => s.phase === 'hero')
  if (drop) playhead.seek(drop.start + 0.2)
}

export function toggleTransition(style: StylePreset, type: TransitionType) {
  const pool = getState().settings.transitions ?? styleTransitions(style)
  updateSettings({ transitions: pool.includes(type) ? pool.filter((t) => t !== type) : [...pool, type] })
}

/** Choose a style, with its own effects and transitions: that's most of what you're choosing. */
export function pickStyle(id: StylePreset['id']) {
  const { effects, transitions } = getState().settings
  updateSettings({ style: id, effects: {}, transitions: null })
  if (Object.keys(effects).length || transitions)
    toast(`${getStyle(id).name} brought its own effects.`, 'info', {
      label: 'Keep mine',
      run: () => updateSettings({ effects, transitions }),
    })
}
