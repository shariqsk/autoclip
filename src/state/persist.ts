// Autosave. The whole project (the song and clip files themselves, their analyses, every take and the
// captions) is kept in the browser's IndexedDB, so closing the tab loses nothing. It never leaves the
// device. One project is kept; starting a new one replaces it.
//
// Media files are kept in a store of their own and written once: the browser copies a file every time it
// is saved, and a project is saved after every change.

import { decodeAudioFile } from '../lib/audio/decode'
import { currentTransition } from '../lib/edit/transitions'
import { markFaces, recount } from '../lib/people/cluster'
import { setSongFile, watchAgain } from './actions'
import { findPeopleInFootage, portraits } from './people'
import type { CaptionLine, CaptionWord, ClipAnalysis, ClipContent, ClipFaces, Person, SceneLine, SongAnalysis } from '../lib/types'
import { getState, setState, subscribe, type AppState, type Draft } from './store'

const DB = 'autoclip'
const PROJECT = 'project'
const FILES = 'files'
const KEY = 'current'
const PEOPLE_VERSION = 2

interface SavedClip {
  id: string
  name: string
  kind: 'video' | 'image'
  file: File
  analysis: ClipAnalysis
  thumbs: Blob[]
  pin?: 'hero' | 'skip'
  offset?: number
  momentOf?: string
  link?: string
  share?: number
}

/** A project as stored: files by their key. Projects from before that hold the files themselves. */
type StoredProject = Omit<SavedProject, 'song' | 'clips'> & {
  song: Omit<SavedProject['song'], 'file'> & { file: File | string }
  clips: (Omit<SavedClip, 'file'> & { file: File | string })[]
}

export interface SavedProject {
  savedAt: number
  song: { name: string; file: File; analysis: SongAnalysis }
  clips: SavedClip[]
  drafts: Omit<Draft, 'past' | 'future'>[]
  activeDraftId: string | null
  windowOverride: AppState['windowOverride']
  dropOverride: number | null
  words: { key: string; words: CaptionWord[] } | null
  fileCaptions: CaptionLine[] | null
  fileCaptionsName: string | null
  /** Faces found and the people they make up (portraits as images). Absent in older projects. */
  faces?: Record<string, ClipFaces>
  people?: (Omit<Person, 'thumb'> & { thumb?: Blob })[]
  /** How the people were told apart. Absent, or older, in projects where someone new could be taken for someone else. */
  peopleVersion?: number
  /** Shot types read from each clip. Absent in older projects. */
  content?: Record<string, ClipContent>
  /** What's said in the clips, and the line the edit is cut to. Absent in older projects. */
  heard?: Record<string, CaptionWord[]>
  line?: SceneLine | null
}

let database: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 2)
    req.onupgradeneeded = () => {
      for (const store of [PROJECT, FILES]) if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store)
    }
    req.onsuccess = () => {
      // Another tab with a newer version of the app needs to upgrade it.
      req.result.onversionchange = () => {
        req.result.close()
        database = null
      }
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
  }).catch((err) => {
    database = null
    throw err
  })
  return database
}

/** Run `work` in one transaction: all of it is saved, or none. */
async function transact(mode: IDBTransactionMode, work: (project: IDBObjectStore, files: IDBObjectStore) => void): Promise<void> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction([PROJECT, FILES], mode)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    work(tx.objectStore(PROJECT), tx.objectStore(FILES))
  })
}

// Moments cut from a long clip share its file, and so its key.
const keys = new WeakMap<File, string>()

function keyOf(file: File): string {
  let key = keys.get(file)
  if (!key) {
    key = crypto.randomUUID()
    keys.set(file, key)
  }
  return key
}

/** Save a project, writing only the files not stored yet and dropping the ones it no longer uses. */
export async function save(p: SavedProject) {
  const used = new Map([p.song.file, ...p.clips.map((c) => c.file)].map((f) => [keyOf(f), f]))
  const stored: StoredProject = {
    ...p,
    song: { ...p.song, file: keyOf(p.song.file) },
    clips: p.clips.map((c) => ({ ...c, file: keyOf(c.file) })),
  }
  await transact('readwrite', (project, files) => {
    const kept = files.getAllKeys()
    kept.onsuccess = () => {
      for (const key of kept.result) if (!used.delete(String(key))) files.delete(key)
      for (const [key, file] of used) files.put(file, key)
      project.put(stored, KEY)
    }
  })
}

export async function loadSaved(): Promise<SavedProject | null> {
  try {
    let stored: StoredProject | undefined
    const media = new Map<string, File>()
    await transact('readonly', (project, files) => {
      const req = project.get(KEY)
      req.onsuccess = () => {
        stored = req.result
        if (!stored) return
        for (const key of new Set([stored.song.file, ...stored.clips.map((c) => c.file)])) {
          if (typeof key !== 'string') continue
          const file = files.get(key)
          file.onsuccess = () => {
            media.set(key, file.result)
            keys.set(file.result, key)
          }
        }
      }
    })
    if (!stored) return null
    const fileOf = (f: File | string) => (typeof f === 'string' ? media.get(f)! : f)
    return {
      ...stored,
      song: { ...stored.song, file: fileOf(stored.song.file) },
      clips: stored.clips.map((c) => ({ ...c, file: fileOf(c.file) })),
    }
  } catch {
    return null
  }
}

export async function clearSaved() {
  try {
    await transact('readwrite', (project, files) => {
      project.delete(KEY)
      files.clear()
    })
  } catch {
    /* nothing saved */
  }
}

