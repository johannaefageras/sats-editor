// @vitest-environment jsdom
import type { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it } from 'vitest'
import { standardBlocks } from '../src/core/blocks.ts'
import { createEditor, review, toHTML } from '../src/core/editor.ts'
import { labelsFor } from '../src/core/labels/index.ts'
import { getSuggestions } from '../src/core/suggestions.ts'
import { typographyFor } from '../src/core/typography/index.ts'
import { convertUnit, duplicateUnit, heldAt, lineBy, moveUnit, removeUnit, stepUnit, unitAt } from '../src/core/units.ts'

let editor: Editor
const make = (content: string) =>
  (editor = createEditor({ element: document.createElement('div'), content, labels: () => labelsFor('sv'), lang: () => 'sv', typography: () => typographyFor('sv') }))
afterEach(() => editor?.destroy())

const out = () => toHTML(editor).replace(/<\/?div[^>]*>|<\/?tbody>/g, '')
/** Where a word starts. */
const word = (text: string) => {
  let found = -1
  editor.state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(text) : -1
    if (i >= 0 && found < 0) found = pos + i
  })
  if (found < 0) throw new Error(`No ${text}`)
  return found
}
const unit = (text: string) => unitAt(editor.state.doc, word(text))!
const held = (text: string) => heldAt(editor.state, word(text))!
const caret = (text: string) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, word(text))))
const select = (a: string, b: string) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, word(a), word(b) + b.length)))
const step = (text: string, by: 1 | -1) => {
  const tr = stepUnit(editor.state, held(text), by)
  if (tr) editor.view.dispatch(tr)
  return !!tr
}
const before = (what: string, target: string) => {
  const tr = moveUnit(editor.state, held(what), unit(target).from)
  if (tr) editor.view.dispatch(tr)
  return !!tr
}
const after = (what: string, target: string) => {
  const tr = moveUnit(editor.state, held(what), unit(target).to)
  if (tr) editor.view.dispatch(tr)
  return !!tr
}
const turn = (text: string, id: string) => convertUnit(editor, held(text), standardBlocks(labelsFor('sv')).find(b => b.id === id)!)
const li = (...items: string[]) => items.map(i => `<li><p>${i}</p></li>`).join('')

describe('what a writer takes hold of', () => {
  it('is the block, whatever it holds', () => {
    make('<p>a</p><aside><p>b</p><p>c</p></aside><table><tr><td><ul><li>d</li></ul></td></tr></table>')
    expect(unit('a').node.type.name).toBe('paragraph')
    expect(unit('c').node.type.name).toBe('aside')
    expect(unit('d').node.type.name).toBe('table')
  })
  it('is the item in a list, also a list in a list', () => {
    make('<ul><li><p>a</p><ul><li>b</li></ul></li></ul>')
    expect(unit('a')).toMatchObject({ item: true, from: 1 })
    expect(unit('b').node.textContent).toBe('b')
  })
  it('is found from its own position too', () => {
    make('<p>a</p><ul><li>b</li></ul>')
    for (const w of ['a', 'b']) expect(unitAt(editor.state.doc, unit(w).from)!.from).toBe(unit(w).from)
  })
  it('is all that is selected, but not a block that is only touched', () => {
    make('<p>aa</p><p>bb</p><p>cc</p><p>dd</p>')
    select('aa', 'cc')
    expect(held('bb').count).toBe(3)
    expect(held('dd').count).toBe(1)
    editor.commands.setTextSelection({ from: word('aa'), to: word('cc') })
    expect(held('aa').count).toBe(2)
  })
})

describe('moving', () => {
  it('up and down', () => {
    make('<h2>a</h2><p>b</p><p>c</p>')
    expect(step('c', -1)).toBe(true)
    expect(out()).toBe('<h2>a</h2><p>c</p><p>b</p>')
    step('a', 1)
    expect(out()).toBe('<p>c</p><h2>a</h2><p>b</p>')
    expect(step('c', -1)).toBe(false)
    expect(step('b', 1)).toBe(false)
  })
  it('takes the cursor along, letter for letter', () => {
    make('<p>ett</p><p>två tre</p>')
    caret('tre')
    step('tre', -1)
    editor.commands.insertContent('X')
    expect(out()).toBe('<p>två Xtre</p><p>ett</p>')
  })
  it('takes several at once, and one undo puts them back', () => {
    make('<p>a</p><p>b</p><p>c</p><p>d</p>')
    select('b', 'c')
    after('b', 'd')
    expect(out()).toBe('<p>a</p><p>d</p><p>b</p><p>c</p>')
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, '|')).toBe('b|c')
    editor.commands.undo()
    expect(out()).toBe('<p>a</p><p>b</p><p>c</p><p>d</p>')
  })
  it('undoes one move at a time', () => {
    make('<p>a</p><p>b</p><p>c</p>')
    step('a', 1)
    step('a', 1)
    editor.commands.undo()
    expect(out()).toBe('<p>b</p><p>a</p><p>c</p>')
  })
  it('does nothing when it is there already', () => {
    make(`<p>x</p><ul>${li('a')}</ul><p>y</p>`)
    expect(before('x', 'x')).toBe(false)
    expect(after('x', 'x')).toBe(false)
    expect(moveUnit(editor.state, unit('a'), unit('x').to)).toBeNull()
  })
  it('keeps a picture chosen', () => {
    make('<p>a</p><figure><img src="b.jpg" alt="b"><figcaption>b</figcaption></figure>')
    const pos = unit('b').from
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
    step('b', -1)
    expect((editor.state.selection as NodeSelection).node.type.name).toBe('figure')
    expect(editor.state.selection.from).toBe(0)
  })
  it('leaves what is written alone, also what a writer undid', () => {
    make('<p>"a" -- 1-2</p><p>b</p>')
    step('b', -1)
    expect(out()).toBe('<p>b</p><p>"a" -- 1-2</p>')
  })
  it('takes suggestions along', async () => {
    make('<p>ett ord</p><p>två ord</p>')
    await review(editor, async () => [{ block: 0, find: 'ett', replace: '1' }, { block: 1, find: 'två', replace: '2' }], 'x', new AbortController().signal, { text: 'sv', ui: 'sv', typography: typographyFor('sv') })
    step('två', -1)
    expect(getSuggestions(editor.state).items.map(i => i.original)).toEqual(['två', 'ett'])
    editor.commands.acceptAllSuggestions()
    expect(out()).toBe('<p>2 ord</p><p>1 ord</p>')
  })
})

