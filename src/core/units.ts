import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { canJoin } from '@tiptap/pm/transform'
import type { Block } from './blocks.ts'
import { suggestionsKey } from './suggestions.ts'

/**
 * What a writer takes hold of: a block, or one item in a list. A table, a quote and a fact box are
 * one unit each. Several neighbours can be held at once.
 */
export interface Unit {
  from: number
  to: number
  /** The first one. */
  node: ProseMirrorNode
  /** Items in a list. They can go into other lists, and take a list with them if they leave. */
  item: boolean
  count: number
}

const isList = (node: ProseMirrorNode) => node.type.spec.group?.split(' ').includes('list') ?? false
const isItem = (node: ProseMirrorNode | null | undefined) => node?.type.name === 'listItem'

/** The unit at a position, whether that is inside it or just before it. */
export function unitAt(doc: ProseMirrorNode, pos: number): Unit | null {
  const at = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)))
  const single = (from: number, node: ProseMirrorNode): Unit => ({ from, to: from + node.nodeSize, node, item: isItem(node), count: 1 })
  if (isItem(at.nodeAfter)) return single(at.pos, at.nodeAfter!)
  if (!at.depth) return at.nodeAfter ? single(at.pos, at.nodeAfter) : at.nodeBefore ? single(at.pos - at.nodeBefore.nodeSize, at.nodeBefore) : null
  let depth = 1
  for (let d = 1; d <= at.depth && at.node(d).type.name !== 'table'; d++) if (isItem(at.node(d))) depth = d
  return single(at.before(depth), at.node(depth))
}

/** The unit at a position, together with its neighbours if they are selected with it. */
export function heldAt({ doc, selection }: EditorState, pos: number): Unit | null {
  const unit = unitAt(doc, pos)
  if (!unit || selection.empty || selection instanceof NodeSelection) return unit
  const at = doc.resolve(unit.from)
  const { from, to } = selection
  if (from < at.start() || to > at.end()) return unit
  // A selection that only touches the edge of a block has not reached into it.
  const edge = unit.item ? 2 : 1
  let held: Unit | null = null
  at.parent.forEach((node, offset) => {
    const start = at.start() + offset
    const end = start + node.nodeSize
    if (to - start <= edge || end - from <= edge) return
    held = held ? { ...held, to: end, count: held.count + 1 } : { from: start, to: end, node, item: unit.item, count: 1 }
  })
  const found = held as Unit | null
  return found && found.from <= unit.from && found.to >= unit.to ? found : unit
}

/** All items of a list are the list. */
function whole(doc: ProseMirrorNode, unit: Unit): Unit {
  const at = doc.resolve(unit.from)
  if (!isList(at.parent) || at.parent.childCount !== unit.count || isItem(at.node(at.depth - 1))) return unit
  return { from: at.before(), to: at.after(), node: at.parent, item: false, count: 1 }
}

/** What has to go when a unit goes: a list does not stay behind empty. */
function room(doc: ProseMirrorNode, { from, to }: Unit) {
  for (let at = doc.resolve(from); isList(at.parent) && from === at.start() && to === at.end(); at = doc.resolve(from)) {
    from = at.before()
    to = at.after()
  }
  return { from, to }
}

/** Puts units in a place between blocks, or between items. Answers with where they start, or null if they do not fit. */
function insert(tr: Transaction, pos: number, content: Fragment, list: ProseMirrorNode | null): number | null {
  const at = tr.doc.resolve(pos)
  const wrap = list && !isList(at.parent) ? list.type : null
  const nodes = wrap ? Fragment.from(wrap.create(null, content)) : content
  if (!at.parent.canReplace(at.index(), at.index(), nodes)) return null
  tr.insert(pos, nodes)
  if (!wrap) return pos
  // Next to a list of the same kind, it becomes one list.
  const end = pos + nodes.size
  if (tr.doc.resolve(end).nodeAfter?.type === wrap && canJoin(tr.doc, end)) tr.join(end)
  if (tr.doc.resolve(pos).nodeBefore?.type === wrap && canJoin(tr.doc, pos)) {
    tr.join(pos)
    return pos - 1
  }
  return pos + 1
}

