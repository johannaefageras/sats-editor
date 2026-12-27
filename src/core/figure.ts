import { Node, type Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state'

export type FigureWidth = 'small' | 'normal' | 'wide'

export interface FigureAttrs {
  src: string
  /** null: nobody has decided. '': the picture is only decoration. */
  alt: string | null
  width: number | null
  height: number | null
  size: FigureWidth
  /** Set while the file is on its way to the host. Such a figure is never exported. */
  upload: string | null
}

/** The host's storage. Answers with the picture's address. */
export type Upload = (file: File, options: { signal: AbortSignal }) => Promise<string>

interface Job {
  file: File
  state: 'going' | 'failed' | 'done'
  src?: string
  controller: AbortController
}

export interface FigureStorage {
  jobs: Map<string, Job>
  /** The files behind addresses from this session, so a model can look at them. */
  files: Map<string, Blob>
  listeners: Set<() => void>
}

export interface FigureOptions {
  upload: () => Upload | null
  onRefused: (reason: 'type' | 'nowhere') => void
  /** Read each time a picture is drawn, so the language can change. */
  labels: () => { caption: string; uploading: string; failed: string; retry: string; remove: string }
}

declare module '@tiptap/core' {
  interface Storage {
    figure: FigureStorage
  }
}

export const imageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
const SAFE = /^(?:https?:|blob:|data:image\/(?:jpeg|png|webp|gif|avif)[;,]|\/|\.{0,2}\/|[^:]*$)/i

const number = (value: string | null) => (value && /^\d+$/.test(value) ? Number(value) : null)
const attrsFrom = (img: Element | null): Partial<FigureAttrs> | false => {
  const src = img?.getAttribute('src')
  if (!src || !SAFE.test(src)) return false
  return { src, alt: img!.getAttribute('alt'), width: number(img!.getAttribute('width')), height: number(img!.getAttribute('height')) }
}

export const Figure = Node.create<FigureOptions, FigureStorage>({
  name: 'figure',
  group: 'block',
  content: 'inline*',
  isolating: true,
  draggable: true,

  addOptions: () => ({
    upload: () => null,
    onRefused: () => {},
    labels: () => ({ caption: 'Caption', uploading: 'Uploading…', failed: 'The picture did not arrive.', retry: 'Try again', remove: 'Remove' }),
  }),
  addStorage: () => ({ jobs: new Map(), files: new Map(), listeners: new Set() }),

  addAttributes: () => ({
    src: { default: '' },
    alt: { default: null },
    width: { default: null },
    height: { default: null },
    size: { default: 'normal' },
    upload: { default: null },
  }),

  parseHTML: () => [
    {
      tag: 'figure',
      getAttrs: el => {
        const attrs = attrsFrom(el.querySelector('img'))
        const size = el.getAttribute('data-size')
        return attrs && { ...attrs, size: size === 'small' || size === 'wide' ? size : 'normal' }
      },
      contentElement: el => (el as HTMLElement).querySelector<HTMLElement>('figcaption') ?? document.createElement('figcaption'),
    },
    { tag: 'img[src]', getAttrs: el => attrsFrom(el) },
  ],

  renderHTML({ node }) {
    const { src, alt, width, height, size, upload } = node.attrs as FigureAttrs
    const img = ['img', { src, ...(alt === null ? {} : { alt }), ...(width && height ? { width, height } : {}), loading: 'lazy' }] as const
    const figure = { ...(size === 'normal' ? {} : { 'data-size': size }), ...(upload ? { 'data-upload': '' } : {}) }
    return node.content.size ? ['figure', figure, img, ['figcaption', 0]] : ['figure', figure, img]
  },

  addKeyboardShortcuts() {
    const here = () => {
      const { selection } = this.editor.state
      if (selection instanceof NodeSelection && selection.node.type === this.type) return { pos: selection.from, node: selection.node, chosen: true }
      const { $from: at } = selection
      return at.parent.type === this.type ? { pos: at.before(), node: at.parent, chosen: false } : null
    }
    return {
      // Enter leaves the caption: a figure has one line of it.
      Enter: () => {
        const at = here()
        if (!at) return false
        const after = at.pos + at.node.nodeSize
        return this.editor.chain().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).scrollIntoView().run()
      },
      Backspace: () => {
        const at = here()
        const { selection } = this.editor.state
        if (!at || at.chosen || !selection.empty || selection.$from.parentOffset > 0) return false
        return this.editor.commands.setNodeSelection(at.pos)
      },
    }
  },

  addNodeView() {
    const { options, storage } = this
    return ({ node, editor, getPos }) => {
      let current = node
      const dom = document.createElement('figure')
      const img = document.createElement('img')
      const status = document.createElement('div')
      const caption = document.createElement('figcaption')
      status.className = 'sats-upload'
      status.contentEditable = 'false'
      status.setAttribute('role', 'status')
      img.draggable = true
      dom.append(img, status, caption)

      const select = () => {
        const pos = getPos()
        if (pos === undefined) return
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
        editor.view.focus()
      }
      img.onclick = select

      const button = (label: string, run: () => void) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.textContent = label
        b.onclick = run
        return b
      }
      const draw = () => {
        const labels = options.labels()
        caption.dataset.placeholder = labels.caption
        const { src, alt, size, width, height, upload } = current.attrs as FigureAttrs
        if (img.getAttribute('src') !== src) img.src = src
        img.alt = alt ?? ''
        if (width && height) {
          img.width = width
          img.height = height
        }
        if (size === 'normal') delete dom.dataset.size
        else dom.dataset.size = size
        caption.classList.toggle('sats-empty', !current.content.size)

        const job = upload ? storage.jobs.get(upload) : undefined
        dom.classList.toggle('sats-going', job?.state === 'going')
        status.replaceChildren()
        if (job?.state === 'going') status.append(labels.uploading)
        // Without its job the file is gone, as after a reload.
        else if (upload && job?.state !== 'done') {
          status.append(
            labels.failed,
            ...(job ? [button(labels.retry, () => start(editor, options, upload, job.file))] : []),
            button(labels.remove, () => {
              const pos = getPos()
              if (pos !== undefined) editor.commands.deleteRange({ from: pos, to: pos + current.nodeSize })
            }),
          )
        }
      }
      draw()
      storage.listeners.add(draw)

      return {
        dom,
        contentDOM: caption,
        update(next: ProseMirrorNode) {
          if (next.type !== current.type) return false
          current = next
          draw()
          return true
        },
        selectNode: () => dom.classList.add('sats-chosen'),
        deselectNode: () => dom.classList.remove('sats-chosen'),
        stopEvent: (event: Event) => status.contains(event.target as globalThis.Node),
        ignoreMutation: (m: { type: string; target: globalThis.Node }) => m.type !== 'selection' && !caption.contains(m.target) ? true : m.type === 'attributes',
        destroy: () => storage.listeners.delete(draw),
      }
    }
  },

  addProseMirrorPlugins() {
    const { editor, options, storage, type } = this
    const imagesIn = (data: DataTransfer | null) => [...(data?.files ?? [])].filter(f => f.type.startsWith('image/'))
    return [
      new Plugin({
        // A redo can bring back a figure whose file has arrived in the meantime.
        appendTransaction(transactions, _old, state) {
          if (!transactions.some(tr => tr.docChanged)) return null
          const tr = state.tr
          state.doc.descendants((node, pos) => {
            const job = node.type === type && node.attrs.upload ? storage.jobs.get(node.attrs.upload) : undefined
            if (job?.state === 'done') tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: job.src, upload: null })
          })
          return tr.docChanged ? tr.setMeta('addToHistory', false) : null
        },
        props: {
          // Typing on a chosen picture goes to its caption. It must not replace the picture.
          handleTextInput(view, _from, _to, text) {
            const { selection, doc, tr } = view.state
            if (!(selection instanceof NodeSelection) || selection.node.type !== type) return false
            const end = selection.to - 1
            view.dispatch(tr.setSelection(TextSelection.create(doc, end)).insertText(text).scrollIntoView())
            return true
          },
          handlePaste(_view, event) {
            const files = imagesIn(event.clipboardData)
            if (!files.length) return false
            // Word and Excel also put a picture of the text on the clipboard. The text is what was meant.
            const html = new DOMParser().parseFromString(event.clipboardData!.getData('text/html'), 'text/html')
            if (html.body.textContent!.trim()) return false
            insertImages(editor, files)
            return true
          },
          handleDrop(view, event, _slice, moved) {
            const files = imagesIn(event.dataTransfer)
            if (moved || !files.length) return false
            event.preventDefault()
            insertImages(editor, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
            return true
          },
        },
      }),
    ]
  },
})

