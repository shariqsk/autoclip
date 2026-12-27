// The sound of one part of a clip, decoded without reading the rest of the file: an hour-long episode
// is only ever listened to where it matters.

import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from 'mediabunny'

/** Null when the clip has no sound, or none that can be decoded. */
export async function clipSound(file: Blob, from: number, to: number): Promise<AudioBuffer | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) return null
    const length = Math.ceil((to - from) * track.sampleRate)
    const out = new AudioBuffer({ length, numberOfChannels: Math.min(2, track.numberOfChannels), sampleRate: track.sampleRate })
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(from, to)) {
      const at = Math.round((timestamp - from) * track.sampleRate)
      const skip = Math.max(0, -at)
      if (skip >= buffer.length || at >= length) continue
      for (let c = 0; c < out.numberOfChannels; c++) out.copyToChannel(buffer.getChannelData(c).subarray(skip), c, Math.max(0, at))
    }
    return out
  } finally {
    input.dispose()
  }
}
