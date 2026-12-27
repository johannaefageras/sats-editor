import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/** What a model answers with: exact words from one block, and what to put there instead. */
export interface RawSuggestion {
  block: number
  find: string
  replace: string
  reason?: string
}

export interface Suggestion {
  id: number
  from: number
  to: number
  original: string
  insert: string
  reason: string
}

export interface TextBlock {
  /** Position of the first character. */
  start: number
  text: string
  type: string
}

interface State {
  items: Suggestion[]
  active: number | null
}

type Meta = { set?: Suggestion[]; drop?: number[]; active?: number | null; move?: { from: number; to: number; by: number } }

export const suggestionsKey = new PluginKey<State>('satsSuggestions')
const OPAQUE = '\uFFFC'
let nextId = 1

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    suggestions: {
      acceptSuggestion: (id: number) => ReturnType
      rejectSuggestion: (id: number) => ReturnType
      acceptAllSuggestions: () => ReturnType
      rejectAllSuggestions: () => ReturnType
      goToSuggestion: (step: 1 | -1) => ReturnType
    }
  }
}

/** Every block of text in the range, one character per position. Code is left out. */
export function textBlocks(doc: ProseMirrorNode, from = 0, to = doc.content.size): TextBlock[] {
  const blocks: TextBlock[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    if (node.type.spec.code) return false
    let text = ''
    node.forEach(child => {
      text += child.isText && !child.marks.some(m => m.type.spec.code) ? child.text! : OPAQUE.repeat(child.nodeSize)
    })
    if (text.trim()) blocks.push({ start: pos + 1, text, type: node.type.name })
    return false
  })
  return blocks
}

/** Text as a model sees it, with a map back: no invisible characters to trip over. */
function plain(text: string) {
  let out = ''
  const at: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\u2060') continue
    out += text[i] === '\u00A0' ? ' ' : text[i]
    at.push(i)
  }
  at.push(text.length)
  return { out, at }
}

export const plainText = (text: string) => plain(text).out