const figureOptions = (editor: Editor) =>
  editor.extensionManager.extensions.find(e => e.name === 'figure')!.options as FigureOptions

function measure(src: string): Promise<{ width: number | null; height: number | null }> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth || null, height: img.naturalHeight || null })
    img.onerror = () => resolve({ width: null, height: null })
    img.src = src
  })
}

function change(editor: Editor, upload: string, attrs: Partial<FigureAttrs>) {
  if (editor.isDestroyed) return
  const tr = editor.state.tr.setMeta('addToHistory', false)
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'figure' && node.attrs.upload === upload) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs })
  })
  if (tr.docChanged) editor.view.dispatch(tr)
}

function start(editor: Editor, options: FigureOptions, id: string, file: File) {
  const { jobs, files, listeners } = editor.storage.figure
  const send = options.upload()
  const job: Job = { file, state: 'going', controller: new AbortController() }
  jobs.set(id, job)
  const tell = () => listeners.forEach(draw => draw())
  tell()
  Promise.resolve()
    .then(() => {
      if (!send) throw new Error('No upload function')
      return send(file, { signal: job.controller.signal })
    })
    .then(src => {
      if (typeof src !== 'string' || !SAFE.test(src) || !src) throw new Error('The upload gave no usable address')
      job.state = 'done'
      job.src = src
      files.set(src, file)
      change(editor, id, { src, upload: null })
    })
    .catch(() => {
      job.state = 'failed'
    })
    .finally(tell)
}

