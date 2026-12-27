import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { isNumeric, numericColumns } from './table.ts'

export type Dirt = 'styles' | 'classes' | 'wrappers' | 'empty' | 'office' | 'images'

export interface Receipt {
  source: 'word' | 'excel' | 'docs' | 'sheets' | 'web'
  removed: Partial<Record<Dirt, number>>
  /** Word fakes its lists with paragraphs. This many were made into real ones. */
  lists: number
}

function sourceOf(html: string): Receipt['source'] {
  if (/docs-internal-guid/.test(html)) return 'docs'
  if (/google-sheets-html-origin/.test(html)) return 'sheets'
  if (/office:excel|content="?Excel/i.test(html)) return 'excel'
  if (/urn:schemas-microsoft-com:office|class="?Mso|mso-/i.test(html)) return 'word'
  return 'web'
}

/** `<p class=MsoListParagraph style="mso-list:l0 level2 lfo1">` in a row become nested ul and ol. */
function convertWordLists(doc: Document): number {
  const items = [...doc.body.querySelectorAll<HTMLElement>('p')].filter(p => /mso-list:\s*l\d/i.test(p.getAttribute('style') ?? ''))
  let made = 0
  let stack: Array<{ level: number; list: HTMLElement }> = []
  let previous: Element | null = null

  for (const p of items) {
    if (!previous || p.previousElementSibling !== previous) stack = []
    const level = Number(/level(\d)/i.exec(p.getAttribute('style')!)?.[1] ?? 1)
    const marker = [...p.querySelectorAll<HTMLElement>('span')].find(s => /mso-list:\s*ignore/i.test(s.getAttribute('style') ?? ''))
    const tag = /^\s*(?:\d+|[a-z]{1,3})[.)]/i.test(marker?.textContent ?? '') ? 'ol' : 'ul'
    marker?.remove()

    while (stack.length && stack.at(-1)!.level > level) stack.pop()
    if (!stack.length || stack.at(-1)!.level < level) {
      const list = doc.createElement(tag)
      const parent = stack.at(-1)?.list.lastElementChild
      if (parent) parent.append(list)
      else p.before(list)
      stack.push({ level, list })
      if (!parent) made++
    }
    const li = doc.createElement('li')
    li.append(...p.childNodes)
    stack.at(-1)!.list.append(li)
    p.remove()
    previous = stack[0].list
  }
  return made
}

const cellText = (cell: Element) => cell.textContent!.replace(/\s+/g, ' ').trim()

/** Spreadsheets have no header cells. A bold first row is one, and so is a row of words over columns of figures. */
function findHeaders(doc: Document, css: string) {
  const boldClasses = new Set([...css.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)].filter(([, , body]) => /font-weight:\s*(?:bold|[6-9]00)/i.test(body)).map(([, name]) => name))
  const isBold = (el: Element): boolean =>
    /^(?:B|STRONG)$/.test(el.tagName) || /font-weight:\s*(?:bold|[6-9]00)/i.test(el.getAttribute('style') ?? '') || [...el.classList].some(c => boldClasses.has(c))

  for (const table of doc.querySelectorAll('table')) {
    // Excel ends with a hidden row that only holds the widths.
    table.querySelectorAll('tr').forEach(row => /display:\s*none/i.test(row.getAttribute('style') ?? '') && row.remove())
    table.querySelectorAll('colgroup, col').forEach(el => el.remove())
    const rows = [...table.rows]
    // One cell is a box around a text, not a table.
    if (rows.length === 1 && rows[0].cells.length === 1) {
      table.replaceWith(...rows[0].cells[0].childNodes)
      continue
    }
    if (rows.length < 2 || table.querySelector('th')) continue
    const first = [...rows[0].cells]
    const named = first.every(cell => cellText(cell) && !isNumeric(cellText(cell)))
    const allBold = first.every(cell => {
      const words = [...cell.querySelectorAll('*')].filter(isBold).map(cellText)
      return !cellText(cell) || isBold(cell) || words.includes(cellText(cell))
    })
    const figures = numericColumns(rows.slice(1).map(row => [...row.cells].map(cellText)))
    if (!first.some(cell => cellText(cell)) || !(allBold || (named && figures.some(Boolean)))) continue
    for (const cell of first) {
      const th = doc.createElement('th')
      for (const name of ['colspan', 'rowspan']) if (cell.hasAttribute(name)) th.setAttribute(name, cell.getAttribute(name)!)
      th.append(...cell.childNodes)
      th.querySelectorAll('b, strong').forEach(b => b.replaceWith(...b.childNodes))
      th.querySelectorAll<HTMLElement>('[style]').forEach(el => (el.style.fontWeight = ''))
      cell.replaceWith(th)
    }
  }
}

