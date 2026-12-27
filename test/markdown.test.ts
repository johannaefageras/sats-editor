// @vitest-environment jsdom
import { Node as TiptapNode, type Editor } from '@tiptap/core'
import { DOMParser as ProseMirrorDOMParser, type Mark, type Node, type Schema } from '@tiptap/pm/model'
import MarkdownIt from 'markdown-it'
import { marked } from 'marked'
import { afterEach, describe, expect, it } from 'vitest'
import { createEditor, toMarkdown } from '../src/core/editor.ts'
import { labelsFor } from '../src/core/labels/index.ts'
import { writeMarkdown } from '../src/core/markdown.ts'
import { typographyFor } from '../src/core/typography/index.ts'

let editor: Editor
const make = (content: string, extensions: TiptapNode[] = []) =>
  (editor = createEditor({ element: document.createElement('div'), content, extensions, labels: () => labelsFor('sv'), lang: () => 'sv', typography: () => typographyFor('sv') }))
afterEach(() => editor?.destroy())
const md = (html: string) => (make(html), toMarkdown(editor))

describe('Markdown', () => {
  it.each([
    ['# is not a heading', '<p># a</p>', '\\# a'],
    ['a number is not a list', '<p>1. Förord</p>', '1\\. Förord'],
    ['nor is a dash', '<p>- a</p>', '\\- a'],
    ['but below zero is no list', '<p>-5 grader, +3 och 2026.</p>', '-5 grader, +3 och 2026.'],
    ['a line of its own after a break is looked at too', '<p>a<br># b</p>', 'a  \n\\# b'],
    ['stars and underscores only where they matter', '<p>5 * 3, *a*, fil_namn och _b_</p>', '5 * 3, \\*a\\*, fil_namn och \\_b\\_'],
    ['tags are text', '<p>&lt;b&gt; och a &lt; b &amp;amp; c &amp; d</p>', '\\<b> och a < b &amp;amp; c & d'],
    ['space is not bold', '<p>hej <strong>du </strong>där</p>', 'hej **du** där'],
    ['a tag where stars would not work', '<p><strong>Obs!</strong>Nu</p>', '<strong>Obs!</strong>Nu'],
    ['and where they would melt together', '<p><strong>a</strong><em>b</em></p>', '<strong>a</strong><em>b</em>'],
    ['both at once', '<p>a <strong><em>b</em></strong> c</p>', 'a ***b*** c'],
    ['a link after an exclamation mark is no picture', '<p>Se!<a href="https://a.se">här</a></p>', 'Se\\![här](https://a.se)'],
    ['an address with one parenthesis', '<p><a href="https://a.se/(b">l]änk</a></p>', '[l\\]änk](https://a.se/\\(b)'],
    ['code with a backtick', '<p><code>a`b</code></p>', '``a`b``'],
    ['a code block with a fence in it', '<pre><code class="language-md">```\nx\n```</code></pre>', '````md\n```\nx\n```\n````'],
    ['lists in lists', '<ol start="9"><li><p>a</p><ul><li>b</li></ul></li><li>c</li></ol>', '9. a\n   - b\n10. c'],
    ['two lists are two', '<ul><li>a</li></ul><ul><li>b</li></ul>', '- a\n\n+ b'],
    ['items with several paragraphs', '<ul><li><p>a</p><p>b</p></li><li>c</li></ul>', '- a\n\n  b\n\n- c'],
    ['quotes', '<blockquote><p>a</p><p>b</p></blockquote>', '> a\n>\n> b'],
    ['a caption with its own slant', '<figure><img src="https://a.se/b.jpg" alt="en ] b"><figcaption>c <em>d</em> <strong>e</strong></figcaption></figure>', '![en \\] b](https://a.se/b.jpg)\n\n*c d **e***'],
    ['a table without a header', '<table><tr><td>a|b</td><td><p>c</p><p>d</p></td></tr></table>', '|      |        |\n| ---- | ------ |\n| a\\|b | c<br>d |'],
    ['a list in a cell', '<table><tr><th>a</th></tr><tr><td><ul><li>b</li></ul></td></tr></table>', `| a${' '.repeat(25)} |\n| ${'-'.repeat(26)} |\n| <ul><li><p>b</p></li></ul> |`],
  ])('%s', (_, html, expected) => expect(md(html)).toBe(expected))

  it('keeps merged cells, as HTML', () => {
    expect(md('<table><tr><td colspan="2">a</td></tr><tr><td>b</td><td>c</td></tr></table>')).toContain('<td colspan="2"><p>a</p></td>')
  })
  it('uses what a block of the host says about itself, or else its HTML', () => {
    const block = (name: string, extra = {}) => TiptapNode.create({ name, group: 'block', content: 'inline*', parseHTML: () => [{ tag: `x-${name}` }], renderHTML: () => [`x-${name}`, 0], ...extra })
    make('<x-tip>a <b>b</b></x-tip><x-plain>c</x-plain>', [block('tip', { renderMarkdown: (node: any, h: any) => `::: tip\n${h.renderChildren(node.content)}\n:::` }), block('plain')])
    expect(toMarkdown(editor)).toBe('::: tip\na **b**\n:::\n\n<x-plain>c</x-plain>')
  })
})

