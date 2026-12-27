import { getExtensionField, type AnyExtension, type JSONContent } from '@tiptap/core'
import { DOMSerializer, Fragment, type Mark, type Node as ProseMirrorNode } from '@tiptap/pm/model'

/*
  Writes Markdown, and only that. What Markdown has no sign for is written as HTML, which it allows.
  Text is escaped where it would mean something, and nowhere else.
*/

export interface MarkdownOptions {
  /** Extensions with a renderMarkdown of their own, for blocks that are not known here. */
  extensions?: AnyExtension[]
}

/** Signs that hug the words, and the tag to use where the sign would not be understood. */
const SIGNS: Record<string, [string, string]> = { bold: ['**', 'strong'], italic: ['*', 'em'], strike: ['~~', 's'] }

const escapeText = (text: string, tildes: boolean, inTable: boolean) =>
  text
    .replace(/[\\`[\]]/g, '\\$&')
    .replace(/\*/g, (sign, at: number, all: string) => (/\s/.test(all[at - 1] ?? '') && /\s/.test(all[at + 1] ?? '') ? sign : '\\*'))
    .replace(/_/g, (sign, at: number, all: string) => (/[\p{L}\p{N}]/u.test(all[at - 1] ?? '') && /[\p{L}\p{N}]/u.test(all[at + 1] ?? '') ? sign : '\\_'))
    .replace(/<(?=[a-z/!?])/gi, '\\<')
    .replace(/&(?=#?\w+;)/g, '&amp;')
    .replace(/~/g, tildes ? '\\~' : '~')
    .replace(/\|/g, inTable ? '\\|' : '|')

/** What would make a line something other than text: a heading, a list, a quote, a rule, a table. */
const escapeLine = (line: string) =>
  line
    .replace(/^(#{1,6}|[-+*])(?=[ \t]|$)/, '\\$1')
    .replace(/^(\d{1,9})([.)])(?=[ \t]|$)/, '$1\\$2')
    .replace(/^(?=>|=+[ \t]*$|(?=.*-)[-:| \t]+$)/, '\\')

const address = (href: string) => {
  const url = href.trim().replace(/\s/g, encodeURIComponent).replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\|/g, '%7C').replace(/\\/g, '%5C')
  let open = 0
  for (const sign of url) if ((open += sign === '(' ? 1 : sign === ')' ? -1 : 0) < 0) break
  return open ? url.replace(/[()]/g, '\\$&') : url
}

interface Piece {
  text: string
  marks: Mark[]
  kind: 'word' | 'space' | 'break' | 'code' | 'raw'
}
interface Token {
  text: string
  /** The mark it opens or closes. Both ends share the object. */
  span?: { mark: Mark; tag: boolean }
  end?: boolean
}

const has = (piece: Piece | undefined, mark: Mark) => !!piece?.marks.some(m => m.eq(mark))
const spaceAt = (text: string) => !text || /\s/u.test(text)
const last = (text: string) => [...text.slice(-2)].at(-1) ?? ''
const first = (text: string) => [...text.slice(0, 2)][0] ?? ''

export function writeMarkdown(doc: ProseMirrorNode, { extensions = [] }: MarkdownOptions = {}): string {
  const { schema } = doc.type
  const dom = DOMSerializer.fromSchema(schema)
  const html = (node: ProseMirrorNode) => {
    const holder = document.createElement('div')
    holder.append(dom.serializeNode(node))
    return holder.innerHTML
  }

  /** The tags of a mark without a sign, as the document's own HTML has them. */
  function tags(mark: Mark): [string, string] {
    const holder = document.createElement('div')
    holder.append(dom.serializeNode(schema.text('\uE001', [mark])))
    const [open = '', close = ''] = holder.innerHTML.split('\uE001')
    return [open, close]
  }

  function inline(parent: Fragment, { oneLine = false, inTable = false, slanted = null as Mark | null, around = '' } = {}): string {
    const pieces: Piece[] = []
    const tildes = ((around || parent.textBetween(0, parent.size)).match(/~/g)?.length ?? 0) > 1
    parent.forEach(node => {
      const marks = slanted && !slanted.isInSet(node.marks) ? [...node.marks, slanted] : [...node.marks]
      if (node.isText && marks.some(m => m.type.name === 'code')) return pieces.push({ text: node.text!, marks: marks.filter(m => m.type.name !== 'code'), kind: 'code' })
      if (node.type.name === 'hardBreak') return pieces.push({ text: '', marks, kind: 'break' })
      if (!node.isText) return pieces.push({ text: html(node), marks, kind: 'raw' })
      // The space around words is not marked: "**word **" is not bold.
      for (const text of node.text!.match(/^\s+|\s+$|\S(?:.*\S)?/gsu) ?? []) pieces.push({ text, marks, kind: /\S/u.test(text) ? 'word' : 'space' })
    })
    const hollow = (p?: Piece) => p?.kind === 'space' || p?.kind === 'break'
    while (hollow(pieces[0])) pieces.shift()
    while (hollow(pieces.at(-1))) pieces.pop()
    pieces.forEach((piece, i) => {
      if (!hollow(piece)) return
      const left = pieces.slice(0, i).findLast(p => !hollow(p))
      const right = pieces.slice(i).find(p => !hollow(p))
      piece.marks = piece.marks.filter(m => has(left, m) && has(right, m))
    })
    // A space next to a break is not seen.
    const seen = pieces.filter((p, i) => p.kind !== 'space' || (pieces[i - 1]?.kind !== 'break' && pieces[i + 1]?.kind !== 'break'))

    const tokens: Token[] = []
    const open: NonNullable<Token['span']>[] = []
    const reach = (mark: Mark, from: number) => {
      let i = from
      while (has(seen[i], mark)) i++
      return i
    }
    for (let i = 0; i <= seen.length; i++) {
      const piece = seen[i]
      // Close from the inside out, until all that is open belongs here.
      while (open.some(span => !has(piece, span.mark))) {
        const span = open.pop()!
        tokens.push({ text: '', span, end: true })
      }
      if (!piece) break
      // What goes on the longest is outermost.
      const fresh = piece.marks.filter(m => !open.some(span => span.mark.eq(m))).sort((a, b) => reach(b, i) - reach(a, i))
      for (const mark of fresh) {
        const span = { mark, tag: !SIGNS[mark.type.name] }
        open.push(span)
        tokens.push({ text: '', span })
      }
      const next = seen[i + 1]
      if (piece.kind === 'break') tokens.push({ text: oneLine || !i || seen[i - 1].kind === 'break' || next?.kind === 'break' ? '<br>' : '  \n' })
      else if (piece.kind === 'code') {
        // A cell cannot tell the end of "\\|" in code from the end of itself.
        if (inTable && piece.text.includes('\\|')) tokens.push({ text: `<code>${escapeText(piece.text, tildes, true)}</code>` })
        else {
          const text = piece.text.replace(/\n/g, ' ')
          const fence = '`'.repeat(1 + Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length)))
          const pad = /^`|`$|^ .*[^ ].* $/.test(text) ? ' ' : ''
          tokens.push({ text: fence + pad + (inTable ? text.replace(/\|/g, '\\|') : text) + pad + fence })
        }
      } else tokens.push({ text: piece.kind === 'raw' ? piece.text : escapeText(piece.text.replace(/\s*\n\s*/g, ' '), tildes, inTable) })
    }

    const spell = ({ text, span, end }: Token): string => {
      if (!span) return text
      const { mark, tag } = span
      if (mark.type.name === 'link') return end ? `](${address(mark.attrs.href ?? '')}${mark.attrs.title ? ` "${String(mark.attrs.title).replace(/["\\]/g, '\\$&')}"` : ''})` : '['
      const [sign, name] = SIGNS[mark.type.name] ?? []
      if (!sign) return tags(mark)[end ? 1 : 0]
      return tag ? `<${end ? '/' : ''}${name}>` : sign
    }

    // Signs only work beside the right characters. Where they would not, there is a tag, and that can be what the next sign stands beside.
    for (let again = true; again; ) {
      again = false
      for (let i = 0; i < tokens.length; i++) {
        const isSign = (t?: Token) => !!t?.span && !t.span.tag
        if (!isSign(tokens[i]) || isSign(tokens[i - 1])) continue
        let to = i
        while (isSign(tokens[to + 1])) to++
        const run = tokens.slice(i, to + 1)
        const before = last(tokens.slice(0, i).map(spell).join(''))
        const after = first(tokens.slice(to + 1).map(spell).join(''))
        const inner = run[0].end ? before : after
        const outer = run[0].end ? after : before
        // Not every reader agrees on what is punctuation, so it has to work either way.
        const works = !run.some(t => t.end !== run[0].end) && !spaceAt(inner) && (!/[\p{P}\p{S}]/u.test(inner) || spaceAt(outer) || /[\p{P}]/u.test(outer)) && outer !== '*' && inner !== '*'
        // Inside another sign, one in the middle of a word can be read as the other end of that.
        const depth = tokens.slice(0, run[0].end ? to + 1 : i).reduce((n, t) => n + (isSign(t) ? (t.end ? -1 : 1) : 0), 0)
        const vague = depth > 0 && !spaceAt(outer) && (!/[\p{P}]/u.test(outer) || /[\p{P}\p{S}]/u.test(inner))
        if (!works || vague) {
          run.forEach(t => (t.span!.tag = true))
          again = true
          continue
        }
        // "***a* b**" is read in more ways than one, so what opens together has to close together.
        if (run[0].end || run.length < 2) continue
        const ends = run.map(t => tokens.findIndex(end => end.end && end.span === t.span))
        if (Math.max(...ends) - Math.min(...ends) < run.length) continue
        run.slice(1).forEach(t => (t.span!.tag = true))
        again = true
      }
    }
    return tokens
      .map((t, i) => (tokens[i + 1] && spell(tokens[i + 1]) === '[' && tokens[i + 1].span ? spell(t).replace(/!$/, '\\!') : spell(t)))
      .join('')
      .split('\n')
      .map(line => (inTable ? line : escapeLine(line.replace(/^[ \t]+/, ''))))
      .join('\n')
  }

  const indent = (text: string, by: string, start = by) => text.split('\n').map((line, i) => (i ? (line ? by + line : by.trimEnd()) : start + line)).join('\n')

  /** A line with nothing on it. */
  const bare = (node?: ProseMirrorNode | null) => !node || (node.isTextblock && !node.textContent.trim() && node.children.every(child => child.isText || child.type.name === 'hardBreak'))
  /** Whether a block can follow a line of text without a blank line between. */
  const follows = (node: ProseMirrorNode) => (node.type.name === 'bulletList' || (node.type.name === 'orderedList' && node.attrs.start === 1)) && !bare(node.firstChild?.firstChild)

  function list(node: ProseMirrorNode, other: boolean): string {
    const ordered = node.type.name === 'orderedList'
    const items = node.children
    const tight = items.every(item => item.childCount < 2 || (!bare(item.firstChild) && item.children.slice(1).every(follows)))
    return items
      .map((item, i) => {
        const marker = ordered ? `${Math.max(0, node.attrs.start ?? 1) + i}${other ? ')' : '.'}` : other ? '+' : '-'
        // Something has to stand on the first line, or what comes next would be the item.
        const start = item.childCount > 1 && bare(item.firstChild) ? '<br>\n\n' : ''
        return indent(start + blocks(item.content, tight ? '\n' : '\n\n'), ' '.repeat(marker.length + 1), `${marker} `).trimEnd()
      })
      .join(tight ? '\n' : '\n\n')
  }

  function table(node: ProseMirrorNode): string {
    const rows = node.children.map(row => row.children)
    if (rows.flat().some(cell => cell.attrs.colspan > 1 || cell.attrs.rowspan > 1)) return html(node)
    const text = (cell: ProseMirrorNode) =>
      cell.children.map(child => (child.isTextblock ? inline(child.content, { oneLine: true, inTable: true, around: cell.textContent }) : html(child).replace(/\|/g, '\\|'))).filter(Boolean).join('<br>')
    const lines = rows.map(row => row.map(text))
    // Markdown wants a header, so a table without one gets an empty one.
    if (!rows[0].every(cell => cell.type.name === 'tableHeader')) lines.unshift(rows[0].map(() => ''))
    const right = rows[0].map((_, column) => rows.every(row => row[column]?.attrs.numeric))
    const width = right.map((_, column) => Math.max(3, ...lines.map(line => line[column]?.length ?? 0)))
    const write = (line: string[]) => `| ${line.map((cell, i) => (right[i] ? cell.padStart(width[i]) : cell.padEnd(width[i]))).join(' | ')} |`
    return [write(lines[0]), `| ${width.map((n, i) => (right[i] ? `${'-'.repeat(n - 1)}:` : '-'.repeat(n))).join(' | ')} |`, ...lines.slice(1).map(write)].join('\n')
  }

  /** A block from an extension of the host's, written as Tiptap's own Markdown would have it. */
  function foreign(node: ProseMirrorNode): string {
    const extension = extensions.find(e => e.name === node.type.name)
    const write = extension && getExtensionField<((node: JSONContent, helpers: object, context: object) => string) | null>(extension, 'renderMarkdown', extension)
    if (!write) return html(node)
    const children = (nodes: JSONContent | JSONContent[], between = '') => {
      const inside = Fragment.from([nodes].flat().map(json => schema.nodeFromJSON(json)))
      return inside.firstChild?.isInline ? inline(inside) : blocks(inside, between || '\n\n')
    }
    return write(node.toJSON(), { renderChildren: children, renderChild: children, indent: (text: string) => indent(text, '  '), wrapInBlock: (prefix: string, text: string) => indent(text, prefix) }, { index: 0, level: 0 })
  }

  function block(node: ProseMirrorNode, other: boolean): string {
    switch (node.type.name) {
      case 'paragraph':
        return inline(node.content)
      case 'heading':
        return `${'#'.repeat(node.attrs.level)} ${inline(node.content, { oneLine: true }).replace(/(^|\s)(#+)$/, '$1\\$2')}`.trimEnd()
      case 'blockquote':
        return indent(blocks(node.content), '> ')
      case 'bulletList':
      case 'orderedList':
        return list(node, other)
      case 'codeBlock': {
        const fence = '`'.repeat(Math.max(3, ...(node.textContent.match(/`+/g) ?? []).map(run => run.length + 1)))
        return `${fence}${node.attrs.language ?? ''}\n${node.textContent}\n${fence}`
      }
      case 'horizontalRule':
        return '---'
      case 'table':
        return table(node)
      // Markdown has no aside, but it allows HTML. The blank lines keep the inside Markdown.
      case 'aside':
        return `<aside>\n\n${blocks(node.content)}\n\n</aside>`
      case 'figure': {
        const caption = inline(node.content, { oneLine: true, slanted: schema.marks.italic?.create() ?? null })
        return `![${(node.attrs.alt ?? '').replace(/[[\]\\]/g, '\\$&')}](${address(node.attrs.src)})${caption && `\n\n${caption}`}`
      }
      default:
        return foreign(node)
    }
  }

  /** Two lists beside each other would become one, so every other one has another marker. */
  function blocks(content: Fragment, between = '\n\n'): string {
    let before = ''
    let other = false
    const written: string[] = []
    content.forEach(node => {
      const flip = node.type.name === before && !other
      const text = block(node, flip)
      if (!text) return
      other = flip
      before = node.type.name
      written.push(text)
    })
    return written.join(between)
  }

  return blocks(doc.content)
}
