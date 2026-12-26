// A tile you tap to turn an effect or transition on: a sample drawn on your own footage that plays while
// you point at it, and, for effects that are on, how much of it to use.

import { Check } from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'
import { SWATCH_SIZE } from '../../lib/fx/swatches'
import { cx } from '../format'

interface Props {
  name: string
  note: string
  on: boolean
  onToggle: () => void
  /** Draw the still (no time) or the sample `t` seconds after it started playing. Null until it can. */
  paint: ((ctx: CanvasRenderingContext2D, t?: number) => void) | null
  amount?: { value: number; onChange: (v: number) => void }
}

export function SwatchTile({ name, note, on, onToggle, paint, amount }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef(0)

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const ctx = canvas.current?.getContext('2d')
    if (ctx) paint?.(ctx)
  }, [paint])

  useEffect(() => {
    stop()
    return () => cancelAnimationFrame(frame.current)
  }, [stop])

  const play = () => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !paint || frame.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const started = performance.now()
    const tick = () => {
      paint(ctx, (performance.now() - started) / 1000)
      frame.current = requestAnimationFrame(tick)
    }
    tick()
  }

  return (
    <div className="swatch" data-on={on}>
      <button className="swatch-pick" aria-pressed={on} title={note} onClick={onToggle} onPointerEnter={play} onPointerLeave={stop}>
        <canvas ref={canvas} width={SWATCH_SIZE.width} height={SWATCH_SIZE.height} className="swatch-picture" aria-hidden="true" />
        {on && (
          <span className="swatch-check">
            <Check className="size-3" strokeWidth={3} />
          </span>
        )}
        <span className="swatch-name">{name}</span>
      </button>
      {amount && (
        <input
          type="range"
          className={cx('slider swatch-amount', !on && 'invisible')}
          aria-label={`${name} amount`}
          tabIndex={on ? 0 : -1}
          min={0.05}
          max={1}
          step={0.01}
          value={amount.value}
          style={{ ['--fill' as string]: `${((amount.value - 0.05) / 0.95) * 100}%` }}
          onChange={(e) => amount.onChange(parseFloat(e.target.value))}
        />
      )}
    </div>
  )
}
