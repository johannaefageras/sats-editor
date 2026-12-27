/** Something that can be done, for the menus and the command palette. */
export interface Action {
  id: string
  label: string
  /** The heading it stands under. */
  group: string
  /** Other words that find it. */
  words?: string
  /** Its shortcut, as Mod-b. */
  keys?: string
  pressed?: boolean
  /** The menu stays open, since one may want to try several. */
  stays?: boolean
  run: () => void
}

const mac = () => typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform)

/** Mod-Alt-ArrowUp as it is written on the keyboard at hand. */
export function shortcut(keys: string, onMac = mac()): string {
  const names: Record<string, [string, string]> = { Mod: ['⌘', 'Ctrl'], Alt: ['⌥', 'Alt'], Shift: ['⇧', 'Shift'], ArrowUp: ['↑', '↑'], ArrowDown: ['↓', '↓'] }
  return keys.split('-').map(k => names[k]?.[onMac ? 0 : 1] ?? k.toUpperCase()).join(onMac ? '' : '+')
}

/** Ctrl+K deletes a line on a Mac, so only the key that is meant counts. */
export const isMod = (event: KeyboardEvent, onMac = mac()) => (onMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)

const fold = (text: string) => text.toLowerCase()

/** What fits what is typed: each word of it has to begin a word. Names count for more than other words. */
export function findActions(actions: Action[], query: string): Action[] {
  const typed = fold(query).split(/\s+/).filter(Boolean)
  if (!typed.length) return actions
  const starts = (text: string) => typed.every(t => fold(text).split(/[\s/]+/).some(word => word.startsWith(t)))
  const score = (a: Action) => {
    if (fold(a.label).startsWith(typed.join(' '))) return 0
    if (starts(a.label)) return 1
    return starts(`${a.label} ${a.words ?? ''} ${a.group}`) ? 2 : -1
  }
  return actions
    .map(action => ({ action, score: score(action) }))
    .filter(x => x.score >= 0)
    .sort((a, b) => a.score - b.score)
    .map(x => x.action)
}

/** A web address of what someone typed, or an empty string if it cannot be one. */
export function toAddress(typed: string): string {
  const text = typed.trim()
  if (!text || /\s/.test(text)) return ''
  if (/^(mailto:|tel:|\/|#)/i.test(text)) return text
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return `mailto:${text}`
  const url = /^https?:/i.test(text) ? text : `https://${text}`
  return /^https?:\/\/(localhost|[^/]*[^/.]\.[^/.])/i.test(url) ? url : ''
}