describe('items in lists', () => {
  it('move among themselves', () => {
    make(`<ul>${li('a', 'b', 'c')}</ul>`)
    step('c', -1)
    expect(out()).toBe(`<ul>${li('a', 'c', 'b')}</ul>`)
    before('b', 'a')
    expect(out()).toBe(`<ul>${li('b', 'a', 'c')}</ul>`)
  })
  it('move to another list, and an empty list does not stay', () => {
    make(`<ul>${li('a')}</ul><p>x</p><ol>${li('b')}</ol>`)
    after('a', 'b')
    expect(out()).toBe(`<p>x</p><ol>${li('b', 'a')}</ol>`)
  })
  it('take a list with them when they leave', () => {
    make(`<p>x</p><p>y</p><ol start="4">${li('a', 'b')}</ol>`)
    before('b', 'y')
    expect(out()).toBe(`<p>x</p><ol>${li('b')}</ol><p>y</p><ol start="4">${li('a')}</ol>`)
  })
  it('join a list of the same kind next to where they land', () => {
    make(`<ul>${li('a')}</ul><p>x</p><p>y</p><ul>${li('b', 'c')}</ul>`)
    caret('c')
    before('c', 'x')
    expect(out()).toBe(`<ul>${li('a', 'c')}</ul><p>x</p><p>y</p><ul>${li('b')}</ul>`)
    editor.commands.insertContent('X')
    expect(out()).toContain('Xc')
  })
  it('all of them together are the list', () => {
    make(`<p>x</p><ul>${li('a', 'b')}</ul>`)
    select('a', 'b')
    step('a', -1)
    expect(out()).toBe(`<ul>${li('a', 'b')}</ul><p>x</p>`)
  })
  it('cannot go inside themselves', () => {
    make('<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>')
    expect(before('a', 'b')).toBe(false)
  })
  it('take what is under them along', () => {
    make(`<ul><li><p>a</p><ul>${li('b')}</ul></li>${li('c')}</ul>`)
    step('a', 1)
    expect(out()).toBe(`<ul>${li('c')}<li><p>a</p><ul>${li('b')}</ul></li></ul>`)
  })
  it('a list in a list goes when its last item does', () => {
    make(`<ul><li><p>a</p><ul>${li('b')}</ul></li>${li('c')}</ul>`)
    after('b', 'c')
    expect(out()).toBe(`<ul>${li('a', 'c', 'b')}</ul>`)
  })
})

describe('the rest of the menu', () => {
  it('copies and removes', () => {
    make('<p>a</p><p>b</p>')
    editor.view.dispatch(duplicateUnit(editor.state, unit('a')))
    expect(out()).toBe('<p>a</p><p>a</p><p>b</p>')
    editor.view.dispatch(removeUnit(editor.state, unit('b')))
    expect(out()).toBe('<p>a</p><p>a</p>')
  })
  it('can remove the last thing there is', () => {
    make('<h2>a</h2>')
    editor.view.dispatch(removeUnit(editor.state, unit('a')))
    expect(editor.getHTML()).toBe('<p></p>')
  })
  it('makes room under a block, and uses an empty line as it is', () => {
    make('<table><tr><td>a</td></tr></table>')
    editor.view.dispatch(lineBy(editor.state, unit('a')))
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
    expect(editor.state.doc.childCount).toBe(2)
    editor.view.dispatch(lineBy(editor.state, unitAt(editor.state.doc, editor.state.selection.from)!))
    expect(editor.state.doc.childCount).toBe(2)
    editor.view.dispatch(lineBy(editor.state, unit('a'), true))
    editor.commands.insertContent('före')
    expect(out()).toMatch(/^<p>före<\/p><table>/)
  })
  it('makes a new item in a list', () => {
    make(`<ul>${li('a', 'b')}</ul>`)
    editor.view.dispatch(lineBy(editor.state, unit('a')))
    editor.commands.insertContent('X')
    expect(out()).toBe(`<ul>${li('a', 'X', 'b')}</ul>`)
  })
  it('turns all of a block into another', () => {
    make('<aside><p>a</p><p>b</p></aside><p>c</p>')
    turn('a', 'quote')
    expect(out()).toBe('<blockquote><p>a</p><p>b</p></blockquote><p>c</p>')
    turn('b', 'text')
    expect(out()).toBe('<p>a</p><p>b</p><p>c</p>')
  })
  it('turns one item, not the whole list', () => {
    make(`<ul>${li('a', 'b', 'c')}</ul>`)
    turn('b', 'h2')
    expect(out()).toBe(`<ul>${li('a')}</ul><h2>b</h2><ul>${li('c')}</ul>`)
  })
  it('turns several selected blocks into a list', () => {
    make('<p>a</p><p>b</p><p>c</p>')
    select('a', 'b')
    turn('a', 'bullet')
    expect(out()).toBe(`<ul>${li('a', 'b')}</ul><p>c</p>`)
  })
})
