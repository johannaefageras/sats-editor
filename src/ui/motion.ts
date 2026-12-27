import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'

/*
  Everything here moves with animations and not with styles. A style on a block is a change in the
  text to ProseMirror, and it would draw the block again.
*/

export const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
/** No time at all for those who have asked for less motion. */
export const time = (ms: number) => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms)

const ownDrift = (el: Element) => {
  const { transform } = getComputedStyle(el)
  return transform === 'none' ? 0 : new DOMMatrix(transform).m42
}

/** How far from its real place something is, on its way there. */
export function drift(el: Element | null | undefined, view: EditorView): number {
  let sum = 0
  for (let at = el; at && at !== view.dom && view.dom.contains(at); at = at.parentElement) sum += ownDrift(at)
  return sum
}

interface Spot {
  el: HTMLElement
  top: number
}

/** Where the blocks and the items in lists are. Nodes are the same objects after a move, so they tell which is which. */
function spots(view: EditorView): [ProseMirrorNode, Spot][] {
  const found: [ProseMirrorNode, Spot][] = []
  const { doc } = view.state
  // A book is not worth the wait.
  if (doc.childCount > 600) return found
  const { top } = view.dom.getBoundingClientRect()
  doc.descendants((node, pos, parent) => {
    if (parent === doc || node.type.name === 'listItem') {
      const el = view.nodeDOM(pos)
      if (el instanceof HTMLElement) found.push([node, { el, top: el.getBoundingClientRect().top - top }])
    }
    return !node.isTextblock && node.type.name !== 'table'
  })
  return found
}

const running = new WeakMap<EditorView, Set<Animation>>()

/** Lets everything be where it is going. */
export function settle(view: EditorView) {
  running.get(view)?.forEach(run => run.cancel())
  running.delete(view)
}

/** Makes a change, and lets the blocks glide from where they were seen to where they are now. Some can be left out. */
export function glide(view: EditorView, change: () => void, without: readonly ProseMirrorNode[] = []): Map<ProseMirrorNode, HTMLElement> {
  const before = new Map<ProseMirrorNode, Spot[]>()
  for (const [node, spot] of spots(view)) before.set(node, [...(before.get(node) ?? []), spot])
  settle(view)
  change()
  const all = new Set<Animation>()
  const by = new Map<Element, number>()
  const now = spots(view)
  for (const [node, { el, top }] of now) {
    const was = before.get(node)?.shift()
    if (!was || without.includes(node)) continue
    // An item goes with its list, and only the rest of the way by itself.
    let carried = 0
    for (let up = el.parentElement; up && up !== view.dom; up = up.parentElement) carried += by.get(up) ?? 0
    const own = was.top - top - carried
    if (Math.abs(own) < 0.5) continue
    by.set(el, own)
    all.add(el.animate([{ transform: `translateY(${own}px)` }, { transform: 'none' }], { duration: time(220), easing: EASE }))
  }
  running.set(view, all)
  return new Map(now.map(([node, { el }]) => [node, el]))
}

/** Blocks that make room while another one is moved over them. */
export class Room {
  #now = new Map<HTMLElement, { by: number; run: Animation }>()

  make(wanted: Map<HTMLElement, number>) {
    for (const el of new Set([...wanted.keys(), ...this.#now.keys()])) {
      const by = wanted.get(el) ?? 0
      const old = this.#now.get(el)
      if ((old?.by ?? 0) === by) continue
      const from = ownDrift(el)
      const run = el.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${by}px)` }], { duration: time(200), easing: EASE, fill: 'forwards' })
      old?.run.cancel()
      this.#now.set(el, { by, run })
    }
  }

  close() {
    this.#now.forEach(({ run }) => run.cancel())
    this.#now.clear()
  }
}

/**
 * A copy of what is taken hold of, to move over the others. It is dressed by the same CSS, so it has
 * to stand in the same kind of place.
 */
export function copyOf(view: EditorView, els: HTMLElement[]): HTMLElement {
  const mount = view.dom.parentElement!.cloneNode(false) as HTMLElement
  const text = document.createElement('div')
  text.className = view.dom.className
  text.lang = view.dom.lang
  let into: HTMLElement = text
  const parent = els[0].parentElement!
  if (els[0].matches('li')) {
    into = parent.cloneNode(false) as HTMLElement
    into.style.cssText = `width:${parent.getBoundingClientRect().width}px;max-width:none;margin:0;box-sizing:border-box;list-style-type:${getComputedStyle(parent).listStyleType}`
    if (into instanceof HTMLOListElement) into.start = (parent as HTMLOListElement).start + [...parent.children].indexOf(els[0])
    text.append(into)
  }
  for (const el of els) {
    const copy = el.cloneNode(true) as HTMLElement
    copy.classList.remove('sats-chosen', 'ProseMirror-selectednode')
    into.append(copy)
  }
  mount.append(text)
  return mount
}
