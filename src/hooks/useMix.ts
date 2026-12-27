// Re-renders the soundtrack whenever the edit or the sound settings change. Offline rendering of a
// minute of audio takes a fraction of a second, so it's done eagerly and the preview always plays
// exactly what will be exported.

import { useEffect, useMemo, useState } from 'react'
import { DEFAULT_MIX, renderMix } from '../lib/audio/mix'
import { decodeAudioFile } from '../lib/audio/decode'
import type { EditPlan } from '../lib/types'
import { voiceoverAt } from '../state/derive'
import { lineSound } from '../state/lines'
import { voiceKey } from '../state/actions'
import { useApp } from '../state/store'
import { useFootage } from './useFootage'

const clipAudioCache = new Map<string, Promise<AudioBuffer | null>>()

function clipAudio(id: string, file: File): Promise<AudioBuffer | null> {
  let p = clipAudioCache.get(id)
  if (!p) {
    p = decodeAudioFile(file).catch(() => null)
    clipAudioCache.set(id, p)
  }
  return p
}

/** Everything about an edit that can be heard. */
const soundOf = ({ songStart, songEnd, hits, shots, line }: EditPlan) =>
  JSON.stringify([
    songStart,
    songEnd,
    hits.filter((h) => h.kind === 'drop').map((h) => h.time),
    shots.map((s) => [s.clipId, s.start, s.end, s.srcStart, s.speed, s.transition.type, s.fx.flash > 0]),
    line && [line.clipId, line.start, line.end, line.at],
  ])

export function useMix(plan: EditPlan | null): AudioBuffer | null {
  const song = useApp((s) => s.song?.buffer ?? null)
  const settings = useApp((s) => s.settings)
  const voice = useApp((s) => s.voice)
  const footage = useFootage()
  const currentVoiceKey = useApp(voiceKey)
  const [mix, setMix] = useState<AudioBuffer | null>(null)
  const clipSound = settings.clipAudio === 'off' ? null : footage
  const heard = useMemo(() => plan && soundOf(plan), [plan])

  useEffect(() => {
    if (!plan || !song) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const clipBuffers = new Map<string, AudioBuffer>()
      if (clipSound) {
        const used = new Set(plan.shots.map((s) => s.clipId))
        await Promise.all(
          clipSound
            .filter((c) => used.has(c.id) && c.kind === 'video')
            .map(async (c) => {
              const b = await clipAudio(c.id, c.file)
              if (b) clipBuffers.set(c.id, b)
            }),
        )
      }
      const vo = settings.voiceover
      const voiceovers =
        vo.enabled && voice && voice.key === currentVoiceKey
          ? [{ buffer: voice.buffer, at: voiceoverAt(plan, vo.placement, voice.buffer.duration) }]
          : []
      const out = await renderMix(song, plan, {
        ...DEFAULT_MIX,
        musicVolume: settings.musicVolume,
        sfx: settings.sfx,
        sfxVolume: settings.sfxVolume,
        clipAudio: settings.clipAudio,
        clipBuffers,
        voiceovers,
        line: await lineSound(plan),
      })
      if (!cancelled) setMix(out)
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // Rendering takes the machine's time and swapping the soundtrack is audible, so only when it'd differ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    heard,
    song,
    settings.musicVolume,
    settings.sfx,
    settings.sfxVolume,
    settings.clipAudio,
    settings.voiceover,
    voice,
    currentVoiceKey,
    clipSound,
  ])

  return plan && song ? mix : null
}
