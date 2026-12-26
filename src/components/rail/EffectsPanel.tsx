// Every effect and transition, sampled on your own footage: start from a pack, then tap to add or
// remove. Nothing here moves a cut, so it all shows straight away.

import { useMemo } from 'react'
import { useSwatches } from '../../hooks/useSwatches'
import { getStyle, TRANSITION_NAMES, type StylePreset } from '../../lib/edit/presets'
import { PICKABLE, styleTransitions } from '../../lib/edit/transitions'
import { EFFECT_COLORS, EFFECT_GROUPS, EFFECT_IDS, EFFECT_PACKS, EFFECTS, packOf, type EffectId } from '../../lib/fx/catalog'
import { effectLevel } from '../../lib/fx/stack'
import type { SwatchPainter } from '../../lib/fx/swatches'
import type { TransitionType } from '../../lib/types'
import { choosePack, setEffect, toggleEffect, toggleTransition } from '../../state/effects'
import { activeDraft, updateSettings, useApp } from '../../state/store'
import { cx } from '../format'
import { Section, Seg, Slider } from '../ui'
import { SwatchTile } from './SwatchTile'

function EffectTile({ id, style, painter }: { id: EffectId; style: StylePreset; painter: SwatchPainter | null }) {
  const level = useApp((s) => effectLevel(style, s.settings.effects, id))
  const tint = useApp((s) => s.settings.effectColor)
  const paint = useMemo(
    () => painter && ((ctx: CanvasRenderingContext2D, t?: number) => painter.effect(id, tint, ctx, t)),
    [painter, id, tint],
  )
  return (
    <SwatchTile
      name={EFFECTS[id].name}
      note={EFFECTS[id].note}
      on={level > 0}
      onToggle={() => toggleEffect(style, id)}
      paint={paint}
      amount={{ value: level, onChange: (v) => setEffect(id, v) }}
    />
  )
}

/** A sample transition runs this long, then holds the new picture before going round again. */
const RUN = 0.8
const REST = 0.5

function TransitionTile({ type, style, painter }: { type: TransitionType; style: StylePreset; painter: SwatchPainter | null }) {
  const on = useApp((s) => (s.settings.transitions ?? styleTransitions(style)).includes(type))
  const paint = useMemo(
    () =>
      painter &&
      ((ctx: CanvasRenderingContext2D, t?: number) =>
        painter.transition(type, ctx, t === undefined ? undefined : Math.min(1, (t % (RUN + REST)) / RUN))),
    [painter, type],
  )
  const name = TRANSITION_NAMES[type]
  return <SwatchTile name={name} note={name} on={on} onToggle={() => toggleTransition(style, type)} paint={paint} />
}

function Colours() {
  const colour = useApp((s) => s.settings.effectColor)
  return (
    <div className="space-y-1.5">
      <div className="tag">Effect colour</div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button className="opt" data-on={colour === null} onClick={() => updateSettings({ effectColor: null })}>
          Natural
        </button>
        {EFFECT_COLORS.map((c) => (
          <button
            key={c}
            className="fx-colour"
            data-on={colour === c}
            style={{ background: c }}
            aria-label={`Effect colour ${c}`}
            aria-pressed={colour === c}
            onClick={() => updateSettings({ effectColor: c })}
          />
        ))}
        <label className="fx-colour fx-colour-any" data-on={!!colour && !EFFECT_COLORS.includes(colour)} title="Any colour">
          <input
            type="color"
            className="sr-only"
            value={colour ?? '#ffffff'}
            aria-label="Any effect colour"
            onChange={(e) => updateSettings({ effectColor: e.target.value })}
          />
        </label>
      </div>
    </div>
  )
}

function Transitions({ style, painter }: { style: StylePreset; painter: SwatchPainter | null }) {
  const pool = useApp((s) => s.settings.transitions)
  const mode = pool === null ? 'style' : pool.length ? 'mine' : 'cuts'
  return (
    <Section title="Transitions" note="Pick as many as you like: the edit mixes them where the music leaves room.">
      <Seg
        value={mode}
        onChange={(m) => updateSettings({ transitions: m === 'style' ? null : m === 'cuts' ? [] : (pool ?? styleTransitions(style)) })}
        options={[
          { value: 'style', label: 'Style', title: `What ${style.name} uses` },
          { value: 'mine', label: 'Mine', title: 'Only the ones ticked below' },
          { value: 'cuts', label: 'Hard cuts', title: 'No transitions at all' },
        ]}
      />
      <div className="swatches">
        {PICKABLE.map((t) => (
          <TransitionTile key={t} type={t} style={style} painter={painter} />
        ))}
      </div>
    </Section>
  )
}

export function EffectsPanel() {
  const styleId = useApp((s) => activeDraft(s)?.style ?? s.settings.style)
  const style = getStyle(styleId)
  const levels = useApp((s) => s.settings.effects)
  const intensity = useApp((s) => s.settings.intensity)
  const painter = useSwatches()
  const pack = packOf(levels)
  const count = EFFECT_IDS.filter((id) => effectLevel(style, levels, id) > 0).length

  return (
    <>
      <Section title="Packs" aside={<span className="tag">{count ? `${count} on` : 'None on'}</span>}>
        <div className="grid grid-cols-2 gap-1.5">
          {EFFECT_PACKS.map((p) => (
            <button
              key={p.id}
              className={cx('mix-preset px-2.5 py-2 text-left', pack?.id === p.id && 'mix-preset-on')}
              aria-pressed={pack?.id === p.id}
              onClick={() => choosePack(p.id)}
            >
              <span className="block text-[0.78rem] font-semibold">{p.id === 'style' ? style.name : p.name}</span>
              <span className="block text-[0.66rem] leading-tight opacity-70">{p.note}</span>
            </button>
          ))}
        </div>
        <Slider
          label="Strength"
          hint="Turns every effect up or down together"
          value={intensity}
          min={0}
          max={1.6}
          onChange={(v) => updateSettings({ intensity: v })}
          format={(v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`)}
        />
        <Colours />
      </Section>
      {EFFECT_GROUPS.map((g) => (
        <Section key={g.id} title={g.name} note={g.note}>
          <div className="swatches">
            {EFFECT_IDS.filter((id) => EFFECTS[id].group === g.id).map((id) => (
              <EffectTile key={id} id={id} style={style} painter={painter} />
            ))}
          </div>
        </Section>
      ))}
      <Transitions style={style} painter={painter} />
    </>
  )
}