/** The same selection, in the same words, somewhere else. */
function follow(tr: Transaction, selection: Selection, unit: Unit, start: number) {
  const by = start - unit.from
  if (selection.from < unit.from || selection.to > unit.to) return tr.setSelection(Selection.near(tr.doc.resolve(start + 1)))
  const json = selection.toJSON()
  return tr.setSelection(Selection.fromJSON(tr.doc, { ...json, anchor: json.anchor + by, ...('head' in json ? { head: json.head + by } : {}) }))
}

/** Moves units to a place between others. Null if they are there already, or do not fit. */
export function moveUnit(state: EditorState, unit: Unit, target: number): Transaction | null {
  const { doc, selection } = state
  const gone = room(doc, unit)
  if (target >= gone.from && target <= gone.to) return null
  const tr = state.tr.delete(gone.from, gone.to)
  const start = insert(tr, tr.mapping.map(target), doc.slice(unit.from, unit.to).content, unit.item ? doc.resolve(unit.from).parent : null)
  if (start === null) return null
  tr.setMeta(suggestionsKey, { move: { from: unit.from, to: unit.to, by: start - unit.from } })
  return closeHistory(follow(tr, selection, unit, start))
}

/** One step up or down among its neighbours. */
export function stepUnit(state: EditorState, held: Unit, step: 1 | -1): Transaction | null {
  const unit = whole(state.doc, held)
  const next = step < 0 ? state.doc.resolve(unit.from).nodeBefore : state.doc.resolve(unit.to).nodeAfter
  return next && moveUnit(state, unit, step < 0 ? unit.from - next.nodeSize : unit.to + next.nodeSize)
}

export function duplicateUnit(state: EditorState, unit: Unit): Transaction {
  const tr = state.tr.insert(unit.to, state.doc.slice(unit.from, unit.to).content)
  return closeHistory(follow(tr, state.selection, unit, unit.to))
}

export function removeUnit(state: EditorState, unit: Unit): Transaction {
  const { from, to } = room(state.doc, unit)
  const tr = state.tr
  if (from === 0 && to === state.doc.content.size) tr.replaceWith(from, to, state.schema.nodes.paragraph.create())
  else tr.delete(from, to)
  return closeHistory(tr.setSelection(Selection.near(tr.doc.resolve(Math.min(from + 1, tr.doc.content.size)))))
}

/** An empty line under a unit, or over it, with the cursor in it. An empty line is used as it is. */
export function lineBy(state: EditorState, unit: Unit, above = false): Transaction {
  const { paragraph, listItem } = state.schema.nodes
  const text = unit.item ? unit.node.firstChild! : unit.node
  const inside = unit.item ? 2 : 1
  const free = unit.count === 1 && unit.node.childCount <= inside - 1 && text.type === paragraph && !text.content.size
  const tr = state.tr
  const pos = free || above ? unit.from : unit.to
  if (!free) tr.insert(pos, unit.item ? listItem.create(null, paragraph.create()) : paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, pos + inside))
}

/** Turns all of a unit into another kind of block. An item takes only its own line along, not the list inside it. */
export function convertUnit(editor: Editor, unit: Unit, block: Block) {
  const { state, view } = editor
  const at = (pos: number, bias: 1 | -1) => Selection.near(state.doc.resolve(pos), bias)
  const start = at(unit.from + 1, 1)
  const end = unit.item && unit.count === 1 ? at(start.$from.end(), -1) : at(unit.to - 1, -1)
  view.dispatch(state.tr.setSelection(TextSelection.between(start.$from, end.$to)))
  block.run(editor)
  editor.view.dispatch(editor.state.tr.setSelection(Selection.near(editor.state.selection.$from)))
}

/** The list an item is in, for what concerns all of it. */
export function listOf(doc: ProseMirrorNode, unit: Unit): { pos: number; node: ProseMirrorNode } | null {
  if (!unit.item) return null
  const at = doc.resolve(unit.from)
  return { pos: at.before(), node: at.parent }
}

/** Marks every item of a list, so that they can be moved as one. */
export function selectList(state: EditorState, { pos, node }: { pos: number; node: ProseMirrorNode }): Transaction {
  return state.tr.setSelection(TextSelection.between(state.doc.resolve(pos + 1), state.doc.resolve(pos + node.nodeSize - 1)))
}

/** Which number it is among its neighbours, and how many they are. */
export function placeOf(doc: ProseMirrorNode, pos: number) {
  const unit = unitAt(doc, pos)!
  const at = doc.resolve(unit.from)
  return { n: at.index() + 1, of: at.parent.childCount }
}
