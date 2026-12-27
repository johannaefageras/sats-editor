<svelte:options
  customElement={{
    tag: 'sats-editor',
    shadow: 'none',
    props: {
      value: { type: 'String' },
      for: { type: 'String', attribute: 'for' },
      lang: { type: 'String' },
      locale: { type: 'String' },
      labels: { type: 'Object' },
      typography: { type: 'Object' },
      placeholder: { type: 'String' },
      fonts: { type: 'Array' },
      theme: { type: 'Object' },
      suggest: { type: 'Object' },
      upload: { type: 'Object' },
      describe: { type: 'Object' },
      blocks: { type: 'Array' },
      extensions: { type: 'Array' },
      pinned: { type: 'Boolean' },
    },
  }}
/>

<script lang="ts">
  import type { AnyExtension, Editor } from '@tiptap/core'
  import type { Locale } from 'tiptap-locale-typography'
  import { flushSync, onDestroy, onMount, tick, untrack } from 'svelte'
  import { isMod, shortcut, toAddress, type Action } from '../core/action.ts'
  import { currentBlock, standardBlocks, type Block } from '../core/blocks.ts'
  import { createEditor, review, toHTML, toMarkdown } from '../core/editor.ts'
  import { describe as describeImage, type Describe } from '../core/describe.ts'
  import { currentFigure, imageTypes, insertImages, missingAlt, setFigure, type FigureWidth, type Upload } from '../core/figure.ts'
  import { labelsFor, languageOf, type Labels } from '../core/labels/index.ts'
  import { typographyFor } from '../core/typography/index.ts'
  import type { Suggest } from '../core/review.ts'
  import { changeTable, currentTable, tableElement, type TableAction } from '../core/table.ts'
  import { getSuggestions } from '../core/suggestions.ts'
  import { defaultTheme, systemFonts, themeCSS, type Font, type Theme } from '../core/theme.ts'
  import { convertUnit, duplicateUnit, heldAt, lineBy, listOf, placeOf, removeUnit, selectList, stepUnit, unitAt, type Unit } from '../core/units.ts'
  import { frame } from './frame.ts'
  import Icon, { type IconName } from './Icon.svelte'
  import Margin from './Margin.svelte'
  import { drift } from './motion.ts'
  import Palette from './Palette.svelte'
  import TypePanel from './TypePanel.svelte'

  let {
    value = '',
    for: textareaId = '',
    lang = '',
    locale = '',
    labels: ownLabels = {},
    typography: ownTypography = undefined,
    placeholder = '',
    fonts = systemFonts,
    theme = undefined,
    suggest = null,
    upload = null,
    describe = null,
    blocks: extraBlocks = [],
    extensions = [],
    pinned = false,
  }: {
    value?: string
    for?: string
    lang?: string
    locale?: string
    labels?: Partial<Labels>
    typography?: Locale
    placeholder?: string
    fonts?: Font[]
    theme?: Theme
    suggest?: Suggest | null
    upload?: Upload | null
    describe?: Describe | null
    blocks?: Block[]
    extensions?: AnyExtension[]
    pinned?: boolean
  } = $props()

  const root = $host<HTMLElement>()
  const uid = $props.id()
  const scope = `[data-sats="${uid}"] .sats-text`

  let mountPoint: HTMLDivElement
  let page = $state<HTMLDivElement>()!
  let bubbleEl = $state<HTMLElement>()
  let slashEl = $state<HTMLElement>()
  let editor = $state.raw<Editor>()
  let version = $state(0)
  let focused = $state(false)
  let panel = $state<'type' | 'review' | null>(null)
  let message = $state('')
  let footHeight = $state(0)
  let barHeight = $state(0)
  let palette = $state(false)
  let unitMenu = $state<number | null>(null)
  let dragging = $state(false)
  let margin = $state<Margin>()
  let chosenPin = $state<boolean>()
  let said = $state('')
  let chosenTheme = $state.raw<Theme>()
  let lastHTML = ''

  // Two languages: the one the interface speaks, and the one the text is in.
  const pageLang = document.documentElement.lang
  const labels = $derived(labelsFor(locale || pageLang, ownLabels))
  const textLang = $derived(lang || root.parentElement?.closest('[lang]')?.getAttribute('lang') || pageLang || labels.lang)
  const typography = $derived(ownTypography ?? typographyFor(textLang))
  const language = $derived({ text: languageOf(textLang), ui: labels.lang, typography })

  const isPinned = $derived(chosenPin ?? pinned)
  const activeTheme = $derived(chosenTheme ?? theme ?? defaultTheme(fonts))
  const css = $derived(themeCSS(activeTheme, fonts, scope))
  const blocks = $derived([...standardBlocks(labels, upload ? () => pickImage() : undefined), ...extraBlocks])

  const offered = $derived((void version, editor?.isActive('table') ? blocks.filter(b => b.inTable) : blocks))
  /** What text can become. A table is something new. */
  const kinds = $derived(offered.filter(b => !b.insert))

  // Everything that depends on the document or the selection reads `version`.
  const view = $derived.by(() => {
    void version
    if (!editor) return null
    const { items, active } = getSuggestions(editor.state)
    const { selection } = editor.state
    return {
      block: currentBlock(blocks, editor),
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      href: editor.getAttributes('link').href as string | undefined,
      inCode: editor.isActive('codeBlock'),
      selected: !selection.empty && selection.toJSON().type !== 'node' && editor.state.doc.textBetween(selection.from, selection.to).trim() !== '',
      suggestions: items.length,
      figure: currentFigure(editor),
      table: currentTable(editor),
      missing: missingAlt(editor.state.doc).length,
      reason: items.find(i => i.id === active)?.reason ?? '',
      words: editor.getText().match(/[\p{L}\p{N}]+(?:[’'\-–\u2060][\p{L}\p{N}]+)*/gu)?.length ?? 0,
    }
  })

  const textarea = () => (textareaId ? (document.getElementById(textareaId) as HTMLTextAreaElement | null) : null)
  const emit = (name: string, detail: unknown) => root.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }))

  onMount(() => {
    const field = textarea()
    if (field) field.hidden = true
    editor = createEditor({
      element: mountPoint,
      content: field?.value || value,
      labels: () => labels,
      lang: () => textLang,
      typography: () => typography,
      placeholder: () => placeholder,
      extensions,
      onUpdate: () => {
        lastHTML = toHTML(editor!)
        const area = textarea()
        if (area) area.value = lastHTML
        emit('change', { html: lastHTML })
      },
      onTransaction: () => {
        // Escape closed the menu for this slash. Once the slash is gone, so is that decision.
        const { doc } = editor!.state
        if (closedAt >= 0 && (closedAt >= doc.content.size || doc.textBetween(closedAt, closedAt + 1) !== '/')) closedAt = -1
        version++
        void tick().then(place)
      },
      onReceipt: receipt => {
        message = labels.receipt(receipt)
        emit('receipt', receipt)
      },
      onTypography: event => emit('typography', event),
      onKeyDown: keydown,
      upload: () => upload,
      onRefusedImage: why => { message = labels.refused[why] },
    })
    lastHTML = toHTML(editor)
    editor.on('focus', () => { focused = true; void tick().then(place) })
    version++
    emit('ready', null)
  })
  onDestroy(() => editor?.destroy())

  // The editor draws its own words, such as the placeholder, only when something happens.
  $effect(() => {
    void [labels, textLang, placeholder]
    untrack(() => {
      if (!editor) return
      editor.storage.figure.listeners.forEach(draw => draw())
      editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false))
    })
  })

  // A new value from the outside, but not the one we just sent out.
  $effect(() => {
    const next = value
    untrack(() => {
      if (editor && next !== lastHTML && !textareaId) editor.commands.setContent(next, { emitUpdate: false })
    })
  })

  export const getHTML = () => (editor ? toHTML(editor) : '')
  export const getMarkdown = () => (editor ? toMarkdown(editor) : '')
  export const getJSON = () => editor?.getJSON()
  export const getCSS = (selector = '.sats-text') => themeCSS(activeTheme, fonts, selector)
  export const getEditor = () => editor

  /* The / menu: what is being searched for */

  let closedAt = $state(-1)
  /** The line that the plus made or found. There the menu opens without a slash. */
  let plusAt = $state(-1)
  let chosen = $state(0)
  let slashAt = $state<{ x: number; y: number }>()

  const slash = $derived.by(() => {
    void version
    if (!editor || !focused) return null
    const { $from: caret, empty } = editor.state.selection
    if (!empty || caret.parent.type.spec.code || !caret.parent.isTextblock) return null
    const before = caret.parent.textBetween(0, caret.parentOffset, '\uFFFC', '\uFFFC')
    const plus = plusAt >= 0 && caret.start() === plusAt && caret.parentOffset === caret.parent.content.size
    const match = plus ? /^()([\p{L}\p{N}]*)$/u.exec(before) : /(?:^|\s)(\/)([\p{L}\p{N}]*)$/u.exec(before)
    if (!match) return null
    const from = caret.pos - match[2].length - match[1].length
    if (!plus && from === closedAt) return null
    const query = match[2].toLowerCase()
    const found = offered.filter(b => `${b.label} ${b.words ?? ''}`.toLowerCase().split(' ').some(word => word.startsWith(query)))
    return found.length ? { from, to: caret.pos, found } : null
  })

  /* The menu over selected text */

  let bubble = $state<{ x: number; y: number }>()
  let blockMenu = $state(false)
  let linkForm = $state(false)
  let altOpen = $state(false)
  let linkError = $state('')
  let href = $state('')

  const quiet = $derived(palette || unitMenu !== null || dragging)
  const bubbleOpen = $derived(!isPinned && !!view?.selected && !view.inCode && !altOpen && (focused || linkForm || blockMenu) && !slash && !quiet)

  /* Tables */

  let tableEl = $state<HTMLElement>()
  let tableAt = $state<{ x: number; y: number }>()
  let tableMore = $state(false)
  let moreUp = $state(false)
  let moreOver = $state(false)
  let moreHeight = $state(400)

  const table = $derived(view?.table && focused && !slash && !quiet ? view.table : null)
  type Choice = { action: TableAction; when: boolean; pressed?: boolean }
  const choices = (...all: Choice[]) => all.filter(choice => choice.when)
  const tableMenu = $derived.by(() => {
    const now = view?.table
    if (!now) return null
    return {
      row: choices(
        { action: 'rowAbove', when: !now.inHeaderRow },
        { action: 'up', when: now.up },
        { action: 'down', when: now.down },
        { action: 'headerRow', when: true, pressed: now.headerRow },
        { action: 'deleteRow', when: !now.lastRow },
      ),
      column: choices(
        { action: 'columnLeft', when: true },
        { action: 'left', when: now.left },
        { action: 'right', when: now.right },
        { action: 'headerColumn', when: true, pressed: now.headerColumn },
        { action: 'deleteColumn', when: !now.lastColumn },
      ),
      whole: choices({ action: 'merge', when: now.merge }, { action: 'split', when: now.split }, { action: 'deleteTable', when: true }),
    }
  })

  $effect(() => {
    if (!table) {
      tableAt = undefined
      tableMore = false
    } else void tick().then(place)
  })

  function doTable(action: TableAction) {
    changeTable(editor!, action)
    if (action !== 'headerRow' && action !== 'headerColumn') tableMore = false
  }

  /* Pictures */

  let filePicker: HTMLInputElement
  let replacing = false
  let figureEl = $state<HTMLElement>()
  let figureAt = $state<{ x: number; y: number }>()
  let altText = $state('')
  let altError = $state('')
  let looking = $state<AbortController>()

  const figure = $derived(view?.figure && (focused || altOpen) && !quiet ? view.figure : null)

  function pickImage(replace = false) {
    replacing = replace
    filePicker.value = ''
    filePicker.click()
  }

  $effect(() => {
    if (!figure) {
      figureAt = undefined
      altOpen = false
    } else void tick().then(place)
  })
  $effect(() => {
    if (!altOpen) looking?.abort()
  })

  async function openAlt() {
    altOpen = true
    altText = figure?.attrs.alt ?? ''
    altError = ''
    await tick()
    place()
    // The box is invisible until it has its place, and what is invisible cannot take focus.
    await tick()
    figureEl?.querySelector('textarea')?.focus()
  }

  function saveAlt(event?: SubmitEvent) {
    event?.preventDefault()
    if (figure && altText.trim()) setFigure(editor!, figure.pos, { alt: altText.trim() })
    altOpen = false
    editor!.commands.focus()
  }

  function decoration(on: boolean) {
    if (!figure) return
    setFigure(editor!, figure.pos, { alt: on ? '' : null })
    if (on) altText = ''
  }

  async function look() {
    if (!describe || !figure) return
    const run = new AbortController()
    looking = run
    altError = ''
    try {
      const text = await describeImage(editor!, describe, figure.pos, run.signal, language.text)
      if (run.signal.aborted) return
      if (text) altText = text
      else altError = labels.altFailed
    } catch (error) {
      if (run.signal.aborted) return
      altError = labels.altFailed
      emit('reviewerror', error)
    } finally {
      if (looking === run) looking = undefined
    }
  }

  function nextMissing() {
    const all = missingAlt(editor!.state.doc)
    const after = all.find(pos => pos > editor!.state.selection.from) ?? all[0]
    // No focus() here: it comes a frame later, and would take the cursor back from the alt text.
    editor!.chain().setNodeSelection(after).scrollIntoView().run()
    void openAlt()
  }

  function place() {
    if (!editor || editor.isDestroyed) return
    const { view } = editor
    // Blocks can be on their way. The menus go to where they will be.
    const goal = <T extends { top: number; bottom: number; left: number; right: number }>(at: T, el: Element | null | undefined) => {
      const off = drift(el, view)
      return { left: at.left, right: at.right, top: at.top - off, bottom: at.bottom - off }
    }
    const letter = (pos: number, side?: number) => {
      const { node } = view.domAtPos(pos)
      return goal(view.coordsAtPos(pos, side), node instanceof Element ? node : node.parentElement)
    }
    const box = page.getBoundingClientRect()
    // What can be seen of the text: a menu that goes outside is turned the other way.
    const seen = frame(page)
    const floor = Math.min(seen.bottom - footHeight, box.bottom)
    const ceiling = Math.max(seen.top + (isPinned ? barHeight : 0), box.top)
    if (bubbleOpen && bubbleEl) {
      const { from, to } = editor.state.selection
      const a = letter(from)
      const b = letter(to, -1)
      const { offsetWidth: w, offsetHeight: h } = bubbleEl
      // Phones put their own menu above the selection.
      const below = matchMedia('(pointer: coarse)').matches || a.top - h - 10 < ceiling
      const middle = a.top === b.top ? (a.left + b.right) / 2 : a.left + w / 2
      bubble = {
        x: Math.max(8, Math.min(middle - box.left - w / 2, box.width - w - 8)),
        y: (below ? b.bottom + 10 : a.top - h - 10) - box.top,
      }
    }
    if (table && tableEl) {
      const el = tableElement(editor, table.pos)
      if (el) {
        const at = goal(el.getBoundingClientRect(), el)
        const { offsetWidth: w, offsetHeight: h } = tableEl
        // Under the table. Under a long one there is no room, so it stays above the footer.
        const lowest = floor - h - 8
        const y = Math.max(at.top + 8, Math.min(at.bottom + 8, lowest))
        tableAt = { x: Math.max(8, Math.min(at.left - box.left, box.width - w - 8)), y: y - box.top }
        const under = floor - y - h - 12
        const above = y - ceiling - 12
        moreUp = above > under
        // Too little room for the longest menu: it takes the place of the buttons as well.
        moreOver = Math.max(above, under) < 270
        moreHeight = Math.max(160, (moreUp ? above : under) + (moreOver ? h : 0))
      }
    }
    if (figure && figureEl) {
      const el = (view.nodeDOM(figure.pos) as HTMLElement | null)?.querySelector('img')
      if (el) {
        const img = goal(el.getBoundingClientRect(), el)
        const { offsetWidth: w, offsetHeight: h } = figureEl
        // The alt text box keeps to the edge: you write about what you see.
        const left = altOpen ? img.right - w + 12 : (img.left + img.right) / 2 - w / 2
        const x = Math.max(8, Math.min(left - box.left, box.width - w - 8))
        // Over the picture if there is room, never above the edge of the editor.
        figureAt = { x, y: Math.max(8, img.top - box.top - h - 8) }
      }
    }
    if (slash && slashEl) {
      const at = letter(slash.from)
      const { offsetWidth: w, offsetHeight: h } = slashEl
      const over = at.bottom + h + 8 > floor && at.top - ceiling > floor - at.bottom
      slashAt = { x: Math.max(8, Math.min(at.left - box.left, box.width - w - 8)), y: (over ? at.top - h - 6 : at.bottom + 6) - box.top }
    }
  }

  $effect(() => {
    if (bubbleOpen) void tick().then(place)
    else {
      bubble = undefined
      if (!isPinned || quiet) blockMenu = linkForm = false
    }
  })

  let linkInput = $state<HTMLInputElement>()

  async function openLink() {
    blockMenu = false
    href = view?.href ?? ''
    linkError = ''
    linkForm = true
    await tick()
    place()
    // The menu is invisible until it has its place.
    await tick()
    linkInput?.focus()
  }

  function saveLink(event: SubmitEvent) {
    event.preventDefault()
    const url = toAddress(href)
    if (!url) {
      linkError = labels.linkBad
      return
    }
    editor!.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
    linkForm = false
  }

  function removeLink() {
    editor!.chain().focus().extendMarkRange('link').unsetLink().run()
    linkForm = false
  }

  /* The / menu: choosing */

  $effect(() => {
    if (slash) {
      void slash.found.length
      chosen = 0
      void tick().then(place)
    } else {
      slashAt = undefined
      plusAt = -1
    }
  })
  $effect(() => {
    // The writer's focus stays in the text, so the text says which choice is current.
    const text = editor?.view.dom
    if (!text) return
    if (slash) {
      text.setAttribute('aria-controls', `${uid}-slash`)
      text.setAttribute('aria-activedescendant', `${uid}-slash-${chosen}`)
    } else {
      text.removeAttribute('aria-controls')
      text.removeAttribute('aria-activedescendant')
    }
  })

  function pick(block: Block) {
    if (!slash) return
    editor!.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run()
    block.run(editor!)
  }

  function keydown(event: KeyboardEvent): boolean {
    // Whoever goes on writing is done with the menu.
    if (unitMenu !== null && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
      unitMenu = null
      if (event.key === 'Escape') return true
    }
    if (event.key === 'Escape' && tableMore) {
      tableMore = false
      return true
    }
    if (event.key === 'Escape' && panel) {
      panel = null
      return true
    }
    if (event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      step(event.key === 'ArrowUp' ? -1 : 1)
      return true
    }
    if (!slash) return false
    const { found } = slash
    if (event.key === 'ArrowDown') chosen = (chosen + 1) % found.length
    else if (event.key === 'ArrowUp') chosen = (chosen - 1 + found.length) % found.length
    else if (event.key === 'Enter' || event.key === 'Tab') pick(found[chosen])
    else if (event.key === 'Escape') {
      if (plusAt >= 0) plusAt = -1
      else closedAt = slash.from
    }
    else return false
    void tick().then(() => slashEl?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }))
    return true
  }

  /* Blocks: what the margin, the block menu and the shortcuts do with them */

  const here = () => heldAt(editor!.state, editor!.state.selection.$head.pos)

  const smoothly = (change: () => void) => (margin ? margin.smoothly(change) : change())

  /** The new place is said out loud. Those who see it do not need it. */
  function moved() {
    const { n, of } = placeOf(editor!.state.doc, editor!.state.selection.$head.pos)
    said = labels.moved(n, of)
  }

  /** In a table it is the row that moves. */
  function step(by: 1 | -1) {
    const row = view?.table
    if (row) {
      const action = by < 0 ? 'up' : 'down'
      if (row[action]) changeTable(editor!, action)
      return
    }
    const unit = here()
    const tr = unit && stepUnit(editor!.state, unit, by)
    if (!tr) return
    smoothly(() => editor!.view.dispatch(tr.scrollIntoView()))
    editor!.view.focus()
    moved()
  }

  function addLine(unit: Unit, above = false) {
    const tr = lineBy(editor!.state, unit, above)
    plusAt = tr.selection.from
    closedAt = -1
    smoothly(() => editor!.view.dispatch(tr.scrollIntoView()))
    editor!.view.focus()
  }

  function unitActions(unit: Unit): Action[] {
    if (!editor) return []
    const { state } = editor
    const group = labels.groups.block
    const send = (tr: ReturnType<typeof stepUnit>) => {
      if (tr) smoothly(() => editor!.view.dispatch(tr))
      editor!.view.focus()
    }
    const alone = unit.count === 1
    const picture = alone && unit.node.type.name === 'figure' ? { pos: unit.from, attrs: unit.node.attrs } : null
    const list = listOf(state.doc, unit)
    return [
      ...(picture ? pictureActions(picture.pos, picture.attrs.size, picture.attrs.alt) : []),
      ...(alone && unit.node.type.name === 'table' && view?.table
        ? (['headerRow', 'headerColumn'] as const).map(id => ({ id, label: labels.table[id], group: labels.tableMenu, pressed: view.table![id], stays: true, run: () => changeTable(editor!, id) }))
        : []),
      ...(list && list.node.childCount > unit.count
        ? [{ id: 'list', label: labels.unit.list, group: blocks.find(b => b.id === (list.node.type.name === 'orderedList' ? 'ordered' : 'bullet'))?.label ?? group, run: () => send(selectList(state, list)) }]
        : []),
      ...([['up', -1], ['down', 1]] as const)
        .filter(([, by]) => stepUnit(state, unit, by))
        .map(([id, by]) => ({ id: `unit-${id}`, label: labels.unit[id], group, words: 'move flytta', keys: `Alt-Shift-Arrow${by < 0 ? 'Up' : 'Down'}`, run: () => { send(stepUnit(state, unit, by)); moved() } })),
      { id: 'duplicate', label: labels.unit.duplicate, group, words: 'copy kopiera', run: () => send(duplicateUnit(state, unit)) },
      { id: 'remove', label: labels.unit.remove, group, words: 'delete remove radera', run: () => send(removeUnit(state, unit)) },
    ]
  }

  function pictureActions(pos: number, size: string, alt: string | null): Action[] {
    const group = labels.imageMenu
    const choose = () => { editor!.commands.setNodeSelection(pos); editor!.view.focus() }
    return [
      ...Object.entries(labels.sizes).map(([id, label]) => ({ id: `size-${id}`, label, group, words: 'size storlek', pressed: size === id, stays: true, run: () => setFigure(editor!, pos, { size: id as FigureWidth }) })),
      { id: 'alt', label: labels.alt, group, words: alt === null ? 'missing saknas' : '', run: () => { choose(); void openAlt() } },
      ...(upload ? [{ id: 'replace', label: labels.replaceImage, group, words: 'replace', run: () => { choose(); pickImage(true) } }] : []),
    ]
  }

  /* The command palette */

  /** Everything that can be done right now. */
  const actions = $derived.by((): Action[] => {
    void version
    const unit = palette && editor && view ? here() : null
    if (!unit || !editor || !view) return []
    const { mark, turn, add, text } = labels.groups
    const one = unitAt(editor.state.doc, unit.from)!
    const all: Action[] = []
    if (view.selected && !view.inCode) {
      all.push(
        { id: 'link', label: labels.link, group: mark, words: 'url address adress', pressed: !!view.href, run: openLink },
        { id: 'bold', label: labels.bold, group: mark, words: 'strong fetstil', keys: 'Mod-B', pressed: view.bold, run: () => editor!.chain().focus().toggleBold().run() },
        { id: 'italic', label: labels.italic, group: mark, words: 'em kursivera', keys: 'Mod-I', pressed: view.italic, run: () => editor!.chain().focus().toggleItalic().run() },
      )
    }
    if (tableMenu) {
      for (const part of ['row', 'column'] as const) {
        const extra: Choice = { action: part === 'row' ? 'rowBelow' : 'columnRight', when: true }
        all.push(...[extra, ...tableMenu[part]].map(({ action, pressed }) => ({ id: `table-${action}`, label: labels.table[action], group: `${labels.tableMenu}: ${labels.table[part].toLowerCase()}`, pressed, run: () => changeTable(editor!, action) })))
      }
      all.push(...tableMenu.whole.map(({ action }) => ({ id: `table-${action}`, label: labels.table[action], group: labels.tableMenu, run: () => changeTable(editor!, action) })))
    }
    const own = unitActions(unit).filter(a => !view.table || a.group === labels.groups.block)
    all.push(...own.filter(a => a.group !== labels.groups.block))
    if (!view.figure) all.push(...kinds.filter(b => b.id !== view.block.id).map(b => ({ id: `turn-${b.id}`, label: b.label, group: turn, words: b.words, run: () => (view.table ? b.run(editor!) : convertUnit(editor!, here()!, b)) })))
    all.push(...blocks.filter(b => b.insert).map(b => ({ id: `add-${b.id}`, label: b.label, group: add, words: b.words, run: () => insertNew(b, one) })))
    all.push(...own.filter(a => a.group === labels.groups.block))
    if (suggest && !working) all.push(...labels.reviews.map((r, i) => ({ id: `review-${i}`, label: r.label, group: labels.review, run: () => void ask(r.instruction) })))
    all.push(
      { id: 'fix', label: labels.fix, group: text, words: 'typografi typography', run: fix },
      { id: 'type', label: labels.type, group: text, words: 'typsnitt font typeface', run: () => { panel = 'type' } },
      ...(editor.can().undo() ? [{ id: 'undo', label: labels.undo, group: text, keys: 'Mod-Z', run: () => editor!.chain().focus().undo().run() }] : []),
      ...(editor.can().redo() ? [{ id: 'redo', label: labels.redo, group: text, keys: 'Mod-Shift-Z', run: () => editor!.chain().focus().redo().run() }] : []),
      { id: 'pin', label: isPinned ? labels.unpin : labels.pin, group: text, words: 'meny menu toolbar verktygsrad', run: () => pin(!isPinned) },
    )
    return all
  })

  /** Something new goes under the block one is in, never into the middle of it. */
  function insertNew(block: Block, unit: Unit) {
    if (block.id !== 'image') editor!.view.dispatch(lineBy(editor!.state, unit))
    block.run(editor!)
  }

  /** An address typed among the commands is a link, if there is something to link. */
  function linkFrom(typed: string): Action | null {
    if (!view?.selected || !/[.:]/.test(typed)) return null
    const url = toAddress(typed)
    return url ? { id: 'link-to', label: labels.linkTo(typed.trim()), group: labels.groups.mark, run: () => editor!.chain().focus().extendMarkRange('link').setLink({ href: url }).run() } : null
  }

  function openPalette() {
    margin?.close()
    blockMenu = linkForm = altOpen = tableMore = false
    if (panel === 'review') panel = null
    palette = true
  }

  async function closePalette(action?: Action) {
    palette = false
    flushSync()
    editor!.view.focus()
    action?.run()
  }

  function rootKey(event: KeyboardEvent) {
    if (!isMod(event) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return
    event.preventDefault()
    if (palette) void closePalette()
    else openPalette()
  }

  /* The menu that stays */

  let barEl = $state<HTMLElement>()

  function pin(on: boolean) {
    blockMenu = linkForm = false
    chosenPin = on
    emit('pin', { pinned: on })
  }

  const tools = $derived(['bullet', 'ordered', 'quote', 'aside', 'table', 'image'].flatMap(id => blocks.find(b => b.id === id && offered.includes(b)) ?? []))

  /* Review */

  let own = $state('')
  let working = $state<AbortController>()

  async function ask(instruction: string) {
    if (!suggest || !editor || !instruction.trim()) return
    const run = new AbortController()
    working = run
    panel = null
    message = labels.reviewWait
    try {
      const n = await review(editor, suggest, instruction.trim(), run.signal, language)
      if (run.signal.aborted) return
      message = n < 0 ? labels.reviewEmpty : n === 0 ? labels.reviewNone : ''
      if (n > 0) editor.view.dom.querySelector('.sats-del')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    } catch (error) {
      if (run.signal.aborted) return
      message = labels.reviewFailed
      emit('reviewerror', error)
    } finally {
      if (working === run) working = undefined
    }
  }

  function stop() {
    working?.abort()
    working = undefined
    message = ''
  }

  function fix() {
    let n = 0
    const heard = (e: Event) => { n = (e as CustomEvent).detail.edits.length }
    root.addEventListener('typography', heard, { once: true })
    editor!.commands.fixTypography()
    root.removeEventListener('typography', heard)
    message = labels.fixed(n)
  }

  function setTheme(next: Theme) {
    chosenTheme = next
    emit('theme', { theme: next, css: themeCSS(next, fonts) })
  }

  /** A click under the text. After a table or a picture there is nothing to put the cursor in, so make a line. */
  function below(event: MouseEvent) {
    if (event.target !== event.currentTarget || !editor) return
    const { doc } = editor.state
    if (!doc.lastChild?.isTextblock || doc.lastChild.type.name === 'figure') editor.commands.insertContentAt(doc.content.size, { type: 'paragraph' })
    editor.commands.focus('end')
    editor.view.focus() // at once: the command waits a frame
  }

  const keepFocus = (event: MouseEvent) => {
    if (!(event.target as HTMLElement).closest('input, textarea, label')) event.preventDefault()
  }
</script>

{#snippet tableButton({ action, pressed }: Choice)}
  <button type="button" aria-pressed={pressed} onclick={() => doTable(action)}>{labels.table[action]}</button>
{/snippet}

{#snippet kindButton()}
  <button type="button" class="sats-kind" aria-expanded={blockMenu} onclick={() => { blockMenu = !blockMenu; linkForm = false; void tick().then(place) }}><span>{view?.block.label}</span><Icon name="down" /></button>
{/snippet}

{#snippet marks()}
  <button type="button" class="sats-b" aria-label={labels.bold} title="{labels.bold} ({shortcut('Mod-B')})" aria-pressed={view?.bold} onclick={() => editor?.chain().focus().toggleBold().run()}>B</button>
  <button type="button" class="sats-i" aria-label={labels.italic} title="{labels.italic} ({shortcut('Mod-I')})" aria-pressed={view?.italic} onclick={() => editor?.chain().focus().toggleItalic().run()}>I</button>
  <button type="button" aria-label={labels.link} title={labels.link} aria-pressed={!!view?.href} disabled={!view?.selected && !view?.href} onclick={openLink}><Icon name="link" /></button>
{/snippet}

{#snippet kindList()}
  <div class="sats-float sats-kinds">
    {#each kinds as block (block.id)}
      <button type="button" aria-pressed={block.id === view?.block.id} onclick={() => { block.run(editor!); blockMenu = false }}>{block.label}</button>
    {/each}
  </div>
{/snippet}

{#snippet linkFields()}
  <form onsubmit={saveLink}>
    <input type="text" inputmode="url" bind:this={linkInput} bind:value={href} oninput={() => (linkError = '')} aria-label={labels.linkAddress} aria-describedby="{uid}-link-error" placeholder={labels.linkExample} onkeydown={e => { if (e.key === 'Escape') { linkForm = false; editor?.commands.focus() } }} />
    <button type="submit">{labels.linkSave}</button>
    {#if view?.href}<button type="button" onclick={removeLink}>{labels.linkRemove}</button>{/if}
    <p id="{uid}-link-error" aria-live="polite">{linkError}</p>
  </form>
{/snippet}

{#snippet toolButton(label: string, icon: IconName, run: () => void, pressed?: boolean, disabled = false)}
  <button type="button" aria-label={label} title={label} aria-pressed={pressed} {disabled} onclick={run}><Icon name={icon} /></button>
{/snippet}

<svelte:window onresize={place} onscrollcapture={() => table && place()} onpointerdown={e => { if (tableMore && !tableEl?.contains(e.target as Node)) tableMore = false; if (isPinned && !barEl?.contains(e.target as Node)) blockMenu = linkForm = false }} />
<svelte:element this={'style'}>{css}</svelte:element>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={['sats', panel === 'type' && 'sats-with-panel']} data-sats={uid} lang={labels.lang} style:--foot="{footHeight}px" onkeydown={rootKey}>
  {#if isPinned && view}
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_interactive_supports_focus -->
    <div class="sats-bar" role="toolbar" aria-label={labels.menu} bind:this={barEl} bind:offsetHeight={barHeight} onmousedown={keepFocus} onkeydown={e => { if (e.key === 'Escape') { blockMenu = linkForm = false; editor?.view.focus() } }}>
      <div class="sats-tools">
        {@render kindButton()}
        {@render marks()}
        <i></i>
        {#each tools as block (block.id)}
          {@render toolButton(block.label, block.id as IconName, () => (block.insert ? insertNew(block, unitAt(editor!.state.doc, editor!.state.selection.head)!) : block.run(editor!)), block.insert ? undefined : view.block.id === block.id)}
        {/each}
        <i></i>
        {@render toolButton(labels.undo, 'undo', () => editor?.chain().focus().undo().run(), undefined, !editor?.can().undo())}
        {@render toolButton(labels.redo, 'redo', () => editor?.chain().focus().redo().run(), undefined, !editor?.can().redo())}
        {@render toolButton(labels.unpin, 'pin', () => pin(false), true)}
      </div>
      {#if blockMenu}{@render kindList()}{/if}
      {#if linkForm}<div class="sats-float sats-linking">{@render linkFields()}</div>{/if}
    </div>
  {/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="sats-page" bind:this={page} onfocusout={e => { focused = page.contains(e.relatedTarget as Node | null) }}>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="sats-sheet" onclick={below}>
      <div class="sats-mount" bind:this={mountPoint}></div>
    </div>

    {#if bubbleOpen && view}
      <!-- svelte-ignore a11y_no_static_element_interactions, a11y_interactive_supports_focus -->
      <div class="sats-float sats-bubble" role="toolbar" bind:this={bubbleEl} onmousedown={keepFocus} style:left="{bubble?.x ?? 0}px" style:top="{bubble?.y ?? 0}px" style:visibility={bubble ? 'visible' : 'hidden'}>
        {#if linkForm}
          {@render linkFields()}
        {:else}
          {@render kindButton()}
          {@render marks()}
          {@render toolButton(labels.pin, 'pin', () => pin(true))}
          {#if blockMenu}{@render kindList()}{/if}
        {/if}
      </div>
    {/if}

    <input class="sats-file" type="file" accept={imageTypes.join(',')} multiple bind:this={filePicker} tabindex="-1" aria-hidden="true" onchange={() => insertImages(editor!, [...(filePicker.files ?? [])].slice(0, replacing ? 1 : undefined), undefined, replacing)} />

    {#if figure}
      <!-- svelte-ignore a11y_no_static_element_interactions, a11y_interactive_supports_focus -->
      <div class="sats-float sats-figure" role="toolbar" aria-label={labels.imageMenu} bind:this={figureEl} onmousedown={keepFocus} style:left="{figureAt?.x ?? 0}px" style:top="{figureAt?.y ?? 0}px" style:visibility={figureAt ? 'visible' : 'hidden'}>
        {#if altOpen}
          <form onsubmit={saveAlt}>
            <label for="{uid}-alt">{labels.altHint}</label>
            <textarea id="{uid}-alt" rows="3" bind:value={altText} aria-describedby="{uid}-alt-error" onkeydown={e => { if (e.key === 'Escape') { altOpen = false; editor?.commands.focus() } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveAlt() } }}></textarea>
            <label class="sats-check"><input type="checkbox" checked={figure.attrs.alt === ''} onchange={e => decoration(e.currentTarget.checked)} />{labels.altDecoration}</label>
            <p id="{uid}-alt-error" aria-live="polite">{altError}</p>
            <div>
              {#if describe}<button type="button" disabled={!!looking} onclick={look}>{looking ? labels.altWait : labels.altSuggest}</button>{/if}
              <button type="submit">{labels.altDone}</button>
            </div>
          </form>
        {:else}
          {#each Object.entries(labels.sizes) as [size, label] (size)}
            <button type="button" aria-pressed={figure.attrs.size === size} onclick={() => setFigure(editor!, figure!.pos, { size: size as FigureWidth })}>{label}</button>
          {/each}
          <button type="button" class={[figure.attrs.alt === null && 'sats-todo']} onclick={openAlt}>{labels.alt}</button>
          {#if upload}<button type="button" onclick={() => { editor?.commands.setNodeSelection(figure!.pos); pickImage(true) }}>{labels.replaceImage}</button>{/if}
          <button type="button" onclick={() => { const { pos } = figure!; editor?.chain().deleteRange({ from: pos, to: pos + editor.state.doc.nodeAt(pos)!.nodeSize }).focus().run() }}>{labels.removeImage}</button>
        {/if}
      </div>
    {/if}

    {#if table}
      <!-- svelte-ignore a11y_no_static_element_interactions, a11y_interactive_supports_focus -->
      <div class="sats-float sats-bubble sats-table" role="toolbar" aria-label={labels.tableMenu} bind:this={tableEl} onmousedown={keepFocus} onkeydown={e => { if (e.key === 'Escape') { tableMore = false; editor?.view.focus() } }} style:left="{tableAt?.x ?? 0}px" style:top="{tableAt?.y ?? 0}px" style:visibility={tableAt ? 'visible' : 'hidden'}>
        <button type="button" onclick={() => doTable('rowBelow')}>{labels.table.rowBelow}</button>
        <button type="button" onclick={() => doTable('columnRight')}>{labels.table.columnRight}</button>
        <button type="button" class="sats-more" aria-expanded={tableMore} onclick={() => (tableMore = !tableMore)}>{labels.tableMore}<Icon name="down" /></button>
        {#if tableMore && tableMenu}
          <div class={['sats-float', 'sats-groups', moreUp && 'sats-up', moreOver && 'sats-over']} style:max-height="{moreHeight}px">
            {#each ['row', 'column'] as const as part (part)}
              <div role="group" aria-labelledby="{uid}-{part}">
                <span id="{uid}-{part}">{labels.table[part]}</span>
                {#each tableMenu[part] as choice (choice.action)}{@render tableButton(choice)}{/each}
              </div>
            {/each}
            <div class="sats-whole">{#each tableMenu.whole as choice (choice.action)}{@render tableButton(choice)}{/each}</div>
          </div>
        {/if}
      </div>
    {/if}

    {#if slash}
      <!-- svelte-ignore a11y_interactive_supports_focus, a11y_click_events_have_key_events -->
      <div class="sats-float sats-slash" id="{uid}-slash" role="listbox" bind:this={slashEl} onmousedown={keepFocus} style:left="{slashAt?.x ?? 0}px" style:top="{slashAt?.y ?? 0}px" style:visibility={slashAt ? 'visible' : 'hidden'}>
        {#each slash.found as block, i (block.id)}
          <div role="option" id="{uid}-slash-{i}" tabindex="-1" aria-selected={i === chosen} onclick={() => pick(block)} onmouseenter={() => (chosen = i)}>{block.label}</div>
        {/each}
      </div>
    {/if}

    {#if editor && page}
      <Margin bind:this={margin} bind:menu={unitMenu} bind:dragging {editor} {version} {focused} {page} {labels} {uid} blocks={kinds} current={view?.block.id ?? ''} actions={unitActions} hidden={palette || altOpen} top={isPinned ? barHeight : 0} foot={footHeight} onadd={addLine} onmoved={moved} />
    {/if}
    <p class="sats-said" aria-live="polite">{said}</p>
  </div>

  {#if palette}<Palette {actions} extra={linkFrom} {labels} {uid} onclose={closePalette} />{/if}

  {#if panel === 'type'}
    <TypePanel theme={activeTheme} {fonts} {labels} {uid} onchange={setTheme} onfix={fix} onclose={() => (panel = null)} />
  {/if}

  <footer bind:offsetHeight={footHeight}>
    {#if view?.suggestions}
      <span class="sats-count" aria-live="polite">{labels.suggestions(view.suggestions)}</span>
      <button type="button" class="sats-icon" aria-label={labels.previous} title={labels.previous} onclick={() => editor?.commands.goToSuggestion(-1)}><Icon name="left" /></button>
      <button type="button" class="sats-icon" aria-label={labels.next} title={labels.next} onclick={() => editor?.commands.goToSuggestion(1)}><Icon name="right" /></button>
      <span class="sats-message" aria-live="polite">{view.reason}</span>
      <button type="button" onclick={() => editor?.chain().acceptAllSuggestions().focus().run()}>{labels.acceptAll}</button>
      <button type="button" onclick={() => editor?.chain().rejectAllSuggestions().focus().run()}>{labels.rejectAll}</button>
    {:else}
      <span class="sats-count">{labels.words(view?.words ?? 0)}</span>
      <button type="button" class="sats-command" aria-haspopup="dialog" aria-label={labels.commands} title={labels.commands} onmousedown={e => e.preventDefault()} onclick={openPalette}><Icon name="search" /><kbd>{shortcut('Mod-K')}</kbd></button>
      <span class="sats-message" aria-live="polite">{message}</span>
      {#if view?.missing}<button type="button" class="sats-missing" onclick={nextMissing}>{labels.altMissing(view.missing)}</button>{/if}
      {#if working}<button type="button" onclick={stop}>{labels.reviewStop}</button>{/if}
      <button type="button" aria-expanded={panel === 'type'} onclick={() => (panel = panel === 'type' ? null : 'type')}>{labels.type}</button>
      {#if suggest && !working}
        <button type="button" aria-expanded={panel === 'review'} onmousedown={e => e.preventDefault()} onclick={() => (panel = panel === 'review' ? null : 'review')}>{labels.review}</button>
      {/if}
    {/if}

    {#if panel === 'review' && suggest && !view?.suggestions}
      <div class="sats-float sats-review" role="group" aria-label={labels.reviewTitle}>
        <p>{labels.reviewTitle}{#if view?.selected}<small>{labels.reviewSelection}</small>{/if}</p>
        <div class="sats-presets">
          {#each labels.reviews as preset (preset.label)}<button type="button" onclick={() => ask(preset.instruction)}>{preset.label}</button>{/each}
        </div>
        <form onsubmit={e => { e.preventDefault(); void ask(own) }}>
          <label for="{uid}-own">{labels.reviewOwn}</label>
          <input id="{uid}-own" type="text" bind:value={own} placeholder={labels.reviewOwnHint} />
          <button type="submit">{labels.reviewGo}</button>
        </form>
      </div>
    {/if}
  </footer>
</div>

<style>
  :global(sats-editor) { display: block; }
  /* Without weight, so that the page can have its own. */
  :global(:where(.sats)) {
    --sats-paper: light-dark(#fff, #1b1015);
    --sats-ink: light-dark(#1c1018, #ffe9f1);
    --sats-accent: light-dark(#d10030, #ff6c88);
    --sats-accent-ink: light-dark(#fff, #1b1015);
    --sats-yes: light-dark(#0a6b3d, #62d69b);
    --sats-muted: color-mix(in srgb, var(--sats-ink) 66%, var(--sats-paper));
    --sats-line: color-mix(in srgb, var(--sats-ink) 14%, transparent);
    --sats-line-strong: color-mix(in srgb, var(--sats-ink) 40%, transparent);
    --sats-hover: color-mix(in srgb, var(--sats-ink) 8%, transparent);
    /* Menus have no line around them. A shadow lifts them, and in the dark, where it is not seen, a lighter surface. */
    --sats-raised: light-dark(var(--sats-paper), color-mix(in srgb, var(--sats-ink) 9%, var(--sats-paper)));
    --sats-shadow: 0 1px 2px light-dark(rgb(0 0 0 / 0.08), rgb(0 0 0 / 0.4)), 0 4px 12px light-dark(rgb(0 0 0 / 0.08), rgb(0 0 0 / 0.35)), 0 14px 36px light-dark(rgb(0 0 0 / 0.14), rgb(0 0 0 / 0.5));
  }
  .sats {
    container-type: inline-size;
    box-sizing: border-box;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    color: var(--sats-ink);
    background: var(--sats-paper);
    font-size: 15px;
    font-weight: 400;
    font-style: normal;
    line-height: 1.4;
    letter-spacing: normal;
    text-align: start;
    text-transform: none;
    text-indent: 0;
  }
  /*
    The editor lives on other people's pages, and they have opinions about buttons. Everything in the
    interface goes back to what the browser says, and then gets its own looks. The class three times over
    is heavier than what pages usually write. The text is left alone: it should look as it will.
  */
  :global(.sats.sats.sats) {
    :global(:is(b, button, dialog, div, fieldset, footer, form, i, input, ins, kbd, label, legend, option, output, p, section, select, small, span, textarea):where(:not(.sats-text, .sats-text *), .sats-suggestion, .sats-suggestion *, .sats-upload, .sats-upload *)) { all: revert; box-sizing: border-box; }

    .sats-page { position: relative; min-width: 0; }
    /* The margin has room for the handle, also on a phone. */
    .sats-sheet { padding: clamp(20px, 5cqi, 56px) clamp(16px, 5cqi, 56px); padding-inline-start: max(34px, min(5cqi, 56px)); min-height: var(--sats-min-height, 320px); cursor: text; }
    .sats-mount :global(.sats-text) { outline: none; white-space: pre-wrap; }
    .sats-mount :global(.sats-text > :first-child) { margin-top: 0; }
    .sats-mount :global(.sats-text a) { color: inherit; text-decoration-color: var(--sats-accent); text-decoration-thickness: 2px; text-underline-offset: 3px; }
    .sats-mount :global(.is-editor-empty:first-child::before) { content: attr(data-placeholder); color: var(--sats-muted); float: left; height: 0; pointer-events: none; }
    .sats-mount :global(del.sats-del) { color: var(--sats-accent); text-decoration-thickness: 2px; }
    .sats-mount :global(del.sats-on) { background: color-mix(in srgb, var(--sats-accent) 14%, transparent); }
    .sats-mount :global(.sats-suggestion) { white-space: normal; user-select: none; }
    .sats-mount :global(.sats-suggestion ins) { color: var(--sats-yes); text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 3px; margin-inline-start: 0.2em; }
    .sats-mount :global(.sats-suggestion.sats-on ins) { background: color-mix(in srgb, var(--sats-yes) 14%, transparent); }
    .sats-mount :global(.sats-suggestion button) { display: inline-grid; place-items: center; width: 26px; height: 26px; min-height: 0; padding: 0; margin: 0 0 0 4px; vertical-align: middle; border: 1px solid currentColor; border-radius: 6px; background: var(--sats-paper); }
    .sats-mount :global(.sats-suggestion svg) { width: 14px; height: 14px; margin: 0; box-sizing: border-box; vertical-align: baseline; fill: none; stroke: currentColor; }
    .sats-mount :global(.sats-suggestion .sats-yes) { color: var(--sats-yes); }
    .sats-mount :global(.sats-suggestion .sats-no) { color: var(--sats-accent); }
    .sats-mount :global(.sats-suggestion button:hover) { background: currentColor; }
    .sats-mount :global(.sats-suggestion button:hover svg) { stroke: var(--sats-paper); }
    .sats-mount :global(.sats-suggestion + .sats-suggestion) { margin-inline-start: 4px; }

    :global(button) { font: inherit; color: inherit; min-height: 36px; padding: 0 12px; border: 1px solid transparent; border-radius: 6px; background: none; cursor: pointer; white-space: nowrap; }
    :global(button:hover) { background: var(--sats-hover); }
    :global(button:is([aria-pressed='true'], [aria-expanded='true']):is(*, :hover)) { background: var(--sats-ink); color: var(--sats-paper); }
    :global(:is(button, input, select):focus-visible) { outline: 2px solid var(--sats-accent); outline-offset: 1px; }

    :global(button:disabled) { opacity: 0.4; cursor: default; background: none; }
    .sats-said { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

    .sats-bar { position: sticky; top: var(--sats-top, 0px); grid-column: 1 / -1; z-index: 6; background: var(--sats-paper); border-bottom: 1px solid var(--sats-line); }
    .sats-tools { display: flex; align-items: center; gap: 2px; padding: 6px clamp(8px, 2cqi, 14px); overflow-x: auto; scrollbar-width: none; }
    .sats-tools > i { flex: none; width: 1px; height: 22px; margin: 0 5px; background: var(--sats-line); }
    .sats-tools > :global(button) { flex: none; min-width: 36px; padding: 0 9px; display: inline-flex; align-items: center; justify-content: center; }
    .sats-tools > :global(button:last-child) { margin-inline-start: auto; }
    .sats-tools > .sats-kind { gap: 4px; justify-content: space-between; min-width: 128px; }
    .sats-bar > .sats-kinds { top: calc(100% - 2px); left: clamp(8px, 2cqi, 14px); }
    .sats-linking { top: calc(100% - 2px); left: clamp(8px, 2cqi, 14px); max-width: calc(100% - 16px); }
    .sats-bar form { display: flex; flex-wrap: wrap; gap: 4px; }
    .sats-bar form p { flex-basis: 100%; margin: 0; padding: 0 6px; color: var(--sats-accent); }
    .sats-bar form p:empty { display: none; }
    .sats-bar input { width: 220px; flex: 1; }

    .sats-float { position: absolute; z-index: 5; background: var(--sats-raised); /* The outline is seen where someone has chosen their own colours. */ border: 0; outline: 1px solid transparent; border-radius: 10px; box-shadow: var(--sats-shadow); padding: 4px; }
    .sats-bubble { display: flex; gap: 2px; max-width: calc(100% - 16px); }
    .sats-bubble > button { min-width: 36px; padding: 0 9px; display: inline-flex; align-items: center; justify-content: center; }
    .sats-bubble .sats-kind { gap: 4px; padding-right: 6px; border-right: 1px solid var(--sats-line); border-radius: 6px 0 0 6px; margin-right: 2px; }
    .sats-b { font-weight: 800 !important; }
    .sats-i { font-style: italic; font-family: Georgia, serif !important; font-size: 17px !important; }
    .sats-kinds { top: calc(100% + 4px); left: 0; display: grid; min-width: 170px; }
    .sats-kinds button { text-align: left; }
    .sats-bubble form { display: flex; flex-wrap: wrap; gap: 4px; }
    .sats-bubble form p { flex-basis: 100%; margin: 0; padding: 0 6px; color: var(--sats-accent); }
    .sats-bubble form p:empty { display: none; }
    .sats-bubble input { width: 200px; flex: 1; }
    input[type='text'] { font: inherit; font-size: 16px; color: inherit; background: none; border: 1px solid var(--sats-line-strong); border-radius: 6px; height: 36px; padding: 0 10px; min-width: 0; }

    .sats-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    .sats-mount :global(figure) { position: relative; }
    .sats-mount :global(figure img) { cursor: pointer; }
    .sats-mount :global(figure.sats-chosen img) { outline: 3px solid var(--sats-accent); outline-offset: 3px; }
    .sats-mount :global(figure.sats-going img) { opacity: 0.45; }
    .sats-mount :global(.sats-upload) { position: absolute; white-space: normal; top: 12px; left: 12px; right: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; width: fit-content; padding: 6px 12px; border-radius: 6px; background: var(--sats-paper); color: var(--sats-ink); font: 15px/1.4 system-ui, sans-serif; letter-spacing: 0; }
    .sats-mount :global(.sats-upload:empty) { display: none; }
    .sats-mount :global(.sats-upload button) { border-color: var(--sats-line-strong); }
    .sats-mount :global(figcaption.sats-empty::before) { content: attr(data-placeholder); color: var(--sats-muted); float: left; height: 0; pointer-events: none; }
    .sats-figure { display: flex; flex-wrap: wrap; gap: 2px; max-width: calc(100% - 16px); }
    .sats-figure button { padding: 0 10px; }
    .sats-figure .sats-todo { color: var(--sats-accent); font-weight: 600; }
    .sats-figure form { display: grid; gap: 8px; width: 320px; max-width: 100%; padding: 8px; }
    .sats-figure textarea { font: inherit; font-size: 16px; color: inherit; background: none; border: 1px solid var(--sats-line-strong); border-radius: 6px; padding: 8px 10px; width: 100%; box-sizing: border-box; resize: vertical; }
    .sats-figure textarea:focus-visible { outline: 2px solid var(--sats-accent); outline-offset: 1px; }
    .sats-figure .sats-check { display: flex; align-items: center; gap: 8px; min-height: 32px; }
    .sats-figure .sats-check input { width: 18px; height: 18px; margin: 0; accent-color: var(--sats-accent); }
    .sats-figure form p { margin: 0; color: var(--sats-accent); }
    .sats-figure form p:empty { display: none; }
    .sats-figure form div { display: flex; justify-content: flex-end; gap: 6px; }
    .sats-figure form button { border-color: var(--sats-line-strong); }
    footer > .sats-missing { color: var(--sats-accent); border-color: currentColor; }

    .sats-table { max-width: calc(100% - 16px); }
    .sats-table .sats-more { gap: 4px; padding-right: 6px; }
    .sats-groups { top: calc(100% + 4px); left: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 0 4px; width: max-content; overflow-y: auto; }
    .sats-groups.sats-up { top: auto; bottom: calc(100% + 4px); }
    .sats-groups.sats-over { top: 0; }
    .sats-groups.sats-up.sats-over { top: auto; bottom: 0; }
    .sats-groups > div { display: grid; align-content: start; }
    .sats-groups span { padding: 6px 12px 2px; font-size: 14px; color: var(--sats-muted); }
    .sats-groups button { text-align: left; }
    .sats-groups .sats-whole { position: sticky; bottom: -4px; grid-column: 1 / -1; display: flex; flex-wrap: wrap; margin: 4px 0 -4px; padding: 4px 0; background: var(--sats-raised); border-top: 1px solid var(--sats-line); }
    .sats-mount :global(.table-scroll .selectedCell) { background: color-mix(in srgb, var(--sats-accent) 16%, transparent); }
    .sats-mount :global(.ProseMirror-gapcursor) { display: none; pointer-events: none; position: absolute; }
    .sats-mount :global(.ProseMirror-gapcursor::after) { content: ''; display: block; position: absolute; top: -2px; width: 20px; border-top: 2px solid var(--sats-ink); }
    .sats-mount :global(.ProseMirror-focused .ProseMirror-gapcursor) { display: block; }

    .sats-slash { min-width: 200px; max-height: 300px; overflow-y: auto; }
    .sats-slash [role='option'] { padding: 8px 12px; border-radius: 5px; cursor: pointer; }
    .sats-slash [aria-selected='true'] { background: var(--sats-ink); color: var(--sats-paper); }

    footer { position: sticky; bottom: 0; grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; padding: 8px clamp(12px, 3cqi, 20px); border-top: 1px solid var(--sats-line); background: var(--sats-paper); z-index: 4; }
    .sats-count { font-variant-numeric: tabular-nums; }
    .sats-message { flex: 1 1 14ch; color: var(--sats-muted); }
    .sats-message:empty { flex-basis: 0; }
    footer > button { border-color: var(--sats-line-strong); }
    footer > .sats-command { display: inline-flex; align-items: center; gap: 8px; border-color: transparent; color: var(--sats-muted); padding: 0 8px; }
    .sats-command kbd { font: inherit; font-size: 14px; }
    @media (pointer: coarse) { .sats-command kbd { display: none; } }
    footer > .sats-icon { min-width: 36px; padding: 0; display: inline-grid; place-items: center; }
    .sats-review { right: clamp(12px, 3cqi, 20px); bottom: calc(100% + 8px); width: min(380px, calc(100% - 24px)); padding: 16px; }
    .sats-review p { margin: 0 0 10px; font-weight: 600; }
    .sats-review small { display: block; font-weight: 400; font-size: 14px; color: var(--sats-muted); }
    .sats-presets { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
    .sats-presets button, .sats-review form button { border-color: var(--sats-line-strong); }
    .sats-review form { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 6px; }
    .sats-review label { grid-column: 1 / -1; }
  }

  .sats:global(.sats.sats) :global(.sats-type.sats-type) { position: sticky; bottom: var(--foot); z-index: 3; max-height: 42dvh; overflow-y: auto; background: var(--sats-paper); border-top: 1px solid var(--sats-line-strong); }
  @media (min-width: 900px) {
    .sats-with-panel { grid-template-columns: minmax(0, 1fr) 280px; }
    .sats:global(.sats.sats) :global(.sats-type.sats-type) { position: relative; bottom: auto; max-height: none; border-top: 0; border-left: 1px solid var(--sats-line); }
  }
</style>
