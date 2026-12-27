<div align="center">

<img src="docs/logo.png" width="96" alt="AutoClip logo" />

# AutoClip

**Drop a song. Drop the tape. Get the cut.**

[![CI](https://github.com/shariqsk/autoclip/actions/workflows/ci.yml/badge.svg)](https://github.com/shariqsk/autoclip/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/shariqsk/autoclip?label=download&color=ff2a14)](https://github.com/shariqsk/autoclip/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-0a0a0a.svg)](LICENSE)

[**Download**](#download) · [**Open it in your browser**](https://shariqsk.github.io/autoclip/) · [How it cuts](#how-it-cuts) · [Features](#features) · [Run from source](#run-from-source)

</div>

AutoClip is an auto editor for beat-synced edits. Give it a song and a pile of clips (a show, a film, a game, a fight, a trip, photos of friends, anything) and it hears the tempo, the build and the drop, watches every second of your footage for the moments that hit, and cuts an edit on its own: a slowed black-and-white intro, a build that tightens into the drop, the biggest moment landing exactly on it, and the action cut on the strongest beats after. Everything runs on your device, including the AI. Nothing is uploaded.

![AutoClip in the Deck layout: the edit plays on a sampler-style screen, styles and settings sit behind a row of function buttons, takes are pads, and the tape along the bottom shows the arc over the song and the shots](docs/deck.jpg)

<p align="center"><img src="docs/flyer.jpg" width="49%" alt="The Flyer layout: chrome type, sticker panels and polaroid takes" /> <img src="docs/glass.jpg" width="49%" alt="The Glass layout: frosted panels floating over the edit" /></p>

## Download

| Platform                  | Download                                                                                                                                                                                                          | Notes                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **Windows** 10/11         | [**AutoClip-Setup.exe**](https://github.com/shariqsk/autoclip/releases/latest/download/AutoClip-Setup.exe)                                                                                                        | 64-bit installer                                |
| **macOS** (Apple silicon) | [**AutoClip-mac-arm64.dmg**](https://github.com/shariqsk/autoclip/releases/latest/download/AutoClip-mac-arm64.dmg)                                                                                                | M1 and newer                                    |
| **macOS** (Intel)         | [**AutoClip-mac-x64.dmg**](https://github.com/shariqsk/autoclip/releases/latest/download/AutoClip-mac-x64.dmg)                                                                                                    |                                                 |
| **Linux**                 | [**AppImage**](https://github.com/shariqsk/autoclip/releases/latest/download/AutoClip-linux-x86_64.AppImage) · [**.deb**](https://github.com/shariqsk/autoclip/releases/latest/download/AutoClip-linux-amd64.deb) | x64                                             |
| **Web**                   | [**shariqsk.github.io/autoclip**](https://shariqsk.github.io/autoclip/)                                                                                                                                           | Nothing to install. Chrome or Edge recommended. |

<details>
<summary><b>First launch: "unidentified developer" / SmartScreen warnings</b></summary>

The apps aren't code-signed yet, so your OS will ask before opening them the first time:

- **Windows:** on the blue SmartScreen screen, click **More info → Run anyway**.
- **macOS:** right-click the app in Applications and choose **Open**, then **Open** again. If macOS says the app is damaged, run `xattr -cr /Applications/AutoClip.app` in Terminal.
- **Linux (AppImage):** `chmod +x AutoClip-linux-x86_64.AppImage`, then run it.

</details>

---

## How it cuts

Most auto-editors drop a cut on every beat and call it synced. That reads as random. AutoClip plans the edit the way people cut them by hand, as an arc:

|     | Part          | What happens                                                                                                                                 |
| --- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | **Cold open** | A split second of the action, so nobody scrolls past.                                                                                        |
| 02  | **Intro**     | Long holds on bar lines, slowed and (in Aura) in black and white. Steady, crisp shots: the walkout, the stare, the crowd.                    |
| 03  | **Build**     | The bars before the drop cut faster and faster, down to half-beats, with the picture flickering in time with the track.                      |
| 04  | **Drop**      | The single best moment in all your footage lands exactly on it: colour slams back in, the frame freezes on the impact, a nameplate wipes in. |
| 05  | **Flurry**    | The action after the drop, cut on the strongest beats rather than a fixed count, each shot lined up so its action lands on its accent.       |
| 06  | **Outro**     | One last held shot, slowed, fading to black.                                                                                                 |

That's the classic shape. A pack can have its own: one clip on repeat and then a slideshow, a whole play in one take and then its replays, or a scene cut around what someone says in it.

The tape along the bottom of the app draws this arc over the song's waveform and the shots, so you can see exactly why each cut is where it is.

## Features

**Hearing the song**

- **Tempo and beats:** autocorrelation with harmonic summing, a constant-tempo grid fit for music played to a click (most edit music), dynamic-programming beat tracking for music that isn't, and an off-beat correction. Bar lines are found in 4/4 and 3/4, from the harmony, the bass and the backbeat. Tested on house, phonk, drill, drum and bass, hardstyle, a waltz, live rock with a drifting drummer, orchestral build-ups and more.
- **Sections and drops:** bar-level timbre and harmony features feed a novelty curve; sections are rated by loudness and bass weight, and each drop is landed on the downbeat with the biggest jump. Songs with no clear drop use their biggest lift.
- **The right 15, 30, 45 or 60 seconds:** short edits open a few bars before the biggest drop and end on a bar line. Drag the box on the waveform to cut a different part, or mark the drop yourself (**Drop is here** on the tape) when the detection's wrong.

**Watching the footage**

- Every clip is decoded a few frames a second with WebCodecs and scored for motion, sudden impact, sharpness, brightness and the loudness of its own soundtrack (crowd roars and commentators count).
- **Footage that's already edited:** cuts, dissolves and whips inside your clips are found to the frame, and every shot and transition stays inside one scene.
- **No waiting around:** a first cut appears after a quick glance at your footage, and gets better once everything has been watched. Reading clips and finding faces step aside while you play the edit, so playback stays smooth.
- **Long videos:** an hour of fights or a whole game works like any other clip. AutoClip skims all of it first (how much the picture changes, read from the file without decoding it, and where the crowd gets loud), then watches only the best five minutes or so closely. Every pick, face and shot type comes from those parts, with a few quiet stretches kept for the intro.
- Clips that are already edits are split into scenes; flashes on a punch aren't mistaken for cuts.
- The point of action is tracked through each clip, so vertical edits reframe to follow it.
- Mark a clip as **Hero** to save it for the drop, or **Bench** it.

**Thirteen packs, by the kind of edit**

A pack is a way of making an edit, not a filter: it decides the shape, the pace, what a good shot is and how it all looks. The song and the footage decide the rest, so the same pack comes out different every time. The **Packs** tab says which ones suit the footage you've added.

| Pack                   | For                                             | What it does                                                                                      |
| ---------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| _Sports and action_    |                                                 |                                                                                                   |
| **Aura**               | Highlight reels, tributes, anything with a peak | A black-and-white intro, then colour slams in on the big moment                                   |
| **Rush**               | Highlight mixtapes, anything fast               | Rapid cuts, motion blur and big stacked lyrics                                                    |
| **Velocity**           | Skate, dance, cars, anything with motion        | Speed ramps that slow on the hit and rip back up                                                  |
| **Matchday**           | Goals, dunks, one great play                    | The whole play in one take, then every angle of it, opening out of the floodlights                |
| _Film and TV_          |                                                 |                                                                                                   |
| **Quiet**              | Characters, couples, goodbyes                   | Long looks and hard cuts in warm light, with nothing in the way                                   |
| **Monologue**          | Speeches, quotes, the scene everyone remembers  | A line from a scene leads: the speaker in sync, cutaways between, their words on screen           |
| **Cinematic**          | Trailers, retirement tributes, travel films     | Letterbox, slow pushes and a hero shot that breathes                                              |
| **Spotlight**          | Intros, walkouts, one person in the spotlight   | Dark and washed out, the whole shot on black, the name behind them                                |
| _Friends and memories_ |                                                 |                                                                                                   |
| **On repeat**          | Casts, friends, photos and clips mixed together | One clip on a loop, then a slideshow on a white page: a run of stills on the beat, one that moves |
| **Smooth**             | Travel, vlogs, day-in-the-life, product reels   | Opens on a collage, then whip pans and an easy rhythm                                             |
| **Throwback**          | Recaps, old footage, birthdays                  | Film grain, warm fades, memories cut slow                                                         |
| _Led by the song_      |                                                 |                                                                                                   |
| **Phonk**              | Aggressive edits, cars, gym                     | Cowbell cuts and hard hits: near black, then crows on the drop                                    |
| **Lyric**              | Song edits, tributes, emotional moments         | Light leaks, glow and the lyrics written in, word by word                                         |

**Knows what it's watching.** In a match, the best moments are where the most happens. In a film or a show they're on people's faces, and the busiest second is usually someone walking past the camera. AutoClip works out which it's been given and picks moments to match.

**A line from a scene.** Whisper listens to your footage on your device and writes down what's said. Tap a sentence in the **Sound** tab and the edit is cut to it: the music ducks, whoever is talking is on screen in sync, cutaways fill the gaps, and it finishes as the drop lands.

**Stories.** An edit can be about something. Pick one in the **Story** tab, or leave it on **Auto** and AutoClip goes with the one the pack is made for, or the one your footage and song tell best:

- **Highlights:** the build, the biggest moment, then non-stop action.
- **Comeback:** beaten and in black and white until the drop, then fighting back in full colour.
- **Downfall:** on top of the world, until the drop takes it away and the colour drains.
- **Aura:** still, cold stares and poses, cut against bursts of action.
- **The rise:** from the quiet work to the top, with the colour coming in on the way.
- **Slow burn:** looks held a little too long, until it all comes out on the drop.
- **One play:** the whole play in one take, then every angle of it.
- **On repeat:** one clip going round and round, then the slideshow.

Every shot gets a mood, read from movement, light, shot types and the expressions on people's faces (all on your device), and the quiet ones are held long enough to land.

**Effect sets.** An effect set is a whole look: one colour treatment, one kind of light and a few ideas that belong together. An idea shows up when the footage and the song both call for it: the clip decides whether one fits and which (someone holding a stare, a punch landing, a celebration, a quiet face), and the music decides when it starts. Each is used once, with room around it, and most shots have none. The pack picks one for you, or choose in the **Effects** tab:

| Set               | What happens                                                            |
| ----------------- | ----------------------------------------------------------------------- |
| **Metamorphosis** | Violet dusk, a line of light, and butterflies pouring out of the drop   |
| **Divine**        | Black and gold: light behind the head, and gold in the air              |
| **Phantom**       | Cold and nearly black: crows, and copies stepping out of the dark       |
| **Ignite**        | Amber light and real heat, until the whole room is burning              |
| **After dark**    | Deep blue night, neon tube light, and movement that leaves a trace      |
| **In bloom**      | Soft light and drifting blossom, for the ones that should hurt a little |
| **Raw**           | Colour, cuts and camera. Nothing drawn on top                           |
| **Matchday**      | Floodlights: shots that open out of the dark, the glare or a blur       |
| **Home video**    | Found footage: tape colour, leaks of light, memories out of order       |

**Effects.** 35 of them, each sampled live on your own footage. Tap to add or remove one, slide to set how much. One you add goes on the moments that suit it best, and weather and texture run all the way through. Nothing you do there moves a cut.

- **From the person:** butterflies, crows and blossom that burst out from behind them and fly free, and light behind the head.
- **Change the person:** an aura, a neon outline, shadow clones.
- **Change the world:** a galaxy or an inferno behind them, a spotlight, colour pop.
- **On the hits:** shockwave, zoom burst, lens punch, beat punch, camera shake, RGB split, white flash, strobe.
- **In the air:** lightning, embers, smoke, rain.
- **Into a shot:** floodlights coming up, out of the blackout, snapping into focus.
- **Light and motion:** ghost trails, anamorphic flare, glow, light leaks, motion blur, slow push.
- **Whole screen:** VHS, mirror, black-and-white intro.

**Transitions.** Step out (they stay in the frame while the world changes behind them), a swarm of butterflies or crows, zoom through, whip pan, push, spin, glitch, film burn, shadow wipe, flash, crossfade and dip to black. Each needs a reason: a whip pan joins two shots that are already moving, a crossfade two that are still, and someone has to be there to step out. Every other cut is a hard cut. Let the effect set choose, tick the ones you want, or go with hard cuts only.

**Slow motion.** Saved for the drop, and only when something is moving and the footage has the frames for it. The **Story** tab turns it off, or lets the pack use it wherever it likes.

**Start to end.** The edit moves through your footage the way it was shot: clip by clip in the order they sit in the bin, and forward through each one, with the strongest moment nearby saved for the drop. A moment is never shown twice while there's fresh footage, and a shot never stops just short of the action it was building to. Prefer the biggest moments on the biggest hits, wherever they come from? Switch **Flow** to **Best on the hits**.

**Shares.** With more than one clip in the bin, each gets a slider for how much of the edit comes from it. Leave them alone and the edit is split by how much footage each clip has.

**Pace.** Every pack has a shortest shot it will ever cut, so a fast song doesn't turn a calm pack into rapid cuts. **Pace** in the Story tab holds every shot longer or cuts more often.

**Cut on hits.** Strums, stabs and fills between the beats get their own cuts (on by default), a run at most every few bars, so a three-strum riff lands three cuts without every beat becoming one.

**Learn a pack from your edits.** Drop in edits you love (or paste TikTok, YouTube or Instagram links in the desktop app). AutoClip watches each one frame by frame and listens to its music, lines every cut up with the beat, and learns the pacing, how the build tightens, what happens on the drop (a hero shot, a freeze-frame, a flash), how it cuts after, the effects and the look. It shows what it learned in plain words and saves it as a pack of your own, next to the built-in ones. Teach it more edits any time. Three to ten edits in one vibe work best.

<p align="center"><img src="docs/learn.jpg" width="80%" alt="Learning a style from three edits: each edit's rhythm, and what was learned in plain words" /></p>

**Mix.** AutoClip reads every shot in your footage (on your device) as a big moment, action, b-roll, a celebration, talking or text, and you pick how much of each goes in: none, some or more, or a preset like **Highlights + B-roll** for footage that mixes the good stuff with interviews and filler. The arc uses the types too: b-roll opens the edit, a big moment lands on the drop and a celebration closes it.

**Cast.** AutoClip recognizes the people in your footage (on your device) and works out who it's about: the leads it keeps coming back to, and the people around them. They get the drop, open the edit and the framing, and someone who's only in one scene doesn't take over however good that scene is. Who it went with is shown above your clips. Tap it to put anyone in or take them out: one person, or several for a duo, a crew or a team. You can also keep someone out altogether, and when one person shows up as two, merge them and AutoClip remembers.

**Moments.** Long clips (a full round, a whole game) get a **Moments** button: AutoClip suggests their best few seconds, previews each on a loop, lets you trim them or drag out your own on the clip's action line, and adds the ones you pick as clips of their own. Nothing is re-encoded.

**Takes, not drafts.** Every cut is kept as a numbered take. **Remix** shoots a new one (shots you've locked stay put), **C** flips back to the last take to compare, and you can star, rename and duplicate. Changing the pack or length re-cuts the current take unless you've starred or edited it.

**Director mode** (one button, hidden until you want it) opens the tape up: zoom, drag any cut (it snaps to the beat; hold Alt to move freely), and an inspector for every shot: swap the clip, slide the in-point along the clip's action line, re-pick the next-best moment, speed (1×, slow, ramp, freeze, still), the transition in, and every effect on it. Split, lock, remove, undo and redo.

**Text**

- **Lyrics, heard:** Whisper transcribes the song's vocals on your device for word-timed captions.
- **Subtitle files:** `.srt` and `.lrc` (including word-timed LRC).
- **Words on the beat:** "WHO. IS. THE. GOAT." one word per beat, landing right before the drop.
- **Title card**, a **nameplate** that wipes in on the drop (a name and a line under it), and an **@handle** watermark.
- Six caption styles: pop, karaoke, impact, clean, glitch, typewriter.

**Sound**

- **The announcer:** type a line and a Kokoro voice reads it on your device, as an opener or timed to finish right as the drop hits, with the music ducked under it.
- Synthesized whooshes on fast transitions and a sub hit with a reverse swell on every drop.
- Optionally the clips' own sound under the drop, following the speed ramps.

**Look:** fourteen grades (natural, punchy, teal and orange, black and white, golden hour, ice, faded film, neon, bleach, onyx, dusk, night, ember, mist), film grain, vignette and letterbox. Every effect is rendered on the GPU by one WebGL shader shared by the preview and the export, so what you see is what you get.

**Frame:** 9:16, 16:9, 1:1, 4:5 and 4:3. Footage that's another shape can fill the frame, sit over a blur or on black, or be laid on a white page like a print.

**Export:** one-click presets for TikTok/Reels/Shorts, YouTube, Instagram feed and a 4K60 master, or set resolution (up to 4K), frame rate (24/30/60) and quality by hand. H.264 + AAC MP4, encoded in a few seconds on your hardware. Captions as `.srt` and the soundtrack as `.wav` too.

**Find footage by name** (desktop app): press **Find**, type who the edit is about and AutoClip searches YouTube the way editors do: scene packs, highlights and b-roll together, or just scenes, walkouts, emotional moments or whatever you type. A misspelled name still works, and when nobody has made a scene pack the best other footage comes first. Tick the clips you want, find the song the same way (or keep the one you have) and press **Make the edit**. **Free to reuse only** keeps to videos marked Creative Commons. Footage of fights, matches and films usually belongs to a league or studio, and YouTube's terms don't allow downloads without permission, so only use what you have the rights to.

**Songs and footage from links** (desktop app): paste a Spotify, YouTube, TikTok, Instagram, X or SoundCloud link, or just paste anywhere in the window. Spotify tracks are matched to the best upload of the song. Downloads run in parallel and retry on their own when a site refuses a stream.

**And:** autosave (your song, clips and takes are kept on your device, so closing the app loses nothing), a one-click demo that shoots its own footage and synthesizes its own track, drag-and-drop anywhere, four layouts, and a keyboard for everything.

| Key                                        | Action                           |
| ------------------------------------------ | -------------------------------- |
| <kbd>Space</kbd>                           | Play / pause                     |
| <kbd>R</kbd>                               | Remix                            |
| <kbd>C</kbd>                               | Compare with the previous take   |
| <kbd>E</kbd>                               | Export                           |
| <kbd>D</kbd>                               | Director mode                    |
| <kbd>[</kbd> <kbd>]</kbd>                  | Previous / next take             |
| <kbd>←</kbd> <kbd>→</kbd>                  | Previous / next shot             |
| <kbd>S</kbd> / <kbd>L</kbd> / <kbd>⌫</kbd> | Split / lock / remove the shot   |
| <kbd>⌘</kbd><kbd>Z</kbd>                   | Undo (with <kbd>⇧</kbd> to redo) |
| <kbd>⌘</kbd><kbd>.</kbd>                   | Change the look                  |

**Four layouts, three colourways each**

Not just colours: each layout is its own take on the whole app, down to how takes, styles and controls are drawn. Pick from the palette button, or press <kbd>⌘</kbd><kbd>.</kbd> to step through all twelve.

| Layout             | Feel                                                                                                         | Colourways              |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | ----------------------- |
| **Deck** (default) | A hardware sampler: an LCD, a screen in a bezel, style keys with LEDs, knobs and a pad per take              | Bone · Graphite · Neon  |
| **Studio**         | A pro editor: media pool, viewer with take tabs, an inspector and the timeline always docked                 | Graphite · Ivory · Neon |
| **Flyer**          | A Y2K club flyer: chrome type, sticker panels, round style stickers and polaroid takes that bump on the beat | Chrome · Acid · Neon    |
| **Glass**          | Your edit blurred huge behind floating frosted glass                                                         | Night · Day · Neon      |

<p align="center"><img src="docs/studio.jpg" width="49%" alt="The Studio layout with the effects panel open" /> <img src="docs/welcome-flyer.jpg" width="49%" alt="The Flyer start screen, laid out like a club poster" /></p>
<p align="center"><img src="docs/welcome-glass.jpg" width="49%" alt="The Glass start screen in its Neon colourway" /></p>

## Run from source

```bash
pnpm install
pnpm dev        # http://localhost:5173
```

Click **Watch a demo cut** to see it work without any files of your own.

### Desktop app

```bash
pnpm desktop           # build and open the Electron app
pnpm dist:desktop      # package an installer for your OS into release/
```

Releases are automated: push a tag like `v1.0.0` and GitHub Actions builds the Windows, macOS and Linux apps and publishes them to the releases page. Every push to `main` deploys the web app to GitHub Pages.

## Scripts

| Command                                        | What it does                                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                                     | Dev server                                                                                             |
| `pnpm build`                                   | Type-check and build the static site into `dist/`                                                      |
| `pnpm desktop` / `pnpm dist:desktop`           | Run the Electron app / package installers into `release/`                                              |
| `pnpm test`                                    | Unit tests (Vitest): beat tracking, drop detection, the arc planner, footage matching, edits, captions |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | TypeScript, oxlint, Prettier                                                                           |

## How it works

```
 song ─► decode ─► 22 kHz mono ─► worker: STFT → onset / kick / snare flux → tempo → beat grid
                                          → downbeats → bar features → novelty → sections → drops
 clips ─► glance: frame sizes + a few keyframes → a first cut right away, refined once they've been watched
 long clips ─► scout: bytes per second + loudness → the stretches worth decoding
 clips ─► workers: WebCodecs frames   (96 px, ~5/s) → motion · impact · sharpness · brightness
                     + clip audio loudness → interest curve, scenes (cuts), action focus, posters
                                │
                    window: the best 15–60 s around the biggest drop
                                │
             arc: tease · intro · build · hero · flurry · ride · outro   (every cut on a beat)
                                │
        matching: hero first (biggest impact), then cold open, flurry, build, intro, outro;
                  action lined up to each shot's strongest beat; no repeats, no same scene twice
                                │
                     EditPlan { shots, speed ramps, transitions, fx, hits, captions }
                ┌───────────────┴────────────────┐
     preview: <video> per clip,          export: frame-accurate WebCodecs decode per shot
     audio clock, WebGL shader           → same WebGL shader → H.264 + AAC MP4 (Mediabunny)
                └────── soundtrack: song + SFX + clip sound + voiceover, rendered offline ──────┘
```

```
electron/main.mjs           desktop shell (serves the app from app://)
electron/search.mjs         finding footage and songs by name
electron/links.mjs          downloading them, and anything pasted as a link
src/
├── App.tsx                 picks the layout's shell, mounts the dialogs
├── components/             sound, footage, stage, takes, rail (packs, story, effects, clips, frame, look, text, sound), tape, dialogs
│   └── shell/              the four layouts (Deck, Studio, Flyer, Glass), start screens, look picker, beat pulse
├── state/                  store, actions, derived render state, settings, autosave, playhead
├── styles/                 colourways, the shared control kit, one stylesheet per layout
├── workers/                song analysis, clip analysis, reference edits, faces, shot types, Whisper, Kokoro
└── lib/
    ├── audio/              FFT, features, tempo and beats, structure and drops, mix, WAV
    ├── video/              frame metrics, cut detection, clip analysis, moments
    ├── learn/              reading reference edits and learning a style from them
    ├── people/             finding faces and reading their expressions, grouping them into people, working out who it's about, where they're on screen, cutting out and following whoever an effect is on
    ├── content/            reading shot types (big moments, action, b-roll…) with CLIP
    ├── edit/               styles, window, arc planner (slots), stories and moods, footage matching, transitions, plan, speed ramps, timeline, hand edits
    ├── fx/                 the effect catalogue, packs, how strong each one is at any instant, and the things that fly (objects)
    ├── render/             WebGL shader and compositor, live preview, MP4 export
    ├── captions/           parsing (SRT/LRC/words), six animated styles, nameplate
    ├── ml/                 model list and worker clients
    └── demo/               a synthesized club track and procedurally shot demo footage
```

### Engineering notes

- **Beat grids beat beat trackers for this music.** Dynamic-programming trackers flip between the beat and the off-beat when bass and open hi-hats sit between beats. A constant-tempo grid fit to kick-and-snare evidence nails it for anything made to a click, and DP stays as the fallback.
- **Onset latency is compensated.** Spectral flux peaks a little after an attack enters the analysis window; beat times are shifted back by the measured amount.
- **Impact over motion.** The drop's shot is scored on how much the action jumps at the hit compared with the second before it, so a landed punch beats a clip that's busy all the way through.
- **Flashes aren't cuts.** A cut has to stay changed; a frame that jumps away and comes straight back is a flash.
- **One shader, two pipelines.** The live preview feeds `<video>` frames and the exporter feeds WebCodecs frames into the same WebGL2 compositor, so effects match exactly. Decoders open just before a shot's first frame and close after its last, so cuts don't wait and memory stays flat.
- **Effects are paint, not edits.** The plan keeps only what the style and your hand edits decided. Effects and picked transitions go on when a frame is drawn, and frames without any use a shader with none of that code in it.
- **Cut-outs that hold still.** A segmenter redraws a person's outline a little differently on every frame, and a glow makes that obvious. AutoClip points the model at what's on screen, pulls its answer onto the edges in the picture, keeps it where the picture hasn't changed, and rides over the frames where it blinks.
- **The same flight every time.** Everything that flies is worked out from the time alone, so scrubbing, the preview and the export all show the same butterflies.
- **Lazy everything.** The encoder, Whisper and Kokoro load only when used; the main bundle is about 400 kB.

## Browser support

Chrome and Edge do everything (WebCodecs encode and decode, WebGPU for Whisper). Safari works with WASM for the models. The desktop app bundles Chromium, so it behaves the same everywhere.

## Credits

AutoClip stands on open models and open-source software.

**Models** (downloaded on first use, then cached; they run on your device)

| Model                                                                                                                                 | By                              | Used for                                            | License            |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------- | ------------------ |
| [Whisper](https://github.com/openai/whisper) (Tiny, Base, Small, with word timestamps)                                                | OpenAI                          | Lyric captions                                      | MIT                |
| [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M)                                                                               | hexgrad                         | The announcer voice                                 | Apache 2.0         |
| [ONNX conversions](https://huggingface.co/onnx-community)                                                                             | Hugging Face onnx-community     | Browser-ready versions of the above                 | Same as each model |
| [CLIP ViT-B/32](https://github.com/openai/CLIP) (8-bit image encoder)                                                                 | OpenAI                          | Reading shot types for the mix                      | MIT                |
| [SSD MobileNet v1, 68-point landmarks, face recognition and expressions](https://github.com/vladmandic/face-api) (ships with the app) | Vincent Mühler, Vladimir Mandic | Finding the cast, reading moods                     | MIT                |
| [Selfie segmenter and pose landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) (ship with the app)     | Google MediaPipe                | Cutting out and following the person effects are on | Apache 2.0         |

**Software:** [Mediabunny](https://mediabunny.dev) (MPL 2.0) for WebCodecs decoding and MP4 muxing, [Transformers.js](https://github.com/huggingface/transformers.js) (Apache 2.0), [kokoro-js](https://github.com/hexgrad/kokoro) (Apache 2.0), [ONNX Runtime Web](https://onnxruntime.ai) (MIT), [face-api](https://github.com/vladmandic/face-api) and TensorFlow.js (MIT, Apache 2.0), React, Vite, Tailwind CSS, [Lucide](https://lucide.dev) (ISC) and [Electron](https://www.electronjs.org) (MIT).

**Type:** Anton, Inter Tight, JetBrains Mono, Bricolage Grotesque and Bebas Neue, all under the SIL Open Font License, via [Fontsource](https://fontsource.org).

Use music and footage you have the rights to.

## License

MIT
