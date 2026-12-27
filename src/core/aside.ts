import { Node, mergeAttributes } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    aside: { toggleAside: () => ReturnType }
  }
}

/** Faktaruta. A block with a meaning, so the site decides what it looks like. */
export const Aside = Node.create({
  name: 'aside',
  group: 'block',
  content: '(paragraph | heading | bulletList | orderedList)+',
  defining: true,

  parseHTML: () => [{ tag: 'aside' }],
  renderHTML: ({ HTMLAttributes }) => ['aside', mergeAttributes(HTMLAttributes), 0],

  addCommands() {
    return { toggleAside: () => ({ commands }) => commands.toggleWrap(this.name) }
  },
})