/** Puts pictures in the text at once, and sends them to the host in the background. */
export function insertImages(editor: Editor, files: File[], pos?: number, replace = false) {
  const options = figureOptions(editor)
  const usable = files.filter(f => imageTypes.includes(f.type))
  if (usable.length < files.length) options.onRefused('type')
  if (!usable.length) return
  if (!options.upload()) return options.onRefused('nowhere')

  const nodes = usable.map(file => {
    const upload = crypto.randomUUID()
    const preview = URL.createObjectURL(file)
    void measure(preview).then(size => change(editor, upload, size))
    start(editor, options, upload, file)
    return { type: 'figure', attrs: { src: preview, upload } }
  })
  const { selection, doc } = editor.state
  if (replace && selection instanceof NodeSelection && selection.node.type.name === 'figure') {
    const { from, node } = selection
    const attrs = { ...node.attrs, ...nodes[0].attrs, alt: null, width: null, height: null }
    editor.view.dispatch(editor.state.tr.setNodeMarkup(from, undefined, attrs).setSelection(NodeSelection.create(doc, from)))
    return
  }
  const at = doc.resolve(pos ?? selection.to)
  // Between blocks: a paragraph is not cut in two by a picture dropped on it.
  const depth = Math.min(1, at.depth)
  const empty = depth && at.node(1).type.name === 'paragraph' && !at.node(1).content.size
  const where = !depth ? at.pos : empty ? { from: at.before(1), to: at.after(1) } : at.after(1)
  editor.chain().insertContentAt(where, nodes).run()
  const from = typeof where === 'number' ? where : where.from
  const placed = editor.state.doc.nodeAt(from)
  if (placed?.type.name === 'figure') editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from + 1)).scrollIntoView())
  editor.view.focus()
}

/** The figure that is chosen, or whose caption the cursor is in. */
export function currentFigure(editor: Editor): { pos: number; attrs: FigureAttrs } | null {
  const { selection } = editor.state
  if (selection instanceof NodeSelection && selection.node.type.name === 'figure') return { pos: selection.from, attrs: selection.node.attrs as FigureAttrs }
  const { $from: at } = selection
  return at.parent.type.name === 'figure' ? { pos: at.before(), attrs: at.parent.attrs as FigureAttrs } : null
}

export function setFigure(editor: Editor, pos: number, attrs: Partial<FigureAttrs>) {
  const node = editor.state.doc.nodeAt(pos)
  if (node?.type.name === 'figure') {
    const { selection } = editor.state
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs })
    if (selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, pos))
    editor.view.dispatch(tr)
  }
}

/** Positions of the pictures nobody has written an alt text for. */
export function missingAlt(doc: ProseMirrorNode): number[] {
  const found: number[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'figure' && node.attrs.alt === null) found.push(pos)
  })
  return found
}

/** The picture itself, if it can be had without asking another server. */
export function imageBlob(editor: Editor, src: string): Blob | null {
  const known = editor.storage.figure.files.get(src)
  if (known) return known
  const data = /^data:(image\/[a-z]+);base64,(.+)$/i.exec(src)
  if (!data) return null
  const bytes = Uint8Array.from(atob(data[2]), c => c.charCodeAt(0))
  return new Blob([bytes], { type: data[1] })
}