async function snapshot(s: AppState): Promise<SavedProject | null> {
  if (!s.song?.file || !s.song.analysis) return null
  const ready = s.clips.filter((c) => c.status === 'ready' && c.analysis)
  const clips: SavedClip[] = await Promise.all(
    ready.map(async (c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      file: c.file,
      analysis: c.analysis!,
      thumbs: await Promise.all(c.thumbs.map(async (u) => (await fetch(u)).blob())),
      pin: c.pin,
      offset: c.offset,
      momentOf: c.momentOf,
      link: c.link,
      share: c.share,
    })),
  )
  return {
    savedAt: Date.now(),
    song: { name: s.song.name, file: s.song.file, analysis: s.song.analysis },
    clips,
    drafts: s.drafts.map(({ past: _past, future: _future, ...d }) => d),
    activeDraftId: s.activeDraftId,
    windowOverride: s.windowOverride,
    dropOverride: s.dropOverride,
    words: s.words,
    fileCaptions: s.fileCaptions,
    fileCaptionsName: s.fileCaptionsName,
    faces: Object.fromEntries(Object.entries(s.faces).filter(([id]) => ready.some((c) => c.id === id))),
    content: Object.fromEntries(Object.entries(s.content).filter(([id]) => ready.some((c) => c.id === id))),
    heard: Object.fromEntries(Object.entries(s.heard).filter(([id]) => ready.some((c) => c.id === id))),
    line: s.line,
    peopleVersion: PEOPLE_VERSION,
    people: await Promise.all(
      s.people.map(async ({ thumb, ...p }) => ({
        ...p,
        thumb: thumb ? await (await fetch(thumb)).blob().catch(() => undefined) : undefined,
      })),
    ),
  }
}

let timer: ReturnType<typeof setTimeout> | null = null
let last: Pick<
  AppState,
  | 'song'
  | 'clips'
  | 'drafts'
  | 'activeDraftId'
  | 'words'
  | 'fileCaptions'
  | 'dropOverride'
  | 'faces'
  | 'people'
  | 'content'
  | 'heard'
  | 'line'
> | null = null

/** Save shortly after anything worth saving changes, once nothing is still being analyzed. */
export function startAutosave() {
  return subscribe(() => {
    const s = getState()
    const changed =
      !last ||
      s.song !== last.song ||
      s.clips !== last.clips ||
      s.drafts !== last.drafts ||
      s.activeDraftId !== last.activeDraftId ||
      s.words !== last.words ||
      s.fileCaptions !== last.fileCaptions ||
      s.dropOverride !== last.dropOverride ||
      s.faces !== last.faces ||
      s.people !== last.people ||
      s.content !== last.content ||
      s.heard !== last.heard ||
      s.line !== last.line
    if (!changed) return
    last = s
    if (s.song?.status !== 'ready' || s.clips.some((c) => c.status === 'queued' || c.status === 'analyzing')) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(async () => {
      const snap = await snapshot(getState())
      if (snap) await save(snap).catch(() => {})
    }, 800)
  })
}

/** Bring a saved project back. Nothing is analyzed again, unless an older version did it less exactly. */
export async function restore(p: SavedProject) {
  const buffer = await decodeAudioFile(p.song.file)
  // Projects saved before hit detection existed: listen to the song again so cuts can land on hits.
  if (!p.song.analysis.hits) {
    void setSongFile(p.song.file, buffer)
  }
  // Before, one person's picture and role could end up on another: those are worked out afresh.
  const sound = p.peopleVersion === PEOPLE_VERSION
  const inClips = Object.entries(p.faces ?? {}).filter(([id]) => p.clips.some((c) => c.id === id))
  const faces = sound ? Object.fromEntries(inClips) : markFaces(Object.fromEntries(inClips), new Map())
  setState({
    song: { name: p.song.name, file: p.song.file, buffer, analysis: p.song.analysis, status: 'ready', progress: 1, stage: 'Ready' },
    clips: p.clips.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      file: c.file,
      url: URL.createObjectURL(c.file),
      thumbs: c.thumbs.map((b) => URL.createObjectURL(b)),
      analysis: c.analysis,
      status: 'ready',
      progress: 1,
      pin: c.pin,
      offset: c.offset,
      momentOf: c.momentOf,
      link: c.link,
      share: c.share,
    })),
    drafts: p.drafts.map((d) => ({
      ...d,
      past: [],
      future: [],
      plan: {
        ...d.plan,
        shots: d.plan.shots.map((s) => ({ ...s, transition: { ...s.transition, type: currentTransition(s.transition.type) } })),
      },
    })),
    activeDraftId: p.activeDraftId ?? p.drafts.at(-1)?.id ?? null,
    windowOverride: p.windowOverride,
    dropOverride: p.dropOverride,
    faces,
    // Counted again, so people whose clips had gone when this was saved don't come back.
    people: recount(
      faces,
      (sound ? (p.people ?? []) : []).map(({ thumb, ...person }) => ({
        ...person,
        centroids: person.centroids ?? [],
        thumb: thumb ? URL.createObjectURL(thumb) : undefined,
      })),
    ),
    content: p.content ?? {},
    heard: p.heard ?? {},
    line: p.line ?? null,
    words: p.words,
    fileCaptions: p.fileCaptions,
    fileCaptionsName: p.fileCaptionsName,
  })
  if (sound) void portraits()
  else void findPeopleInFootage({ quiet: true })
  const stale = p.clips.filter((c) => c.kind === 'video' && !c.momentOf && !c.analysis.cutsToTheFrame)
  watchAgain(stale.map((c) => c.id))
}
