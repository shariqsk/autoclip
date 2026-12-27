// The sections of the settings rail, and the one that was open last.

export const RAIL_TABS = ['style', 'story', 'effects', 'footage', 'format', 'look', 'text', 'sound'] as const
export type RailTab = (typeof RAIL_TABS)[number]

const KEY = 'autoclip:rail'

export function savedRailTab(): RailTab {
  const saved = globalThis.localStorage?.getItem(KEY)
  return RAIL_TABS.find((t) => t === saved) ?? 'style'
}

export const saveRailTab = (tab: RailTab) => globalThis.localStorage?.setItem(KEY, tab)
