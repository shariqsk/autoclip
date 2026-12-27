// Adding, removing and mixing effects and transitions. None of this re-cuts the edit: it changes how the
// cut is dressed, so everything here shows at once.

import { getStyle, type StylePreset } from '../lib/edit/presets'
import { styleTransitions } from '../lib/edit/transitions'
import type { EffectId } from '../lib/fx/catalog'
import { effectLevel, ownLevel, packFor, type Dress, type PackChoice } from '../lib/fx/stack'
import type { TransitionType } from '../lib/types'
import { recut } from './actions'
import { renderPlan } from './derive'
import { playhead } from './playhead'
import { activeDraft, getState, toast, updateSettings } from './store'

/** How strong an effect comes in when the style doesn't already say. */
const ADDED = 0.8

export function setEffect(id: EffectId, level: number) {
  updateSettings((s) => ({ effects: { ...s.effects, [id]: level } }))
}

/** Put an effect on, or take it off. Back on, one the look has returns at the look's strength. */
export function toggleEffect(dress: Dress, id: EffectId) {
  const on = effectLevel(dress, id) > 0
  setEffect(id, on ? 0 : ownLevel(dress, id) || ADDED)
  if (!on) showOff(id)
}

/** Dress the edit in a pack: its effects, its colour and its transitions, in place of your changes. */
export function choosePack(pack: PackChoice) {
  updateSettings({ pack, effects: {}, transitions: null, effectColor: null, grade: 'style', grain: 'style', vignette: 'style' })
  showOff()
}

/** The transitions the edit uses when you haven't picked any. */
export const ownTransitions = (dress: Dress) => (dress.pack === 'style' ? styleTransitions(dress.style) : packFor(dress).transitions)

/** While paused, jump to where this effect happens, or to the first one there is. */
function showOff(id?: EffectId) {
  const draft = activeDraft()
  if (playhead.playing || !draft) return
  const { shots } = renderPlan(draft, getState())
  const shows = shots.find((s) => s.cue && (!id || (s.cue.ids as EffectId[]).includes(id)))
  const drop = shots.find((s) => s.phase === 'hero')
  if (shows?.cue) playhead.seek(Math.min(shows.cue.at + 0.5, shows.end - 0.05))
  else if (drop) playhead.seek(drop.start + 0.2)
}

export function toggleTransition(dress: Dress, type: TransitionType) {
  const pool = getState().settings.transitions ?? ownTransitions(dress)
  updateSettings({ transitions: pool.includes(type) ? pool.filter((t) => t !== type) : [...pool, type] })
}

/** Choose a style, with its own story, pace, effects and transitions: that's what you're choosing. */
export function pickStyle(id: StylePreset['id']) {
  const { effects, transitions, pack, story, pace } = getState().settings
  updateSettings({ style: id, pack: 'style', effects: {}, transitions: null, story: 'auto', pace: 'style' })
  if (Object.keys(effects).length || transitions || pack !== 'style' || story !== 'auto' || pace !== 'style')
    toast(`${getStyle(id).name} brought its own look and pace.`, 'info', {
      label: 'Keep mine',
      run: () => {
        updateSettings({ effects, transitions, pack, story, pace })
        recut()
      },
    })
}