/** Only the words that differ, so a changed comma does not strike out a whole sentence. */
function narrow(find: string, replace: string) {
  const a = find.split(/(\s+)/)
  const b = replace.split(/(\s+)/)
  let head = 0
  while (head < a.length - 1 && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head - 1 && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  return {
    skip: a.slice(0, head).join('').length,
    find: a.slice(head, a.length - tail).join(''),
    replace: b.slice(head, b.length - tail).join(''),
  }
}

/** Finds each suggestion in the document. What cannot be found, or overlaps, is left out. */
export function placeSuggestions(raw: RawSuggestion[], blocks: TextBlock[], typeset: (text: string) => string): Suggestion[] {
  const placed: Suggestion[] = []
  for (const { block, find, replace, reason = '' } of raw) {
    const target = blocks[block]
    if (!target || !find || typeof replace !== 'string' || find === replace) continue
    const { out, at } = plain(target.text)
    const wanted = plainText(find)
    const index = out.indexOf(wanted)
    if (index < 0) continue

    const part = narrow(wanted, plainText(replace))
    let a = index + part.skip
    let b = a + part.find.length
    let insert = part.replace
    // Removing a word must not leave two spaces behind.
    if (!insert.trim()) {
      insert = ''
      if (/\s/.test(out[a - 1] ?? '') && /[\s.,;:!?]|^$/.test(out[b] ?? '')) a--
    }
    const from = target.start + at[a]
    const to = target.start + at[b]
    if (from >= to || placed.some(p => from < p.to && to > p.from)) continue
    placed.push({
      id: nextId++,
      from,
      to,
      original: target.text.slice(at[a], at[b]),
      insert: insert && typeset(insert),
      reason,
    })
  }
  return placed.sort((x, y) => x.from - y.from)
}

export const setSuggestions = (tr: Transaction, items: Suggestion[]) =>
  tr.setMeta(suggestionsKey, { set: items, active: items[0]?.id ?? null } satisfies Meta).setMeta('addToHistory', false)

export const getSuggestions = (state: EditorState) => suggestionsKey.getState(state)!

const textAt = (doc: ProseMirrorNode, from: number, to: number) => doc.textBetween(from, to, OPAQUE, OPAQUE)

export interface SuggestionLabels {
  accept: string
  reject: string
}

export const Suggestions = Extension.create<{ labels: () => SuggestionLabels }>({
  name: 'suggestions',
  addOptions: () => ({ labels: () => ({ accept: 'Accept', reject: 'Reject' }) }),

  addCommands() {
    const accept = (tr: Transaction, items: Suggestion[]) => {
      for (const { from, to, insert } of [...items].reverse()) {
        if (insert) tr.insertText(insert, from, to)
        else tr.delete(from, to)
      }
      closeHistory(tr)
      return tr.setMeta(suggestionsKey, { drop: items.map(i => i.id) } satisfies Meta)
    }
    const pick = (state: EditorState, id: number) => getSuggestions(state).items.filter(i => i.id === id)

    return {
      acceptSuggestion:
        id =>
        ({ state, tr }) => {
          const items = pick(state, id)
          if (items.length) accept(tr, items)
          return items.length > 0
        },
      rejectSuggestion:
        id =>
        ({ tr }) => {
          tr.setMeta(suggestionsKey, { drop: [id] } satisfies Meta)
          return true
        },
      acceptAllSuggestions:
        () =>
        ({ state, tr }) => {
          accept(tr, getSuggestions(state).items)
          return true
        },
      rejectAllSuggestions:
        () =>
        ({ state, tr }) => {
          tr.setMeta(suggestionsKey, { drop: getSuggestions(state).items.map(i => i.id) } satisfies Meta)
          return true
        },
      goToSuggestion:
        step =>
        ({ state, tr }) => {
          const { items, active } = getSuggestions(state)
          if (!items.length) return false
          const now = items.findIndex(i => i.id === active)
          const next = items[(now + step + items.length) % items.length]
          tr.setMeta(suggestionsKey, { active: next.id } satisfies Meta)
          tr.setSelection(TextSelection.create(tr.doc, next.to)).scrollIntoView()
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    const { editor, options } = this
    return [
      new Plugin<State>({
        key: suggestionsKey,
        state: {
          init: () => ({ items: [], active: null }),
          apply(tr, state) {
            const meta = tr.getMeta(suggestionsKey) as Meta | undefined
            if (!meta && !tr.docChanged) return state
            let items = meta?.set ?? state.items
            if (meta?.drop) items = items.filter(i => !meta.drop!.includes(i.id))
            if (tr.docChanged && !meta?.set) {
              const move = meta?.move
              items = items
                .map(i =>
                  // A block that is moved takes its suggestions along.
                  move && i.from >= move.from && i.to <= move.to
                    ? { ...i, from: i.from + move.by, to: i.to + move.by }
                    : { ...i, from: tr.mapping.map(i.from, 1), to: tr.mapping.map(i.to, -1) },
                )
                // The writer has changed the words themselves: the suggestion no longer applies.
                .filter(i => i.from < i.to && textAt(tr.doc, i.from, i.to) === i.original)
                .sort((a, b) => a.from - b.from)
            }
            let active = meta && 'active' in meta ? meta.active! : state.active
            if (!items.some(i => i.id === active)) {
              const near = state.items.find(i => i.id === state.active)?.from ?? 0
              active = (items.find(i => i.from >= near) ?? items.at(-1))?.id ?? null
            }
            return { items, active }
          },
        },
        props: {
          decorations(state) {
            const { items, active } = getSuggestions(state)
            return DecorationSet.create(
              state.doc,
              items.flatMap(item => {
                const on = item.id === active
                return [
                  Decoration.inline(item.from, item.to, { nodeName: 'del', class: `sats-del${on ? ' sats-on' : ''}` }),
                  Decoration.widget(item.to, () => widget(item, on), {
                    side: 1,
                    key: `${item.id}:${on}:${options.labels().accept}`,
                    ignoreSelection: true,
                    stopEvent: () => true,
                  }),
                ]
              }),
            )
          },
        },
      }),
    ]

    function widget(item: Suggestion, on: boolean) {
      const el = document.createElement('span')
      el.className = `sats-suggestion${on ? ' sats-on' : ''}`
      el.contentEditable = 'false'
      if (item.insert) {
        const ins = document.createElement('ins')
        ins.textContent = item.insert
        el.append(ins)
      }
      const button = (label: string, className: string, path: string, run: () => void) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = className
        b.title = label
        b.setAttribute('aria-label', `${label}: ${item.original}${item.insert ? ` → ${item.insert}` : ''}${item.reason ? `. ${item.reason}` : ''}`)
        b.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
        b.onmousedown = e => e.preventDefault()
        b.onclick = run
        return b
      }
      el.append(
        button(options.labels().accept, 'sats-yes', 'M3 8.5 6.5 12 13 4.5', () => editor.commands.acceptSuggestion(item.id)),
        button(options.labels().reject, 'sats-no', 'M4 4l8 8M12 4l-8 8', () => editor.commands.rejectSuggestion(item.id)),
      )
      return el
    }
  },
})
