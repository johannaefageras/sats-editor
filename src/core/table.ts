import type { Editor } from '@tiptap/core'
import { TableCell } from '@tiptap/extension-table/cell'
import { TableHeader } from '@tiptap/extension-table/header'
import { TableRow } from '@tiptap/extension-table/row'
import { Table } from '@tiptap/extension-table/table'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { localeTypographyKey } from 'tiptap-locale-typography'
import { TableMap, isInTable, mergeCells, moveTableColumn, moveTableRow, selectedRect, splitCell } from '@tiptap/pm/tables'

const NUMBER = /^[-−–+]?\s?(?:[$£€]\s?)?\d{1,3}(?:(?:[ \u00A0.,’]\d{3})+|\d*)(?:[.,]\d+|\s?[¼½¾⅓⅔⅛⅜⅝⅞])?(?:\s?(%|‰|°[CF]?|[€$£]|\p{L}{1,3}))?$/u
/** Nothing, or a dash that stands for nothing. */
const BLANK = /^[-–—−]?$/

const readable = (cell: ProseMirrorNode) => cell.textBetween(0, cell.content.size, ' ').replaceAll('\u2060', '').trim()

export const isNumeric = (text: string) => NUMBER.test(text)

/** Which columns hold only numbers, all of one kind: 5 dl over 150 g does not line up. Header cells do not count. */
export function numericColumns(texts: Array<Array<string | null>>): boolean[] {
  return (texts[0] ?? []).map((_, column) => {
    const values = texts.map(row => row[column]).filter((text): text is string => text !== null && !BLANK.test(text))
    return values.length > 0 && values.every(isNumeric) && new Set(values.map(text => NUMBER.exec(text)![1])).size === 1
  })
}

/**
 * Figures belong under each other, and nobody should have to ask for it. The column the writer is in
 * waits until they leave it, so the text does not jump from side to side on the way to "12 eggs".
 */
function tidy(state: EditorState, writing: boolean): Transaction | null {
  const { tr } = state
  const inside = writing && isInTable(state) ? selectedRect(state) : null

  state.doc.descendants((table, pos) => {
    if (table.type.name !== 'table') return !table.isTextblock
    const map = TableMap.get(table)
    const cellAt = (row: number, column: number) => table.nodeAt(map.map[row * map.width + column])!
    const numeric = numericColumns(
      Array.from({ length: map.height }, (_, row) =>
        Array.from({ length: map.width }, (_, column) => {
          const cell = cellAt(row, column)
          return cell.type.name === 'tableHeader' || cell.attrs.colspan > 1 ? null : readable(cell)
        }),
      ),
    )
    for (const offset of new Set(map.map)) {
      const cell = table.nodeAt(offset)!
      const { left, right, top } = map.findCell(offset)
      const attrs = { ...cell.attrs }
      const busy = inside?.tableStart === pos + 1 && left < inside.right && right > inside.left
      if (!busy) attrs.numeric = cell.attrs.colspan === 1 && numeric[left]
      if (cell.type.name === 'tableHeader') attrs.scope = top === 0 ? 'col' : 'row'
      if (attrs.numeric !== cell.attrs.numeric || attrs.scope !== cell.attrs.scope) tr.setNodeMarkup(pos + 1 + offset, undefined, attrs)
    }
    return false
  })
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null
}

export function tidyTables(editor: Editor, writing = false) {
  const tr = tidy(editor.state, writing)
  if (tr) editor.view.dispatch(tr)
}

/**
 * Tab ends the last word of a cell, as Enter ends one in the text. The typography extension only
 * knows Enter, so far. Call it before the table moves the cursor on.
 */
export function finishWord(view: EditorView, event: KeyboardEvent) {
  if (event.key !== 'Tab' || view.composing || !isInTable(view.state)) return
  const typography = localeTypographyKey.get(view.state)
  typography?.props.handleKeyDown?.call(typography, view, new KeyboardEvent('keydown', { key: 'Enter' }))
}

const span = (name: 'colspan' | 'rowspan') => ({
  default: 1,
  parseHTML: (el: HTMLElement) => Math.min(100, Math.max(1, Number(el.getAttribute(name)) || 1)),
  renderHTML: (attrs: Record<string, unknown>) => (attrs[name] === 1 ? {} : { [name]: attrs[name] }),
})
const cellAttributes = {
  colspan: span('colspan'),
  rowspan: span('rowspan'),
  // The table package looks for it. Widths are up to the site.
  colwidth: { default: null, rendered: false, parseHTML: () => null },
  numeric: {
    default: false,
    parseHTML: (el: HTMLElement) => el.hasAttribute('data-numeric'),
    renderHTML: ({ numeric }: Record<string, unknown>) => (numeric ? { 'data-numeric': '' } : {}),
  },
}
const cellContent = '(paragraph | bulletList | orderedList)+'

