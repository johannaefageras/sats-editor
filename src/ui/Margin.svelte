<!-- What stands in the margin: a plus, and six dots to move a block by. -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
  import { NodeSelection, Selection } from '@tiptap/pm/state'
  import { onMount, tick, untrack } from 'svelte'
  import type { Action } from '../core/action.ts'
  import type { Block } from '../core/blocks.ts'
  import type { Labels } from '../core/labels/index.ts'
  import { convertUnit, heldAt, listOf, moveUnit, unitAt, type Unit } from '../core/units.ts'
  import { frame, scroller } from './frame.ts'
  import Icon from './Icon.svelte'
  import { EASE, Room, copyOf, drift, glide, settle, time } from './motion.ts'

  let { editor, version, focused, page, labels, uid, blocks, current, actions, hidden, top, foot, menu = $bindable(null), dragging = $bindable(false), onadd, onmoved }: {
    editor: Editor
    /** Goes up with every change in the document or the selection. */
    version: number
    focused: boolean
    page: HTMLElement
    labels: Labels
    uid: string
    /** What text can be turned into. */
    blocks: Block[]
    /** Id of the kind of block the cursor is in. */
    current: string
    actions: (unit: Unit) => Action[]
    hidden: boolean
    /** Heights of what covers the text at the top and at the bottom. */
    top: number
    foot: number
    /** Where the block with an open menu is. */
    menu?: number | null
    /** While something is moved, other menus stay away. */
    dragging?: boolean
    onadd: (unit: Unit, above: boolean) => void
    onmoved: () => void
  } = $props()

  const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high))

  let controls = $state<HTMLElement>()
  let grip = $state<HTMLElement>()
  let menuEl = $state<HTMLElement>()
  let hovered = $state.raw<{ doc: ProseMirrorNode; pos: number } | null>(null)
  let at = $state<{ x: number; y: number; stacked: boolean; over: boolean }>()
  let mark = $state<{ x: number; y: number; w: number; h: number }>()
  let menuAt = $state<{ x: number; y: number }>()
  /** The handle fades in where it belongs, and glides from there. */
  let here = $state(false)

  /* Which block: the one with an open menu, the one under the pointer, or the one with the cursor */

  const unit = $derived.by(() => {
    void version
    const { state } = editor
    if (menu !== null) return heldAt(state, menu)
    if (hovered?.doc === state.doc) return unitAt(state.doc, hovered.pos)
    return focused ? unitAt(state.doc, state.selection.$head.pos) : null
  })
  const held = $derived((void version, unit && heldAt(editor.state, unit.from)))
  const list = $derived((void version, unit && listOf(editor.state.doc, unit)))
  const isText = $derived(!!unit && !['figure', 'table'].includes(unit.node.type.name))

  const own = $derived((void version, unit && menu !== null ? actions(held ?? unit) : []))

  /** The column the text stands in, without the wide pictures. */
  function column() {
    const text = editor.view.dom
    const box = text.getBoundingClientRect()
    const measure = parseFloat(getComputedStyle(text).getPropertyValue('--measure')) * parseFloat(getComputedStyle(document.documentElement).fontSize)
    const width = Math.min(box.width, measure || box.width)
    const left = box.left + (box.width - width) / 2
    return { left, right: left + width }
  }

  interface Box { top: number; bottom: number; left: number; right: number }
  /** Where things were when the dragging began, seen from the page. After that they move about. */
  let still: Map<Element, Box> | null = null
  const boxOf = (el: Element): Box => still?.get(el) ?? el.getBoundingClientRect()

  /** The outermost block at a height. They come one after the other, so halve the pile until one is left. */
  function outer(y: number): HTMLElement | null {
    const text = editor.view.dom
    const all = [...text.children].filter(el => !/ProseMirror-(widget|gapcursor)/.test(el.className)) as HTMLElement[]
    let low = 0
    let high = all.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (boxOf(all[middle]).bottom < y) low = middle + 1
      else high = middle
    }
    const [before, here] = [all[low - 1], all[low]]
    if (!before) return here ?? null
    const gap = boxOf(here).top - y
    return gap > 0 && y - boxOf(before).bottom < gap ? before : here
  }

  /** The item at that height, if the block is or holds a list. */
  function inner(el: HTMLElement, y: number): HTMLElement {
    if (el.matches('.table-scroll')) return el
    const items = [...el.querySelectorAll('li')].map(li => ({ li, box: boxOf(li) }))
    const found = items.filter(({ box }) => box.top <= y && y <= box.bottom).at(-1)
    if (found) return found.li
    if (!items.length || !el.matches('ul, ol')) return el
    const far = ({ box }: (typeof items)[0]) => Math.max(box.top - y, y - box.bottom)
    return items.reduce((a, b) => (far(b) <= far(a) ? b : a)).li
  }

  function unitOf(el: HTMLElement) {
    const { state, view } = editor
    const inside = state.doc.resolve(view.posAtDOM(el, 0))
    return unitAt(state.doc, el.matches('li') || !inside.depth ? inside.pos : inside.before(1))
  }

  const elementAt = (pos: number) => editor.view.nodeDOM(pos) as HTMLElement | null

  function hover(event: PointerEvent) {
    if (event.pointerType === 'touch' || drag || menu !== null || event.buttons) return
    if ((event.target as Element).closest('.sats-margin, .sats-float')) return
    const { left, right } = column()
    const el = outer(event.clientY)
    const box = el?.getBoundingClientRect()
    const near = box && event.clientY > box.top - 24 && event.clientY < box.bottom + 24 && event.clientX > Math.min(left, box.left) - 90 && event.clientX < Math.max(right, box.right) + 16
    const pos = near ? unitOf(inner(el!, event.clientY))?.from : undefined
    if (pos === undefined) hovered = null
    else if (hovered?.pos !== pos || hovered.doc !== editor.state.doc) hovered = { doc: editor.state.doc, pos }
  }

  /* Where to stand */

  /** Where a block is going to be, if it is on its way. */
  function goal(el: HTMLElement | null) {
    if (!el) return null
    const { top, bottom, left, right } = el.getBoundingClientRect()
    const off = drift(el, editor.view)
    return { top: top - off, bottom: bottom - off, left, right }
  }

  function rect({ from, to }: Unit) {
    const before = editor.state.doc.resolve(to).nodeBefore
    const first = goal(elementAt(from))
    const last = goal(elementAt(before ? to - before.nodeSize : from))
    return first && last ? { top: first.top, bottom: last.bottom, left: Math.min(first.left, last.left), right: Math.max(first.right, last.right) } : null
  }

  function place() {
    if (editor.isDestroyed || !unit || hidden || drag) return
    const box = page.getBoundingClientRect()
    const block = rect(unit)
    if (!block) return
    const { left, right } = column()
    // In the middle of the first line, however large it is.
    let line = block.top + 18
    if (unit.node.type.name !== 'figure') {
      const letter = editor.view.coordsAtPos(Selection.near(editor.state.doc.resolve(unit.from + 1)).from, 1)
      line = (letter.top + letter.bottom) / 2 - drift(elementAt(unit.from), editor.view)
    }
    const edge = Math.min(left, block.left)
    const stacked = left - box.left < 64
    const x = edge - box.left - (stacked ? 29 : 62)
    at = { x: Math.round(Math.max(3, x)), y: Math.round(line - box.top - 14), stacked, over: x < 3 }
    if (!here) void tick().then(() => { if (controls?.getBoundingClientRect() && unit && !hidden) here = true })
    const all = held && menu !== null ? rect(held) : null
    mark = all ? roomFor({ top: all.top - box.top, bottom: all.bottom - box.top, left: Math.min(left, all.left) - box.left, right: Math.max(right, all.right) - box.left }) : undefined
    if (menuEl && grip) {
      // Where the handle is going to be: it can be on its way.
      const start = { x: box.left + at.x + (stacked ? 0 : 29), y: box.top + at.y }
      const from = { left: start.x, top: start.y, bottom: start.y + 28 }
      const { offsetWidth: w, offsetHeight: h } = menuEl
      // Beside the text if the margin is wide enough, so that one sees what one changes.
      const beside = box.left + at.x - w - 8
      menuAt =
        beside > 8
          ? { x: beside, y: clamp(from.top - 4, 8, innerHeight - h - 8) }
          : { x: clamp(from.left, 8, innerWidth - w - 8), y: from.bottom + 6 + h < innerHeight - 8 ? from.bottom + 6 : from.top - h - 6 > 8 ? from.top - h - 6 : clamp(from.bottom + 6, 8, innerHeight - h - 8) }
    }
  }

  $effect(() => {
    void [unit, held, menu, labels, hidden]
    untrack(() => {
      if (!unit || hidden) here = false
      void tick().then(place)
    })
  })
  onMount(() => {
    const leave = () => { if (!drag) hovered = null }
    page.addEventListener('pointermove', hover)
    page.addEventListener('pointerleave', leave)
    // Pictures arrive, sliders are pulled, windows change.
    const size = new ResizeObserver(place)
    size.observe(editor.view.dom)
    return () => {
      page.removeEventListener('pointermove', hover)
      page.removeEventListener('pointerleave', leave)
      size.disconnect()
      cancelAnimationFrame(rolling)
      drag?.lift.remove()
    }
  })

  /*
    Moving with the pointer. Not the browser's own dragging, which phones do not have. The block is
    lifted and goes with the pointer, and the others make room where it would land.
  */

  interface Drag {
    unit: Unit
    doc: ProseMirrorNode
    els: HTMLElement[]
    /** Where it was taken, and how far it is from there to the next. */
    home: Box
    pitch: number
    lift: HTMLElement
    /** Height of the pointer on the page at the start. */
    grab: number
    target: number | null
    slot: { x: number; y: number; w: number; h: number }
  }

  let drag = $state.raw<Drag | null>(null)
  let offset = $state.raw({ x: 0, y: 0 })
  $effect(() => { dragging = drag !== null })
  const room = new Room()
  let away: Animation[] = []
  let press: { x: number; y: number } | null = null
  let last = { x: 0, y: 0 }
  let dragged = false
  let rolling = 0

  function down(event: PointerEvent) {
    if (event.button || !unit) return
    dragged = false
    press = { x: event.clientX, y: event.clientY }
    grip!.setPointerCapture(event.pointerId)
  }

  function move(event: PointerEvent) {
    if (!press) return
    last = { x: event.clientX, y: event.clientY }
    if (!drag) {
      if (Math.hypot(last.x - press.x, last.y - press.y) < 5 || !held) return
      menu = null
      dragged = true
      lift(held)
      rolling = requestAnimationFrame(roll)
    }
    aim()
  }

  function lift(unit: Unit) {
    settle(editor.view)
    const origin = page.getBoundingClientRect()
    const boxes = new Map<Element, Box>()
    const measure = (el: Element) => {
      const { top, bottom, left, right } = el.getBoundingClientRect()
      boxes.set(el, { top: top - origin.top, bottom: bottom - origin.top, left: left - origin.left, right: right - origin.left })
      if (el.matches('ul, ol, li, aside, blockquote')) for (const child of el.children) measure(child)
    }
    for (const el of editor.view.dom.children) measure(el)

    const els: HTMLElement[] = []
    editor.state.doc.nodesBetween(unit.from, unit.to, (_, pos) => {
      if (pos < unit.from) return true
      els.push(elementAt(pos)!)
      return false
    })
    still = boxes
    const [first, end] = [boxOf(els[0]), boxOf(els.at(-1)!)]
    const home = { top: first.top, bottom: end.bottom, left: Math.min(...els.map(el => boxOf(el).left)), right: Math.max(...els.map(el => boxOf(el).right)) }
    const [prev, next] = [els[0].previousElementSibling, els.at(-1)!.nextElementSibling]
    const pitch = next ? boxOf(next).top - home.top : prev ? home.bottom - boxOf(prev).bottom : home.bottom - home.top + 16

    const card = document.createElement('div')
    card.className = 'sats-lift'
    card.inert = true
    // The number or the dot before an item goes along.
    const left = Math.min(home.left - 8 - (unit.item ? 28 : 0), reach())
    const [width, height] = [home.right - left - 8, home.bottom - home.top]
    card.style.cssText = `left:${left}px;top:${home.top - 4}px;width:${width + 16}px;height:${Math.min(height + 8, 260)}px`
    if (height + 8 > 260) card.classList.add('sats-tall')
    const copy = copyOf(editor.view, els)
    copy.style.cssText = `position:absolute;left:0;top:0;width:${editor.view.dom.getBoundingClientRect().width}px`
    card.append(copy)
    page.append(card)
    // The copy goes exactly on top of what it is a copy of.
    const seen = copy.querySelector('li') ?? copy.firstElementChild!.firstElementChild!
    const is = seen.getBoundingClientRect()
    copy.style.left = `${origin.left + first.left - is.left}px`
    copy.style.top = `${origin.top + first.top - is.top}px`
    copy.querySelectorAll('.table-scroll').forEach((el, i) => (el.scrollLeft = els.filter(e => e.matches('.table-scroll'))[i]?.scrollLeft ?? 0))
    card.animate([{ boxShadow: '0 0 0 transparent, 0 0 0 transparent, 0 0 0 transparent' }, {}], time(180))
    away = els.map(el => el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 0, fill: 'forwards' }))
    drag = { unit, doc: editor.state.doc, els, home, pitch, lift: card, grab: press!.y - origin.top, target: null, slot: roomFor(home) }
  }

  /** Left of the dots, on the page. What is held reaches around them, so that they are part of it. */
  const reach = () => (at?.x ?? 0) + (at?.stacked ? 0 : 29) - 2
  const slotAt = ({ top, bottom, left, right }: Box) => ({ x: left - 8, y: top - 4, w: right - left + 16, h: bottom - top + 8 })
  const roomFor = (box: Box) => slotAt({ ...box, left: Math.min(box.left, reach() + 8) })

  /** Where it would land, by the edge that goes first. */
  function aim() {
    if (!drag) return
    const { unit: moving, els, home, lift: card } = drag
    if (editor.state.doc !== drag.doc) return land(null)
    const origin = page.getBoundingClientRect()
    offset = { x: clamp((last.x - press!.x) * 0.15, -14, 14), y: last.y - origin.top - drag.grab }
    card.style.transform = `translate(${offset.x}px, ${offset.y}px)`

    const y = offset.y > 0 ? home.bottom + offset.y : home.top + offset.y
    const over = outer(y)
    if (!over) return
    let el = moving.item ? inner(over, y) : over
    const nested = el.matches('li') ? el.querySelector<HTMLElement>(':scope > :is(ul, ol)') : null
    // An item with a list in it: its upper half is before it, its lower half is first in that list.
    let before = y < (boxOf(el).top + (nested ? boxOf(nested).top : boxOf(el).bottom)) / 2
    let beside = before ? el.previousElementSibling : el.nextElementSibling
    if (moving.item && !el.matches('li') && beside?.tagName === els[0].parentElement!.tagName) {
      // Next to a list of its kind an item goes into it, first or last.
      el = (before ? beside.lastElementChild : beside.firstElementChild) as HTMLElement
      before = !before
      beside = null
    }
    const there = els.some(own => own.contains(el)) ? null : unitOf(el)
    const box = boxOf(el)
    let target = !there ? null : before ? there.from : nested ? editor.view.posAtDOM(nested, 0) : there.to
    if (target === null || !moveUnit(editor.state, moving, target)) target = null
    if (target === drag.target) return

    const wanted = new Map<HTMLElement, number>()
    let slot = roomFor(home)
    if (target !== null) {
      const height = home.bottom - home.top
      // An item that leaves its list gets the air that is between blocks.
      const out = moving.item && !el.matches('li')
      const pitch = out ? height + (beside ? Math.abs(before ? box.top - boxOf(beside).bottom : boxOf(beside).top - box.bottom) : 16) : drag.pitch
      const edge = before ? box.top : nested ? boxOf(nested).top : box.bottom
      const after = !before && !nested
      const under = edge > home.top
      const [low, high, by] = under ? [home.bottom, edge, -pitch] : [edge, home.top, pitch]
      const visit = (el: Element) => {
        const box = still!.get(el)
        if (!box || els.includes(el as HTMLElement) || box.bottom <= low + 1 || box.top >= high - 1) return
        if (box.top >= low - 1 && box.bottom <= high + 1) wanted.set(el as HTMLElement, by)
        else for (const child of el.children) visit(child)
      }
      for (const el of editor.view.dom.children) visit(el)
      const top = under ? (after ? edge - height : edge - pitch) : after ? edge + pitch - height : edge
      const sides = column()
      const item = nested?.querySelector('li') ?? (el.matches('li') ? el : null)
      slot = (moving.item && item ? slotAt : roomFor)({ top, bottom: top + height, left: !moving.item ? home.left : item ? boxOf(item).left - 24 : sides.left - origin.left, right: !moving.item ? home.right : sides.right - origin.left })
    }
    room.make(wanted)
    drag = { ...drag, target, slot }
  }

  /** Near the edge of what can be seen, the page rolls. */
  function roll() {
    if (!drag) return
    const zone = 56
    const seen = frame(page)
    const up = last.y - (seen.top + top + zone)
    const low = last.y - (seen.bottom - foot - zone)
    const by = up < 0 ? Math.max(up, -zone) / 4 : low > 0 ? Math.min(low, zone) / 4 : 0
    if (by) {
      ;(scroller(page) ?? window).scrollBy(0, by)
      aim()
    }
    rolling = requestAnimationFrame(roll)
  }

  /** Sets it down where there is room, or back where it was. */
  function land(tr: ReturnType<typeof moveUnit>) {
    const done = drag
    press = null
    cancelAnimationFrame(rolling)
    if (!done) return
    const { lift: card, unit, doc, home } = done
    const nodes = doc.slice(unit.from, unit.to).content.content
    const from = card.style.transform
    drag = null
    offset = { x: 0, y: 0 }
    still = null
    const now = glide(
      editor.view,
      () => {
        room.close()
        away.forEach(run => run.cancel())
        if (!tr) return
        hovered = null
        // Where the browser does not hold on to what is seen, ProseMirror does it by rolling the page. Here nothing should jump.
        const box = scroller(page) ?? document.scrollingElement!
        const { scrollTop } = box
        editor.view.dispatch(tr)
        box.scrollTop = scrollTop
      },
      nodes,
    )
    const origin = page.getBoundingClientRect()
    const to = now.get(nodes[0])?.getBoundingClientRect()
    const goal = to ? `translate(${to.left - origin.left - home.left}px, ${to.top - origin.top - home.top}px)` : 'none'
    const how = { duration: time(220), easing: EASE }
    // The real one waits until the copy has come.
    for (const node of nodes) now.get(node)?.animate([{ opacity: 0 }, { opacity: 0 }], how)
    const gone = () => card.remove()
    card.animate([{ transform: from }, { transform: goal, boxShadow: '0 0 0 transparent' }], { ...how, fill: 'forwards' }).finished.then(gone, gone)
    if (!tr) return
    editor.view.focus()
    onmoved()
  }

  const up = () => land(drag && drag.target !== null ? moveUnit(editor.state, drag.unit, drag.target) : null)

  /** Any other change that moves blocks about. */
  export function smoothly(change: () => void) {
    glide(editor.view, change)
  }

  /* The menu */

  async function open(byKey: boolean) {
    if (menu !== null) return close()
    if (!unit) return
    const { from } = unit
    const { state, view } = editor
    const { selection } = state
    // What the menu does, it does where the cursor is.
    if (!held || selection.from < held.from || selection.to > held.to) {
      view.dispatch(state.tr.setSelection(unit.node.type.name === 'figure' ? NodeSelection.create(state.doc, from) : Selection.near(state.doc.resolve(from + 1))))
    }
    if (!byKey && !matchMedia('(pointer: coarse)').matches) view.focus()
    menuAt = undefined
    menu = from
    await tick()
    menuEl?.showPopover()
    place()
    if (byKey) {
      await tick()
      menuEl?.querySelector('button')?.focus()
    }
  }

  export function close() {
    menu = null
    editor.view.focus()
  }

  function act(action: Action) {
    if (!action.stays) menu = null
    action.run()
  }

  function turn(block: Block) {
    const what = held!
    menu = null
    convertUnit(editor, what, block)
  }

  function setList(start: number) {
    if (list && Number.isInteger(start)) editor.view.dispatch(editor.state.tr.setNodeAttribute(list.pos, 'start', start))
  }

  const keepFocus = (event: MouseEvent) => {
    if (!(event.target as HTMLElement).closest('input, label')) event.preventDefault()
  }
