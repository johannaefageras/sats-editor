import { Editor, type AnyExtension } from '@tiptap/core'
import { Fragment } from '@tiptap/pm/model'
import { LocaleTypography, typeset, type ApplyEvent, type Locale } from 'tiptap-locale-typography'
import { Aside } from './aside.ts'
import { Placeholder, basics } from './basics.ts'
import { Figure, type Upload } from './figure.ts'
import type { Labels } from './labels/index.ts'
import { writeMarkdown } from './markdown.ts'
import { CleanPaste, type Receipt } from './paste.ts'
import { finishWord, tableExtensions, tidyTables } from './table.ts'
import { Suggestions, getSuggestions, placeSuggestions, setSuggestions, textBlocks } from './suggestions.ts'
import { parseSuggestions, reviewBlocks, reviewPrompt, type PromptLanguage, type Suggest } from './review.ts'

export interface CoreOptions {
  element: HTMLElement
  content: string
  /** These three are read each time, so both languages can change while someone writes. */
  labels: () => Labels
  /** The language of the text, not of the interface. */
  lang: () => string
  typography: () => Locale
  placeholder?: () => string
  extensions?: AnyExtension[]
  onUpdate?: () => void
  onTransaction?: () => void
  onReceipt?: (receipt: Receipt) => void
  onTypography?: (event: ApplyEvent) => void
  onKeyDown?: (event: KeyboardEvent) => boolean
  /** Read each time, so the host can set it late. */
  upload?: () => Upload | null
  onRefusedImage?: (reason: 'type' | 'nowhere') => void
}

/** The rules of the moment. A class, since Tiptap copies plain objects and would freeze the language. */
class LiveLocale implements Locale {
  #current: () => Locale
  constructor(current: () => Locale) {
    this.#current = current
  }
  get lang() {
    return this.#current().lang
  }
  get rules() {
    return this.#current().rules
  }
}

export function createEditor(options: CoreOptions): Editor {
  const { labels } = options
  const typography = new LiveLocale(options.typography)
  // Tables in the first text are put in order before the host has its editor. That is not a change.
  let ready = false
  const editor: Editor = new Editor({
    element: options.element,
    content: options.content,
    extensions: [
      ...basics,
      Aside,
      Figure.configure({ upload: options.upload ?? (() => null), onRefused: reason => options.onRefusedImage?.(reason), labels: () => labels().figure }),
      ...tableExtensions,
      Placeholder.configure({ placeholder: () => options.placeholder?.() || labels().placeholder }),
      LocaleTypography.configure({ locale: typography, onApply: options.onTypography ?? null }),
      CleanPaste.configure({ onReceipt: options.onReceipt ?? null }),
      Suggestions.configure({ labels }),
      ...(options.extensions ?? []),
    ],
    editorProps: {
      attributes: () => ({ class: 'sats-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': labels().editor, lang: options.lang() }),
      handleKeyDown: (view, event) => {
        finishWord(view, event)
        return options.onKeyDown?.(event) ?? false
      },
    },
    onUpdate: () => void (ready && options.onUpdate?.()),
    onTransaction: () => void (ready && options.onTransaction?.()),
  })
  tidyTables(editor)
  ready = true
  return editor
}

/** The document as clean HTML. Waiting suggestions and pictures still on their way are not part of it. */
export function toHTML(editor: Editor): string {
  return editor
    .getHTML()
    .replace(/<figure[^>]* data-upload=""[^>]*>.*?<\/figure>/gs, '')
    .replace(/(?:<p><\/p>)+$/, '')
}

export function toMarkdown(editor: Editor): string {
  const { doc } = editor.state
  const done = doc.children.filter(node => !node.attrs.upload)
  return writeMarkdown(doc.copy(Fragment.from(done)), { extensions: editor.extensionManager.extensions })
}

/** Which languages a model should work in, and answer in. */
export interface Language extends PromptLanguage {
  typography: Locale
}

/** Asks the host's model about the text, or the selected part of it. Answers with how many suggestions there are. */
export async function review(editor: Editor, suggest: Suggest, instruction: string, signal: AbortSignal, language: Language): Promise<number> {
  const { from, to, empty } = editor.state.selection
  const range = () => (empty ? textBlocks(editor.state.doc) : textBlocks(editor.state.doc, from, to))
  const sent = range()
  if (!sent.length) return -1

  const blocks = reviewBlocks(sent)
  const answer = await suggest({ instruction, blocks, prompt: reviewPrompt(instruction, blocks, language), signal })
  if (signal.aborted || editor.isDestroyed) return 0

  // The writer may have gone on writing. Look the blocks up again by their text.
  const now = textBlocks(editor.state.doc)
  const current = sent.map(old => now.find(b => b.text === old.text && b.start >= old.start) ?? now.find(b => b.text === old.text))
  const items = placeSuggestions(
    parseSuggestions(answer).filter(s => current[s.block]),
    current.map(b => b ?? { start: 0, text: '', type: '' }),
    text => typeset(text, language.typography),
  )
  editor.view.dispatch(setSuggestions(editor.state.tr, items))
  return getSuggestions(editor.state).items.length
}
