import { recut } from '../../state/actions'
import { scanNewClips } from '../../state/people'
import { ASPECTS, LENGTHS } from '../../state/settings'
import { getStyle } from '../../lib/edit/presets'
import { activeDraft, setState, updateSettings, useApp } from '../../state/store'
import { Seg } from '../ui'

export function FormatPanel() {
  const s = useApp((st) => st.settings)
  const styleId = useApp((st) => activeDraft(st)?.style ?? st.settings.style)
  const styleFit = getStyle(styleId).look.fit ?? 'fill'
  const fit = s.framing === 'style' ? styleFit : s.framing
  return (
    <>
      <div className="segs">
        {ASPECTS.map((a) => {
          const k = 22 / Math.max(a.w, a.h)
          return (
            <button
              key={a.id}
              className="opt h-16 flex-col gap-1.5"
              data-on={s.aspect === a.id}
              onClick={() => {
                updateSettings({ aspect: a.id })
                scanNewClips()
              }}
              title={`${a.label}: ${a.note}`}
            >
              <span className="border-[1.5px] border-current" style={{ width: a.w * k, height: a.h * k }} />
              {a.id}
            </button>
          )
        })}
      </div>
      <p className="tag -mt-1.5">{ASPECTS.find((a) => a.id === s.aspect)!.note}</p>

      <div className="space-y-1.5">
        <div className="tag">Length</div>
        <Seg
          value={s.length}
          onChange={(length) => {
            updateSettings({ length })
            setState({ windowOverride: null })
            recut()
          }}
          options={LENGTHS.map((l) => ({ value: l.value, label: l.value === 'full' ? 'Full' : l.label }))}
        />
      </div>

      <div className="space-y-1.5">
        <div className="tag">Framing</div>
        <Seg
          value={fit}
          onChange={(f) => updateSettings({ framing: f === styleFit ? 'style' : f })}
          options={[
            { value: 'fill', label: 'Crop to fill', title: 'Fill the frame, following the people and the action' },
            { value: 'blur', label: 'Blurred', title: 'The whole shot over a blurred copy of itself' },
            { value: 'bars', label: 'Black bars', title: 'The whole shot on black, nothing cropped' },
            { value: 'page', label: 'On white', title: 'The whole shot on a white page, each one its own size' },
          ]}
        />
      </div>
    </>
  )
}
