// What the edit has to work with: who's in the footage, and which kinds of shots to use.

import { Section } from '../ui'
import { CastPanel } from './CastPanel'
import { MixPanel } from './MixPanel'

export function FootagePanel() {
  return (
    <>
      <Section title="People">
        <CastPanel />
      </Section>
      <Section title="Kinds of shots">
        <MixPanel />
      </Section>
    </>
  )
}
