// What the edit is about and how it moves: the story it tells, then how often and where it cuts.

import { getStyle } from '../../lib/edit/presets'
import { getStory, STORIES, type StoryChoice } from '../../lib/edit/story'
import { recut } from '../../state/actions'
import { findPeopleInFootage, unscannedClips } from '../../state/people'
import { usePlayhead } from '../../state/playhead'
import { activeDraft, updateSettings, useApp } from '../../state/store'
import { Progress, Section, Seg, Slider, Toggle } from '../ui'

function StoryCard({ on, name, note, beats, onPick }: { on: boolean; name: string; note: string; beats?: string[]; onPick: () => void }) {
  return (
    <button className="story-card" role="radio" aria-checked={on} data-on={on} onClick={onPick}>
      <span className="story-name">{name}</span>
      <span className="story-note">{note}</span>
      {beats && (
        <span className="story-beats">
          {beats.map((b) => (
            <span key={b}>{b}</span>
          ))}
        </span>
      )}
    </button>
  )
}

/** Stories are told with faces, so say when they're still being found or haven't been looked for. */
function FacesNote() {
  const scan = useApp((s) => s.peopleScan)
  const { playing } = usePlayhead(1)
  const unscanned = useApp((s) => unscannedClips(s).length)
  if (scan)
    return (
      <div className="space-y-1.5">
        <Progress value={scan.fraction} />
        <p className="tag truncate">
          {playing ? 'Waiting for you to pause to read the faces' : `Reading faces in ${scan.clip}, to know who's down and who's winning`}
        </p>
      </div>
    )
  if (!unscanned) return null
  return (
    <button className="btn w-full" onClick={() => void findPeopleInFootage()}>
      Read the faces in {unscanned} clip{unscanned === 1 ? '' : 's'}
    </button>
  )
}

export function StoryPanel() {
  const s = useApp((st) => st.settings)
  const told = useApp((st) => activeDraft(st)?.plan.story)
  const styleId = useApp((st) => activeDraft(st)?.style ?? st.settings.style)
  const styleCollage = !!getStyle(styleId).collage
  const collage = s.collage === 'style' ? styleCollage : s.collage
  const ordered = told === undefined || told === 'classic'

  const tell = (story: StoryChoice) => {
    if (story === s.story) return
    updateSettings({ story })
    recut()
    if (story !== 'classic') void findPeopleInFootage({ quiet: true })
  }

  return (
    <>
      <Section title="Story" note="Moods come from faces and movement, and turn where the song does.">
        <div className="space-y-1.5" role="radiogroup" aria-label="Story">
          <StoryCard
            on={s.story === 'auto'}
            name="Auto"
            note={
              s.story === 'auto' && told
                ? `Went with ${getStory(told).name.replace(/^The /, 'the ')}`
                : 'Whichever your footage and song tell best'
            }
            onPick={() => tell('auto')}
          />
          {STORIES.map((story) => (
            <StoryCard
              key={story.id}
              on={s.story === story.id}
              name={story.name}
              note={story.note}
              beats={story.beats}
              onPick={() => tell(story.id)}
            />
          ))}
        </div>
        {s.story !== 'classic' && <FacesNote />}
      </Section>

      <Section title="Cutting">
        {ordered && (
          <div className="space-y-1.5">
            <div className="tag">Flow</div>
            <Seg
              value={s.flow}
              onChange={(flow) => {
                updateSettings({ flow })
                recut()
              }}
              options={[
                {
                  value: 'story',
                  label: 'Start to end',
                  title: 'Move through your footage in order, clip by clip, from its start to its end',
                },
                { value: 'peaks', label: 'Best on the hits', title: 'Put the strongest moments wherever the music hits hardest' },
              ]}
            />
          </div>
        )}

        <div className="space-y-1.5">
          <div className="tag">Pace</div>
          <Seg
            value={s.pace}
            onChange={(pace) => {
              updateSettings({ pace })
              recut()
            }}
            options={[
              { value: 'slow', label: 'Slower', title: 'Hold every shot about twice as long' },
              { value: 'style', label: 'Style', title: "The style's own pace" },
              { value: 'fast', label: 'Faster', title: 'Cut about twice as often, down to the shortest shot the style allows' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <div className="tag">Slow motion</div>
          <Seg
            value={s.slowMotion}
            onChange={(slowMotion) => {
              updateSettings({ slowMotion })
              recut()
            }}
            options={[
              { value: 'off', label: 'Off', title: 'Everything plays at its own speed' },
              { value: 'drop', label: 'On the drop', title: 'One slow moment, on the biggest hit, when there is movement worth seeing' },
              { value: 'style', label: 'More', title: 'Wherever the style likes it: intros, poses and endings too' },
            ]}
          />
        </div>

        <Toggle
          label="Cut on hits"
          hint="Strums, stabs and fills get their own cuts, not just the beat"
          checked={s.hitCuts}
          onChange={(hitCuts) => {
            updateSettings({ hitCuts })
            recut()
          }}
        />
        <Toggle
          label="Collage intro"
          hint="The first shots arrive in picture-in-picture panels over each other"
          checked={collage}
          onChange={(on) => {
            updateSettings({ collage: on === styleCollage ? 'style' : on })
            recut()
          }}
        />
        <Slider
          label="Remix variety"
          hint="How different each remix is from the last"
          value={s.variety}
          onChange={(variety) => updateSettings({ variety })}
          format={(v) => (v < 0.3 ? 'Subtle' : v < 0.7 ? 'Balanced' : 'Wild')}
        />
      </Section>
    </>
  )
}