export function cleanPaste(html: string): { html: string; receipt: Receipt } {
  const receipt: Receipt = { source: sourceOf(html), removed: {}, lists: 0 }
  const count = (what: Dirt, by = 1) => {
    if (by) receipt.removed[what] = (receipt.removed[what] ?? 0) + by
  }

  count('office', (html.match(/<!--\[if|<\/?[owmv]:\w+/gi) ?? []).length)
  const doc = new DOMParser().parseFromString(html.replace(/<!--[\s\S]*?-->|<!\[[^\]]*\]>/g, '').replace(/<\/?[owmv]:[^>]*>/gi, ''), 'text/html')
  const css = [...doc.querySelectorAll('style')].map(el => el.textContent).join('\n')
  doc.querySelectorAll('style, script, meta, link, title, xml').forEach(el => el.remove())

  count('styles', doc.body.querySelectorAll('[style]').length)
  count('classes', doc.body.querySelectorAll('[class]').length)
  receipt.lists = convertWordLists(doc)
  findHeaders(doc, css)

  // Google Docs wraps everything in a <b> that is not bold.
  doc.querySelectorAll<HTMLElement>('b[style*="font-weight"]').forEach(b => {
    if (/font-weight:\s*(normal|400)/.test(b.getAttribute('style')!)) b.replaceWith(...b.childNodes)
  })
  doc.querySelectorAll('img, picture, svg').forEach(el => {
    count('images')
    el.remove()
  })

  for (const el of doc.body.querySelectorAll<HTMLElement>('*')) {
    const style = el.getAttribute('style') ?? ''
    // The emphasis people meant is kept, as an element instead of a style.
    if (/^(SPAN|FONT)$/.test(el.tagName)) {
      const bold = /font-weight:\s*(bold|[6-9]00)/i.test(style)
      const italic = /font-style:\s*italic/i.test(style)
      const inHeading = el.closest('h1, h2, h3, h4, h5, h6, th')
      if (bold && !inHeading && !el.closest('b, strong')) wrap(el, 'strong')
      if (italic && !el.closest('i, em')) wrap(el, 'em')
    }
    for (const { name } of [...el.attributes]) if (!/^(?:href|start|colspan|rowspan)$/.test(name)) el.removeAttribute(name)
  }
  doc.body.querySelectorAll('span, font').forEach(el => {
    count('wrappers')
    el.replaceWith(...el.childNodes)
  })
  doc.body.querySelectorAll('p, h1, h2, h3, h4, h5, h6').forEach(el => {
    if (el.textContent!.replace(/[\s\u00A0]/g, '')) return
    count('empty')
    el.remove()
  })
  return { html: doc.body.innerHTML, receipt }
}

function wrap(el: HTMLElement, tag: string) {
  const outer = el.ownerDocument.createElement(tag)
  outer.append(...el.childNodes)
  el.append(outer)
}

export const CleanPaste = Extension.create<{ onReceipt: ((receipt: Receipt) => void) | null }>({
  name: 'cleanPaste',
  addOptions: () => ({ onReceipt: null }),
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          transformPastedHTML: html => {
            // Copied inside an editor: nothing to clean.
            if (/data-pm-slice/.test(html)) return html
            const { html: clean, receipt } = cleanPaste(html)
            this.options.onReceipt?.(receipt)
            return clean
          },
        },
      }),
    ]
  },
})