/* What is written has to come back as it was, whoever reads it. */

const readers: Record<string, (text: string) => string> = {
  'markdown-it': text => new MarkdownIt({ html: true }).render(text),
  marked: text => marked.parse(text, { async: false }),
}

function random(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]
  return { next, pick, upTo: (n: number) => 1 + Math.floor(next() * n) }
}

const SCRAPS = ['a', 'ö', 'hej', 'Obs!', '”b”', ' ', ' ', ' ', '\u00A0', '*', '**', '_', '__', '`', '``', '#', '# ', '-', '- ', '+ ', '1. ', '2) ', '12', '.', '>', '> ', '<', '<b>', '</p>', '<!--', '&', '&amp;', '&lt;', '[', ']', '[a](b)', '![', '!', '(', ')', '\\', '\\\\', '|', '| - |', '---', '===', '~', '~~', '~~~', ':', '::', '=', '\u2060', '–', '😀', 'fil_namn', '5 * 3', '$', '%', '^', '[x] ', '"', "'"]

function randomDoc(schema: Schema, seed: number) {
  const { next, pick, upTo } = random(seed)
  const { paragraph, heading, blockquote, bulletList, orderedList, listItem, codeBlock, aside, table, tableRow, tableHeader, tableCell, hardBreak } = schema.nodes
  const { bold, italic, code, link } = schema.marks
  const text = () => Array.from({ length: upTo(4) }, () => pick(SCRAPS)).join('')
  const line = () => {
    const nodes: Node[] = []
    for (let i = upTo(5); i > 0; i--) {
      if (nodes.length && next() < 0.08) nodes.push(hardBreak.create())
      let marks: readonly Mark[] = []
      if (next() < 0.35) marks = bold.create().addToSet(marks)
      if (next() < 0.35) marks = italic.create().addToSet(marks)
      if (next() < 0.15) marks = link.create({ href: pick(['https://a.se', 'https://a.se/b_(c)', 'https://a.se/(', '/om?a=1&b=2', '#x']) }).addToSet(marks)
      if (next() < 0.1) marks = [code.create()]
      nodes.push(schema.text(text(), marks))
    }
    return nodes
  }
  const p = () => paragraph.create(null, next() < 0.05 ? [] : line())
  const lists = (depth: number): Node => {
    const items = Array.from({ length: upTo(3) }, () => listItem.create(null, [p(), ...(depth < 2 && next() < 0.35 ? [next() < 0.6 ? lists(depth + 1) : next() < 0.5 ? p() : blockquote.create(null, p())] : [])]))
    return next() < 0.5 ? bulletList.create(null, items) : orderedList.create({ start: pick([1, 1, 3, 10]) }, items)
  }
  const block = (): Node => {
    const n = next()
    if (n < 0.45) return p()
    if (n < 0.55) return heading.create({ level: upTo(3) }, line())
    if (n < 0.75) return lists(0)
    if (n < 0.82) return blockquote.create(null, [p(), p()])
    if (n < 0.88) return aside.create(null, [p(), lists(1)])
    if (n < 0.94) return codeBlock.create({ language: pick([null, 'js']) }, schema.text(`${text()}\n${text()}\n\n  ${text()}`))
    const wide = upTo(3)
    const row = (type: typeof tableCell) => tableRow.create(null, Array.from({ length: wide }, () => type.create(null, next() < 0.15 ? [p(), p()] : p())))
    return table.create(null, [row(tableHeader), ...Array.from({ length: upTo(2) }, () => row(tableCell))])
  }
  return schema.nodes.doc.create(null, Array.from({ length: upTo(4) }, block))
}

