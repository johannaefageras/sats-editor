import type { Editor } from '@tiptap/core'
import type { Labels } from './labels/index.ts'

export interface Block {
  id: string
  label: string
  /** Other words that find it in the / menu. */
  words?: string
  run: (editor: Editor) => void
  active?: (editor: Editor) => boolean
  /** Can stand in a table cell. */
  inTable?: boolean
  /** Something new in the text, such as a table. Text cannot be turned into it. */
  insert?: boolean
}

const heading = (level: 1 | 2 | 3) => ({
  run: (e: Editor) => e.chain().focus().clearNodes().setHeading({ level }).run(),
  active: (e: Editor) => e.isActive('heading', { level }),
})

export function standardBlocks({ blocks: l }: Labels, pickImage?: (editor: Editor) => void): Block[] {
  return [
    { id: 'text', label: l.text, words: 'stycke text p', run: e => e.chain().focus().clearNodes().run(), active: e => e.isActive('paragraph'), inTable: true },
    { id: 'h1', label: l.h1, words: 'h1 rubrik', ...heading(1) },
    { id: 'h2', label: l.h2, words: 'h2', ...heading(2) },
    { id: 'h3', label: l.h3, words: 'h3 rubrik', ...heading(3) },
    { id: 'aside', label: l.aside, words: 'info ruta notis note box callout', run: e => e.chain().focus().clearNodes().toggleAside().run(), active: e => e.isActive('aside') },
    { id: 'quote', label: l.quote, words: 'blockquote', run: e => e.chain().focus().clearNodes().toggleBlockquote().run(), active: e => e.isActive('blockquote') },
    { id: 'bullet', label: l.bullet, words: 'ul lista list', run: e => e.chain().focus().clearNodes().toggleBulletList().run(), active: e => e.isActive('bulletList'), inTable: true },
    { id: 'ordered', label: l.ordered, words: 'ol lista list nummer', run: e => e.chain().focus().clearNodes().toggleOrderedList().run(), active: e => e.isActive('orderedList'), inTable: true },
    { id: 'table', label: l.table, words: 'table tabell rutnät grid rader kolumner', insert: true, run: e => e.chain().focus().clearNodes().insertTable({ rows: 3, cols: 3 }).run() },
    ...(pickImage ? [{ id: 'image', label: l.image, words: 'foto img figur photo image', insert: true, run: pickImage, active: (e: Editor) => e.isActive('figure') }] : []),
    { id: 'code', label: l.code, words: 'pre kodblock', run: e => e.chain().focus().clearNodes().toggleCodeBlock().run(), active: e => e.isActive('codeBlock') },
  ]
}

/** The innermost block around the cursor: a paragraph in a list is a list. */
export const currentBlock = (blocks: Block[], editor: Editor) =>
  blocks.slice(1).find(b => b.active?.(editor)) ?? blocks[0]