export const tableExtensions = [
  Table.extend({
    // The same elements in the editor as on the page. The wrapper scrolls when the table is wide.
    addNodeView: () => null,
    renderHTML: () => ['div', { class: 'table-scroll' }, ['table', ['tbody', 0]]],
    addProseMirrorPlugins() {
      const { editor } = this
      return [
        ...(this.parent?.() ?? []),
        new Plugin({
          appendTransaction(transactions, _old, state) {
            if (!transactions.some(tr => tr.docChanged || tr.selectionSet)) return null
            return tidy(state, editor.isFocused)
          },
          props: {
            handleDOMEvents: {
              blur: () => {
                queueMicrotask(() => editor.isDestroyed || tidyTables(editor))
                return false
              },
            },
          },
        }),
      ]
    },
  }).configure({ resizable: false }),
  TableRow,
  TableCell.extend({ content: cellContent, addAttributes: () => cellAttributes }),
  TableHeader.extend({
    content: cellContent,
    addAttributes: () => ({
      ...cellAttributes,
      scope: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('scope'),
        renderHTML: ({ scope }: Record<string, unknown>) => (scope ? { scope } : {}),
      },
    }),
  }),
]

/** Everything the menu needs to know about the table the cursor is in. */
export function currentTable(editor: Editor) {
  const { state } = editor
  if (!isInTable(state)) return null
  const rect = selectedRect(state)
  const { map, table, top, bottom, left, right } = rect
  const isHeader = (row: number, column: number) => table.nodeAt(map.map[row * map.width + column])!.type.name === 'tableHeader'
  const headerRow = Array.from({ length: map.width }, (_, c) => isHeader(0, c)).every(Boolean)
  const headerColumn = map.height > 1 && Array.from({ length: map.height - 1 }, (_, r) => isHeader(r + 1, 0)).every(Boolean)
  const firstRow = headerRow ? 1 : 0
  const firstColumn = headerColumn ? 1 : 0
  const oneRow = bottom - top === 1
  const oneColumn = right - left === 1
  return {
    pos: rect.tableStart - 1,
    headerRow,
    headerColumn,
    inHeaderRow: headerRow && top === 0,
    // A header stays where it is, and nothing moves above it.
    up: oneRow && top > firstRow,
    down: oneRow && top >= firstRow && bottom < map.height,
    left: oneColumn && left > firstColumn,
    right: oneColumn && left >= firstColumn && right < map.width,
    merge: mergeCells(state),
    split: splitCell(state),
    lastRow: map.height === 1,
    lastColumn: map.width === 1,
  }
}

/** Moves a row or column, and the cursor with it. */
function move(editor: Editor, command: Command, rows: number, columns: number) {
  const { state, view } = editor
  const { tableStart, map, top, left } = selectedRect(state)
  const cell = map.map[top * map.width + left] + tableStart
  const inside = Math.max(0, state.selection.from - cell)
  command(state, tr => {
    const table = tr.doc.nodeAt(tableStart - 1)!
    const now = TableMap.get(table)
    const start = now.map[(top + rows) * now.width + left + columns] + tableStart
    const size = tr.doc.nodeAt(start)!.nodeSize
    view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(start + Math.min(inside, size - 1)))))
  }, view)
  view.focus()
}

export type TableAction =
  | 'rowAbove' | 'rowBelow' | 'columnLeft' | 'columnRight'
  | 'up' | 'down' | 'left' | 'right'
  | 'headerRow' | 'headerColumn' | 'merge' | 'split'
  | 'deleteRow' | 'deleteColumn' | 'deleteTable'

export function changeTable(editor: Editor, action: TableAction) {
  if (!isInTable(editor.state)) return
  const { top, left } = selectedRect(editor.state)
  const c = editor.chain().focus(undefined, { scrollIntoView: false })
  switch (action) {
    case 'rowAbove': return c.addRowBefore().run()
    case 'rowBelow': return c.addRowAfter().run()
    case 'columnLeft': return c.addColumnBefore().run()
    case 'columnRight': return c.addColumnAfter().run()
    case 'up': return move(editor, moveTableRow({ from: top, to: top - 1, select: false }), -1, 0)
    case 'down': return move(editor, moveTableRow({ from: top, to: top + 1, select: false }), 1, 0)
    case 'left': return move(editor, moveTableColumn({ from: left, to: left - 1, select: false }), 0, -1)
    case 'right': return move(editor, moveTableColumn({ from: left, to: left + 1, select: false }), 0, 1)
    case 'headerRow': return c.toggleHeaderRow().run()
    case 'headerColumn': return c.toggleHeaderColumn().run()
    case 'merge': return c.mergeCells().run()
    case 'split': return c.splitCell().run()
    case 'deleteRow': return c.deleteRow().run()
    case 'deleteColumn': return c.deleteColumn().run()
    case 'deleteTable': return c.deleteTable().run()
  }
}

export const tableElement = (editor: Editor, pos: number) => editor.view.nodeDOM(pos) as HTMLElement | null
