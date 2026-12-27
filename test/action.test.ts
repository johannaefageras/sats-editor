import { describe, expect, it } from 'vitest'
import { findActions, shortcut, toAddress, type Action } from '../src/core/action.ts'

const act = (label: string, group = 'Block', words = ''): Action => ({ id: label, label, group, words, run() {} })
const names = (list: Action[]) => list.map(a => a.label)

describe('commands', () => {
  const all = [act('Punktlista', 'Gör om till', 'ul list'), act('Ta bort'), act('Ta bort raden', 'Tabell: rad'), act('Lista allt'), act('Tabell', 'Lägg till')]
  it('are all there until something is typed', () => expect(findActions(all, ' ')).toBe(all))
  it('are found by the beginning of any word, names first', () => expect(names(findActions(all, 'list'))).toEqual(['Lista allt', 'Punktlista']))
  it('are found by several words in any order, and by group', () => {
    expect(names(findActions(all, 'bort ta'))).toEqual(['Ta bort', 'Ta bort raden'])
    expect(names(findActions(all, 'tabell'))).toEqual(['Tabell', 'Ta bort raden'])
  })
  it('are not found by the middle of a word', () => expect(findActions(all, 'unkt')).toEqual([]))
})

it('writes shortcuts as they are on the keyboard', () => {
  expect(shortcut('Mod-Shift-Z', true)).toBe('⌘⇧Z')
  expect(shortcut('Mod-Shift-Z', false)).toBe('Ctrl+Shift+Z')
  expect(shortcut('Alt-Shift-ArrowUp', false)).toBe('Alt+Shift+↑')
})

it.each([
  ['exempel.se', 'https://exempel.se'], ['http://a.se/b', 'http://a.se/b'], ['http://localhost:3000', 'http://localhost:3000'], ['a@b.se', 'mailto:a@b.se'],
  ['/om', '/om'], ['#del', '#del'], ['tel:112', 'tel:112'], ['', ''], ['inte en adress', ''], ['ord', ''], ['javascript:alert(1)', ''], ['a.', ''],
])('makes an address of %s', (typed, url) => expect(toAddress(typed)).toBe(url))