</script>

<svelte:window
  onresize={place}
  onscrollcapture={() => menu !== null && place()}
  onkeydowncapture={e => { if (e.key === 'Escape' && drag) { e.stopPropagation(); land(null) } }}
  onpointerdown={e => { if (menu !== null && !menuEl?.contains(e.target as Node) && !grip?.contains(e.target as Node)) menu = null }}
/>

{#if mark}<div class="sats-held" style:left="{mark.x}px" style:top="{mark.y}px" style:width="{mark.w}px" style:height="{mark.h}px"></div>{/if}
{#if drag}<div class="sats-slot" style:transform="translate({drag.slot.x}px, {drag.slot.y}px)" style:width="{drag.slot.w}px" style:height="{drag.slot.h}px"></div>{/if}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={['sats-margin', here && 'sats-here', drag && 'sats-dragging', at?.stacked && 'sats-stacked', at?.over && 'sats-over']} inert={!here} bind:this={controls} onmousedown={keepFocus} style:transform="translate({(at?.x ?? 0) + offset.x}px, {(at?.y ?? 0) + offset.y}px)">
  <button type="button" class="sats-plus" aria-label={labels.add} title={labels.addHint} onclick={e => unit && onadd(unit, e.altKey)}><Icon name="plus" /></button>
  <button type="button" class="sats-grip" bind:this={grip} aria-label={labels.handle} title={drag || menu !== null ? undefined : labels.handleHint} aria-expanded={menu !== null} aria-haspopup="true" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={() => land(null)} oncontextmenu={e => press && e.preventDefault()} onclick={e => { if (!dragged) void open(e.detail === 0); dragged = false }}><Icon name="grip" /></button>
</div>

{#if unit && menu !== null}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="sats-float sats-unit" popover="manual" role="group" aria-label={held && held.count > 1 ? labels.held(held.count) : (blocks.find(b => b.id === current)?.label ?? labels.groups.block)} bind:this={menuEl} onmousedown={keepFocus} onkeydown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }} style:left="{menuAt?.x ?? 0}px" style:top="{menuAt?.y ?? 0}px" style:visibility={menuAt ? 'visible' : 'hidden'}>
    {#if isText}
      <div role="group" aria-labelledby="{uid}-turn">
        <span id="{uid}-turn">{labels.turnInto}</span>
        {#each blocks as block (block.id)}
          <button type="button" aria-pressed={block.id === current && held?.count === 1} onclick={() => turn(block)}>{block.label}</button>
        {/each}
      </div>
    {/if}
    <div>
      {#each own as action, i (action.id)}
        {#if action.group !== own[i - 1]?.group}<span>{action.group}</span>{/if}
        <button type="button" aria-pressed={action.pressed} onclick={() => act(action)}>{action.label}</button>
        {#if action.group !== labels.groups.block && own[i + 1]?.group === labels.groups.block}{@render field()}{/if}
      {/each}
    </div>
  </div>
{/if}

{#snippet field()}
  {#if list?.node.type.name === 'orderedList'}
    <label><span>{labels.unit.start}</span><input type="number" step="1" value={list.node.attrs.start ?? 1} onchange={e => setList(e.currentTarget.valueAsNumber)} /></label>
  {/if}
{/snippet}

<style>
  :global(.sats.sats.sats) {
    .sats-margin { position: absolute; left: 0; top: 0; z-index: 4; display: flex; gap: 2px; color: var(--sats-muted); opacity: 0; transition: opacity 0.12s; }
    .sats-margin.sats-here { opacity: 1; transition: opacity 0.12s, transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1); }
    .sats-margin.sats-dragging { transition: none; }
    .sats-margin.sats-stacked { flex-direction: column-reverse; gap: 0; }
    .sats-margin.sats-over { background: var(--sats-paper); border-radius: 6px; }
    .sats-margin button { display: grid; place-items: center; width: 27px; min-height: 28px; padding: 0; transition: background-color 0.12s, color 0.12s, opacity 0.12s; }
    .sats-margin button:hover { color: var(--sats-ink); }
    .sats-margin.sats-dragging .sats-plus { opacity: 0; }
    .sats-grip { cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
    .sats-margin button:is(*, :hover, [aria-expanded='true']):is(*, :hover) { background: none; }
    .sats-margin .sats-grip[aria-expanded='true'], .sats-margin.sats-dragging .sats-grip { color: var(--sats-ink); }
    .sats-margin.sats-dragging .sats-grip { cursor: grabbing; }
    .sats-held, .sats-slot { position: absolute; border-radius: 6px; background: color-mix(in srgb, var(--sats-accent) 9%, transparent); pointer-events: none; }
    .sats-slot { left: 0; top: 0; transition: transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), width 0.2s, height 0.2s; }
    :global(.sats-lift) { position: absolute; z-index: 3; overflow: clip; border-radius: 10px; background: var(--sats-raised); box-shadow: var(--sats-shadow); pointer-events: none; will-change: transform; }
    :global(.sats-lift.sats-tall) { mask-image: linear-gradient(#000 70%, transparent); }
    @media (prefers-reduced-motion: reduce) {
      .sats-margin.sats-here, .sats-margin, .sats-margin button, .sats-slot { transition: none; }
    }

    .sats-unit { position: fixed; inset: auto; margin: 0; padding: 4px; max-width: calc(100vw - 16px); max-height: calc(100dvh - 16px); overflow-y: auto; box-sizing: border-box; gap: 0 4px; background: var(--sats-raised); color: var(--sats-ink); border: 0; outline: 1px solid transparent; border-radius: 10px; box-shadow: var(--sats-shadow); }
    .sats-unit:popover-open { display: flex; }
    .sats-unit > div { display: grid; align-content: start; min-width: 136px; }
    .sats-unit > div + div { border-left: 1px solid var(--sats-line); padding-left: 4px; }
    .sats-unit span { padding: 6px 12px 2px; font-size: 14px; color: var(--sats-muted); }
    .sats-unit button + span { margin-top: 4px; border-top: 1px solid var(--sats-line); padding-top: 8px; }
    .sats-unit button { text-align: left; }
    .sats-unit label { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 36px; padding: 0 6px 0 12px; }
    .sats-unit label span { padding: 0; font-size: inherit; color: inherit; }
    .sats-unit input { font: inherit; font-size: 16px; color: inherit; background: none; border: 1px solid var(--sats-line-strong); border-radius: 6px; width: 64px; height: 32px; padding: 0 6px; box-sizing: border-box; }
    .sats-unit input:focus-visible { outline: 2px solid var(--sats-accent); outline-offset: 1px; }
  }
</style>