/** What a reader of the page would see: words with their marks, and the blocks they are in. */
function seen(node: Node): string {
  if (node.isTextblock) {
    const code = node.type.name === 'codeBlock'
    const signs: { c: string; m: string }[] = []
    node.forEach(child => {
      const m = child.marks.map(k => k.type.name + (k.attrs.href ? `:${decodeURI(k.attrs.href)}` : '')).sort().join()
      if (!child.isText) return signs.push({ c: '\n', m: '' })
      for (const c of child.text!) signs.push(!code && /\s/.test(c) && c !== '\u00A0' ? { c: ' ', m: '' } : { c, m: /\s/.test(c) ? '' : m })
    })
    // Space at the edge of a line, and more than one space, is not seen.
    const kept = code
      ? signs
      : signs.filter(({ c }, i) => {
          if (c === '\n' || /\S/.test(c)) return true
          const left = signs.slice(0, i).findLast(s => c === ' ' || /[\S\n]/.test(s.c))
          const right = signs.slice(i).find(s => /[\S\n]/.test(s.c))
          const start = signs.slice(0, i).findLast(s => /[\S\n]/.test(s.c))
          return start && start.c !== '\n' && right && right.c !== '\n' && !(c === ' ' && left?.c === ' ')
        })
    while (!code && kept.length && /\s/.test(kept.at(-1)!.c)) kept.pop()
    while (!code && kept.length && /\s/.test(kept[0].c)) kept.shift()
    // HTML ends a code block with a line break that is not part of it.
    while (code && kept.at(-1)?.c === '\n') kept.pop()
    if (!kept.length) return ''
    let out = ''
    let now = ''
    for (const { c, m } of kept) {
      if (c === '\n') now = ''
      if (m !== now && /\S/.test(c)) out += `{${(now = m)}}`
      out += c
    }
    return `<${node.type.name}${node.attrs.level ?? node.attrs.language ?? ''}>${out}`
  }
  // Two paragraphs in a cell are two lines: a table in Markdown has no more than that.
  if (/^table(Header|Cell)$/.test(node.type.name)) return `(${node.type.name}\n${node.children.map(child => seen(child).replace(/^<paragraph>/, '')).filter(Boolean).join('\n')})`
  const inside = node.children.map(seen).filter(Boolean).join('\n')
  if (/^(listItem|tableRow)$/.test(node.type.name)) return `(${node.type.name}\n${inside})`
  return inside && `(${node.type.name}${node.attrs.start ?? ''}\n${inside})`
}

/** RUNS=20000 SHOW=5 npm test, to look harder and see what was wrong. */
const env = (globalThis as { process?: { env: Record<string, string> } }).process!.env

describe('there and back again', () => {
  const RUNS = Number(env.RUNS ?? 400)
  it.each(Object.keys(readers))('is read the same by %s', name => {
    make('')
    const { schema } = editor
    const wrong: object[] = []
    for (let seed = 1; seed <= RUNS; seed++) {
      const doc = randomDoc(schema, seed)
      const text = writeMarkdown(doc)
      const holder = document.createElement('div')
      holder.innerHTML = readers[name](text)
      const back = ProseMirrorDOMParser.fromSchema(schema).parse(holder)
      if (seen(back) !== seen(doc)) wrong.push({ seed, wrote: text, was: seen(doc), became: seen(back) })
    }
    if (env.SHOW) for (const w of wrong.slice(0, Number(env.SHOW)) as { seed: number; wrote: string; was: string; became: string }[]) {
      const [a, b] = [w.was.split('\n'), w.became.split('\n')]
      const i = a.findIndex((line, n) => line !== b[n])
      console.log(`#${w.seed}\n${a[i]}\n${b[i]}\n--\n${w.wrote}\n`)
    }
    expect(wrong.length).toBe(0)
  })
})
