/** What rolls when the text does: a box around the editor, or the whole page. */
export function scroller(el: Element): Element | null {
  for (let box = el.parentElement; box && box !== document.body && box !== document.documentElement; box = box.parentElement) {
    if (box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY)) return box
  }
  return null
}

/** The part of the window where the text can be seen. */
export function frame(el: Element): { top: number; bottom: number } {
  const box = scroller(el)?.getBoundingClientRect()
  return { top: Math.max(0, box?.top ?? 0), bottom: Math.min(innerHeight, box?.bottom ?? innerHeight) }
}
