// @vitest-environment jsdom
import type { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { typeset } from 'tiptap-locale-typography'
import { createEditor, review, toHTML, toMarkdown } from '../src/core/editor.ts'
import { describe as describe_ } from '../src/core/describe.ts'
import { insertImages, missingAlt } from '../src/core/figure.ts'
import { en, labelsFor, sv } from '../src/core/labels/index.ts'
import { cleanPaste } from '../src/core/paste.ts'
import { parseSuggestions, reviewPrompt } from '../src/core/review.ts'
import { getSuggestions } from '../src/core/suggestions.ts'
import { english, typographyFor } from '../src/core/typography/index.ts'
import { changeTable, currentTable, isNumeric } from '../src/core/table.ts'
import { defaultTheme, themeCSS, type Font } from '../src/core/theme.ts'

let editor: Editor
const basic = (lang = 'sv') => ({ element: document.createElement('div'), labels: () => labelsFor(lang), lang: () => lang, typography: () => typographyFor(lang) })
const make = (content = '', lang = 'sv') => (editor = createEditor({ ...basic(lang), content }))
const swedish = { text: 'sv', ui: 'sv', typography: typographyFor('sv') }
afterEach(() => editor?.destroy())
const show = (s: string) => s.replaceAll('\u00A0', '_').replaceAll('&nbsp;', '_').replaceAll('\u2060', '')
const live = () => new AbortController().signal

const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0}</style></head><body>
<!--StartFragment--><h1 style='margin-top:12pt'><span style='font-size:20pt;font-weight:bold'>Protokoll<o:p></o:p></span></h1>
<p class=MsoNormal><span style='font-family:Calibri'>Vi <b>beslutade</b> om <span style='font-weight:bold'>nya</span> tider.<o:p></o:p></span></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-18pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span style='font:7pt "Times New Roman"'>&nbsp;&nbsp; </span></span><![endif]>Kaffe</p>
<p class=MsoListParagraphCxSpMiddle style='text-indent:-18pt;mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>o<span>&nbsp; </span></span>Bryggt</p>
<p class=MsoListParagraphCxSpLast style='text-indent:-18pt;mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp; </span></span>Bullar</p>
<p class=MsoNormal>Slut.</p>
<p class=MsoListParagraph style='mso-list:l1 level1 lfo2'><span style='mso-list:Ignore'>1.<span>&nbsp; </span></span>Ett</p><!--EndFragment--></body></html>`

describe('paste', () => {
  it('cleans Word and makes its lists real', () => {
    const { html, receipt } = cleanPaste(WORD)
    expect(html.replace(/\s*\n\s*/g, '')).toBe(
      '<h1>Protokoll</h1><p>Vi <b>beslutade</b> om <strong>nya</strong> tider.</p>' +
        '<ul><li>Kaffe<ul><li>Bryggt</li></ul></li><li>Bullar</li></ul><p>Slut.</p><ol><li>Ett</li></ol>',
    )
    expect(receipt).toMatchObject({ source: 'word', lists: 2, removed: { empty: 1 } })
    expect(receipt.removed.styles).toBeGreaterThan(5)
  })
  it('does not make a whole Google Docs text bold', () => {
    const { html, receipt } = cleanPaste(
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.4"><span style="font-weight:400">Hej </span><span style="font-weight:700">du</span></p></b>',
    )
    expect(html).toBe('<p>Hej <strong>du</strong></p>')
    expect(receipt.source).toBe('docs')
  })
  it('says when pictures were left behind', () => {
    const { html, receipt } = cleanPaste('<p>Se <a href="https://a.se" class="x">här</a><img src="https://a.se/b.png"></p>')
    expect(html).toBe('<p>Se <a href="https://a.se">här</a></p>')
    expect(sv.receipt(receipt)).toBe('Klistrat. Bort: 1 klass. 1 bild följde inte med.')
  })
  it('keeps no scripts or handlers', () => {
    const { html } = cleanPaste('<p onclick="x()">a</p><script>x()</script><a href="https://a.se" onmouseover="x()">b</a>')
    expect(html).toBe('<p>a</p><a href="https://a.se">b</a>')
  })
})

describe('export', () => {
  const HTML = '<h1>Titel</h1><p>Hej <strong>du</strong>, se <a href="https://a.se">här</a>.</p><aside><p>Bra att veta.</p></aside><ul><li><p>Ett</p></li></ul>'
  it('gives back the HTML it was given', () => {
    make(HTML)
    expect(toHTML(editor)).toBe(HTML)
  })
  it('drops empty paragraphs at the end, and an empty text is an empty string', () => {
    make('<p>a</p><p></p><p></p>')
    expect(toHTML(editor)).toBe('<p>a</p>')
    editor.commands.clearContent()
    expect(toHTML(editor)).toBe('')
  })
  it('writes Markdown', () => {
    make(HTML)
    expect(toMarkdown(editor)).toBe('# Titel\n\nHej **du**, se [här](https://a.se).\n\n<aside>\n\nBra att veta.\n\n</aside>\n\n- Ett')
  })
  it('refuses javascript links', () => {
    make('<p><a href="javascript:alert(1)">x</a></p>')
    expect(toHTML(editor)).not.toContain('javascript')
  })
})

describe('review', () => {
  const TEXT = '<p>Det är faktiskt så att vi har öppet 10–\u206012 varje dag.</p><p>Kom <strong>gärna</strong> förbi, det tar 5\u00A0minuter.</p>'
  const ask = (answer: unknown) => review(editor, async () => answer as string, 'x', live(), swedish)
  const list = () => getSuggestions(editor.state).items

  it('sends plain text and places the answer, invisible characters or not', async () => {
    make(TEXT)
    let seen: string[] = []
    const n = await review(editor, async r => {
      seen = r.blocks
      return [
        { block: 0, find: 'öppet 10–12 varje dag', replace: 'öppet 10–13 varje dag' },
        { block: 1, find: 'tar 5 minuter', replace: 'tar 6 minuter' },
      ]
    }, 'x', live(), swedish)
    expect(seen).toEqual(['Det är faktiskt så att vi har öppet 10–12 varje dag.', 'Kom gärna förbi, det tar 5 minuter.'])
    expect(n).toBe(2)
    editor.commands.acceptAllSuggestions()
    expect(show(editor.getText())).toBe('Det är faktiskt så att vi har öppet 10–13 varje dag.\n\nKom gärna förbi, det tar 6_minuter.')
  })
  it('marks only the words that differ', async () => {
    make(TEXT)
    await ask([{ block: 0, find: 'Det är faktiskt så att vi har', replace: 'Det är så att vi har' }])
    expect(list()[0].original).toBe('faktiskt ')
    editor.commands.acceptSuggestion(list()[0].id)
    expect(editor.getText()).toMatch(/^Det är så att vi har/)
  })
  it('leaves no double space when a word goes', async () => {
    make('<p>Kom gärna förbi nu.</p>')
    await ask([{ block: 0, find: 'gärna', replace: '' }])
    editor.commands.acceptAllSuggestions()
    expect(editor.getText()).toBe('Kom förbi nu.')
  })
  it('never lets a waiting suggestion into the export', async () => {
    make(TEXT)
    const before = toHTML(editor)
    await ask([{ block: 1, find: 'gärna', replace: 'alltid' }])
    expect(list()).toHaveLength(1)
    expect(toHTML(editor)).toBe(before)
  })
  it('keeps the formatting around it', async () => {
    make(TEXT)
    await ask([{ block: 1, find: 'gärna', replace: 'alltid' }])
    editor.commands.acceptAllSuggestions()
    expect(toHTML(editor)).toContain('<strong>alltid</strong>')
  })
  it('follows the text while the writer goes on, and gives up when the words change', async () => {
    make(TEXT)
    await ask([{ block: 1, find: 'gärna', replace: 'alltid' }])
    editor.commands.insertContentAt(1, 'Obs! ')
    expect(list()).toHaveLength(1)
    editor.commands.insertContentAt(list()[0].from + 2, 'x')
    expect(list()).toHaveLength(0)
  })
  it('undoes in one step', async () => {
    make(TEXT)
    const before = editor.getText()
    await ask([{ block: 1, find: 'gärna', replace: 'alltid' }, { block: 0, find: 'faktiskt', replace: '' }])
    editor.commands.acceptAllSuggestions()
    editor.commands.undo()
    expect(editor.getText()).toBe(before)
  })
  it('skips what it cannot find, and what overlaps', async () => {
    make(TEXT)
    await ask([
      { block: 0, find: 'finns inte', replace: 'x' },
      { block: 9, find: 'vi', replace: 'x' },
      { block: 0, find: 'har öppet', replace: 'håller öppet' },
      { block: 0, find: 'vi har', replace: 'vi får' },
    ])
    expect(list()).toHaveLength(1)
  })
  it('looks only at the selection', async () => {
    make(TEXT)
    const second = editor.state.doc.child(0).nodeSize + 2
    editor.commands.setTextSelection({ from: second, to: second + 3 })
    let seen: string[] = []
    await review(editor, async r => ((seen = r.blocks), []), 'x', live(), swedish)
    expect(seen).toHaveLength(1)
  })
  it('reads an answer with chatter around it', () => {
    expect(parseSuggestions('Visst!\n```json\n[{"block":0,"find":"a","replace":"b"},{"block":"x"}]\n```')).toEqual([{ block: 0, find: 'a', replace: 'b', reason: '' }])
    expect(() => parseSuggestions('Jag kan inte.')).toThrow()
  })
  it('puts text in as text, whatever the model writes', async () => {
    make('<p>Hej du</p>')
    await ask([{ block: 0, find: 'du', replace: '<img src=x onerror=alert(1)>' }])
    editor.commands.acceptAllSuggestions()
    expect(toHTML(editor)).toContain('&lt;img')
  })
})

describe('theme', () => {
  const fonts: Font[] = [
    { name: 'Flex', family: 'Flex, sans-serif', axes: [{ tag: 'wght', label: 'Vikt', min: 100, max: 1000, default: 400 }, { tag: 'wdth', label: 'Bredd', min: 25, max: 151, default: 100 }, { tag: 'GRAD', label: 'Grad', min: -200, max: 150, default: 0 }] },
  ]
  it('writes the axes as CSS', () => {
    const theme = defaultTheme(fonts)
    theme.heading.axes = { wght: 9999, wdth: 80, GRAD: 50 }
    const css = themeCSS(theme, fonts)
    const heading = /:is\(h1, h2, h3\) \{([^}]+)\}/.exec(css)![1]
    expect(heading).toContain('font-weight: 1000;')
    expect(heading).toContain('font-stretch: 80%;')
    expect(heading).toContain('font-variation-settings: "GRAD" 50;')
  })
  it('survives a font that is gone', () => {
    const theme = defaultTheme(fonts)
    theme.text.font = 'Borta'
    expect(themeCSS(theme, fonts)).toContain('Flex, sans-serif')
  })
})

describe('pictures', () => {
  const PIC = '<figure data-size="wide"><img src="https://a.se/b.jpg" alt="En bulle" width="800" height="600" loading="lazy"><figcaption>Nybakad</figcaption></figure>'
  const file = (type = 'image/png') => new File(['x'], 'a.png', { type })
  const settle = () => new Promise(r => setTimeout(r, 5))
  const withUpload = (upload: (f: File) => Promise<string>, content = '<p>a</p>', refused: string[] = []) =>
    (editor = createEditor({ ...basic(), content, upload: () => upload, onRefusedImage: r => refused.push(r) }))
  URL.createObjectURL = () => 'blob:x'

  it('gives back the figure it was given', () => {
    make(PIC)
    expect(toHTML(editor)).toBe(PIC)
  })
  it('makes a figure of a bare img, and leaves out an empty caption', () => {
    make('<p>a</p><img src="/b.png">')
    expect(toHTML(editor)).toBe('<p>a</p><figure><img src="/b.png" loading="lazy"></figure>')
  })
  it('knows a missing alt text from a decorative picture', () => {
    make('<img src="/a.png"><img src="/b.png" alt="">')
    expect(missingAlt(editor.state.doc)).toHaveLength(1)
    expect(toHTML(editor)).toContain('<img src="/b.png" alt=""')
  })
  it('refuses addresses that are not pictures', () => {
    make('<p>a</p><img src="javascript:alert(1)"><img src="data:text/html,x">')
    expect(toHTML(editor)).toBe('<p>a</p>')
  })
  it('keeps a picture out of the export until the host has it', async () => {
    let done = (_: string) => {}
    withUpload(() => new Promise(r => (done = r)))
    insertImages(editor, [file()])
    expect(editor.state.doc.childCount).toBe(2)
    expect(toHTML(editor)).toBe('<p>a</p>')
    expect(toMarkdown(editor)).toBe('a')
    await settle()
    done('https://a.se/ny.png')
    await settle()
    expect(toHTML(editor)).toBe('<p>a</p><figure><img src="https://a.se/ny.png" loading="lazy"></figure>')
  })
  it('stays gone after undo, and comes back finished after redo', async () => {
    withUpload(async () => 'https://a.se/ny.png')
    insertImages(editor, [file()])
    await settle()
    editor.commands.undo()
    expect(toHTML(editor)).toBe('<p>a</p>')
    editor.commands.redo()
    expect(toHTML(editor)).toContain('https://a.se/ny.png')
  })
  it('can try again when the upload fails', async () => {
    let tries = 0
    withUpload(async () => {
      if (!tries++) throw new Error('nej')
      return 'https://a.se/ny.png'
    })
    insertImages(editor, [file()])
    await settle()
    expect(toHTML(editor)).toBe('<p>a</p>')
    const again = editor.view.dom.querySelector<HTMLButtonElement>('.sats-upload button')!
    expect(again.textContent).toBe('Försök igen')
    again.click()
    await settle()
    expect(toHTML(editor)).toContain('ny.png')
  })
  it('says no to other files, and to all of them without a host', () => {
    const refused: string[] = []
    withUpload(async () => 'x', '<p>a</p>', refused)
    insertImages(editor, [file('image/svg+xml')])
    editor.destroy()
    editor = createEditor({ ...basic(), content: '<p>a</p>', onRefusedImage: r => refused.push(r) })
    insertImages(editor, [file()])
    expect(refused).toEqual(['type', 'nowhere'])
  })
  it('does not cut a paragraph in two', async () => {
    withUpload(async () => '/x.png', '<p>hej du</p><p>b</p>')
    editor.commands.setTextSelection(4)
    insertImages(editor, [file()])
    await settle()
    expect(toHTML(editor)).toBe('<p>hej du</p><figure><img src="/x.png" loading="lazy"></figure><p>b</p>')
  })
  it('writes in the caption when a chosen picture is typed on', () => {
    make(PIC)
    editor.commands.setNodeSelection(0)
    const { view } = editor
    const { from, to } = view.state.selection
    expect(view.someProp('handleTextInput', f => f(view, from, to, '!', () => view.state.tr))).toBe(true)
    expect(toHTML(editor)).toBe(PIC.replace('Nybakad', 'Nybakad!'))
  })
  it('writes Markdown with the caption under', () => {
    make(PIC)
    expect(toMarkdown(editor)).toBe('![En bulle](https://a.se/b.jpg)\n\n*Nybakad*')
  })
  it('asks for an alt text with the text around as context', async () => {
    make(`<p>Före</p>${PIC}<p>Efter</p>`)
    let seen = ''
    const alt = await describe_(editor, async r => ((seen = r.prompt), '"En kanelbulle på ett fat."\n'), 6, live(), 'sv')
    expect(alt).toBe('En kanelbulle på ett fat.')
    expect(seen).toContain('"före": "Före"')
    expect(seen).toContain('"bildtext": "Nybakad"')
    expect(seen).toContain('"efter": "Efter"')
  })
})

describe('languages', () => {
  const show = (s: string) => s.replaceAll('\u00A0', '_').replaceAll('\u2060', '^')
  const cases: Array<[string, string]> = [
    [`She said "it's 'fine'" -- twice.`, 'She said “it’s ‘fine’” — twice.'],
    ["the '90s and rock 'n' roll", 'the ’90s and rock ‘n’ roll'],
    ['10 kg, 5% off, 3:15 pm', '10_kg, 5% off, 3:15_pm'],
    ['pages 10-12 and 1914-1918', 'pages 10–^12 and 1914–^1918'],
    ['March 25-26, 5:00-8:30 pm', 'March_25–^26, 5:00–^8:30_pm'],
    ['30-40 eggs', '30–^40 eggs'],
    ['20x30 cm', '20_×_30_cm'],
    ['Dr. Smith on 27 December', 'Dr._Smith on 27_December'],
    ['9-11 attacks', '9-11 attacks'],
    ['call 312-666-2372 or 555-1234 today', 'call 312-666-2372 or 555-1234 today'],
    ['2026-12-27 was', '2026-12-27 was'],
    ['a well-known 24-7 shop', 'a well-known 24-7 shop'],
  ]
  it.each(cases)('English: %s', (input, output) => {
    const once = typeset(input, english)
    expect(show(once)).toBe(output)
    expect(typeset(once, english)).toBe(once)
  })
  const type = (text: string) => {
    for (const char of text) {
      const { view } = editor
      const { from, to } = view.state.selection
      const plain = () => view.state.tr.insertText(char, from, to)
      if (!view.someProp('handleTextInput', f => f(view, from, to, char, plain))) view.dispatch(plain())
    }
  }
  it('sets English as English while typing', () => {
    make('', 'en')
    type(`It's "so" good -- the '90s, 5% `)
    expect(show(editor.getText())).toBe('It’s “so” good — the ’90s, 5% ')
  })
  it('leaves a language without rules alone', () => {
    make('', 'fi')
    type('Hän sanoi "moi" -- 5% ')
    expect(editor.getText()).toBe('Hän sanoi "moi" -- 5% ')
  })
  it('can change language on the way', () => {
    let lang = 'sv'
    editor = createEditor({ element: document.createElement('div'), content: '', labels: () => labelsFor(lang), lang: () => lang, typography: () => typographyFor(lang) })
    type('"a" ')
    lang = 'en'
    type('"b" ')
    expect(editor.getText()).toBe('”a” “b” ')
  })
  it('falls back to English, and lets the host change words', () => {
    expect(labelsFor('sv-FI').bold).toBe('Fet')
    expect(labelsFor('pt').bold).toBe('Bold')
    expect(labelsFor('sv', { review: 'Redigera' }).review).toBe('Redigera')
  })
  it('has nothing Swedish left in the English', () => {
    const words = JSON.stringify(en, (k, v) => (k === 'receipt' ? '' : typeof v === 'function' ? v(2, 2) : v))
      + en.receipt({ source: 'word', lists: 2, removed: { styles: 1, classes: 2, wrappers: 1, empty: 2, office: 1, images: 2 } })
    expect(words).not.toMatch(/[åäö]/i)
  })
  it('has a word in both languages for each axis', () => {
    expect(Object.keys(en.axes)).toEqual(Object.keys(sv.axes))
  })
  it('tells the model which language is which', () => {
    const prompt = reviewPrompt('Tighten.', ['Hej'], { text: 'sv', ui: 'en' })
    expect(prompt).toContain('a text in Swedish')
    expect(prompt).toContain('why, in English')
    expect(reviewPrompt('x', [], { text: 'sv', ui: 'sv' })).toContain('på svenska')
  })
})

const EXCEL = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=ProgId content=Excel.Sheet><style><!--table {mso-displayed-decimal-separator:"\\,";}
.xl65 {mso-style-parent:style0; font-weight:700;} .xl66 {mso-number-format:"0%";}--></style></head><body>
<table border=0 cellpadding=0 cellspacing=0 width=260 style='border-collapse:collapse;width:195pt'>
 <!--StartFragment--><col width=87 span=3 style='width:65pt'>
 <tr height=20 style='height:15.0pt'><td height=20 class=xl65 width=87>Vara</td><td class=xl65 width=87>Antal</td><td class=xl65 width=87>Pris</td></tr>
 <tr height=20><td height=20>Bulle</td><td align=right>1 200</td><td align=right>35 kr</td></tr>
 <tr height=20><td height=20>Kaffe</td><td align=right>85</td><td align=right>28,50 kr</td></tr>
 <![if supportMisalignedColumns]><tr height=0 style='display:none'><td width=87></td><td width=87></td><td width=87></td></tr><![endif]><!--EndFragment--></table></body></html>`

describe('tables', () => {
  const flat = (html: string) => html.replace(/\s*\n\s*/g, '')
  const table = (...rows: string[]) => `<table><tbody>${rows.map(r => `<tr>${r}</tr>`).join('')}</tbody></table>`
  const out = () => toHTML(editor).replaceAll('&nbsp;', ' ')
  const paste = (html: string) => {
    editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent)
    editor.commands.blur()
  }

  it.each(['12', '1 200', '1\u00A0200,50', '-5', '−5 °C', '35 kr', '12 %', '12%', '$4.50', '€ 12', '1,250.75', '2½', '½ dl'.replace('½', '1½'), '+3'])('is a figure: %s', t => expect(isNumeric(t)).toBe(true))
  it.each(['', 'a', '12 bullar', '10–12', '2026-12-27', '031-123 45', 'nr 5', '1a2', '12 34 56 78 90 x y'])('is not: %s', t => expect(isNumeric(t)).toBe(false))

  it('makes a real table of Excel, with header cells and figures to the right', () => {
    make('<p></p>')
    paste(EXCEL)
    expect(flat(out())).toBe(
      '<div class="table-scroll"><table><tbody>' +
        '<tr><th scope="col"><p>Vara</p></th><th data-numeric="" scope="col"><p>Antal</p></th><th data-numeric="" scope="col"><p>Pris</p></th></tr>' +
        '<tr><td><p>Bulle</p></td><td data-numeric=""><p>1 200</p></td><td data-numeric=""><p>35 kr</p></td></tr>' +
        '<tr><td><p>Kaffe</p></td><td data-numeric=""><p>85</p></td><td data-numeric=""><p>28,50 kr</p></td></tr></tbody></table></div>',
    )
  })
  it('puts a table in the first text in order, without calling it a change', () => {
    const calls: string[] = []
    editor = createEditor({ ...basic(), content: table('<th>Vara</th><th>Pris</th>', '<td>Bulle</td><td>35 kr</td>'), onUpdate: () => calls.push('update'), onTransaction: () => calls.push('transaction') })
    expect(out()).toContain('<td data-numeric=""><p>35 kr</p></td>')
    expect(calls).toEqual([])
    editor.commands.insertContentAt(1, '<p>a</p>')
    expect(calls).toContain('update')
  })
  it('says where it came from', () => {
    expect(cleanPaste(EXCEL).receipt.source).toBe('excel')
    expect(cleanPaste('<google-sheets-html-origin><table><tr><td>a</td><td>1</td></tr></table>').receipt.source).toBe('sheets')
  })
  it('finds a header of words over figures, and none where there is none', () => {
    expect(cleanPaste('<table><tr><td>År</td><td>Antal</td></tr><tr><td>2025</td><td>12</td></tr></table>').html).toContain('<th>År</th><th>Antal</th>')
    expect(cleanPaste('<table><tr><td>Anna</td><td>Göteborg</td></tr><tr><td>Bo</td><td>Lund</td></tr></table>').html).not.toContain('<th>')
    expect(cleanPaste('<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>').html).not.toContain('<th>')
  })
  it('finds a bold first row from Word, and drops the bold', () => {
    const { html } = cleanPaste(`<table class=MsoTableGrid><tr><td><p class=MsoNormal><b>Namn<o:p></o:p></b></p></td><td><p class=MsoNormal><span style='font-weight:bold'>Ort</span></p></td></tr><tr><td><p class=MsoNormal>Bo</p></td><td><p class=MsoNormal>Lund</p></td></tr></table>`)
    expect(html).toContain('<th><p>Namn</p></th><th><p>Ort</p></th>')
    expect(html).toContain('<td><p>Bo</p></td>')
  })
  it('keeps merged cells, and unpacks a box that is only a frame', () => {
    expect(cleanPaste('<table><tr><td colspan=2 style="x:y">a</td></tr><tr><td>b</td><td>c</td></tr></table>').html).toContain('<td colspan="2">a</td>')
    expect(cleanPaste('<table><tr><td><p>Bara text</p></td></tr></table>').html).toBe('<p>Bara text</p>')
  })
  it('gives back the table it was given', () => {
    make(table('<th>A</th><th>B</th>', '<td colspan="2">x</td>', '<td>y</td><td><ul><li>z</li></ul></td>'))
    const once = out()
    editor.commands.setContent(once)
    expect(out()).toBe(once)
    expect(once).toContain('<td colspan="2"><p>x</p></td>')
  })
  it('sets figures right on load, but not a column with words in it', () => {
    make(table('<th>Ort</th><th>Antal</th><th>Kod</th>', '<td>Lund</td><td>12</td><td>12</td>', '<td>Kil</td><td>–</td><td>saknas</td>'))
    expect(out().match(/data-numeric/g)).toHaveLength(3)
    expect(out()).toContain('<th data-numeric="" scope="col"><p>Antal</p></th>')
  })
  it('leaves a column of mixed units alone', () => {
    make(table('<td>5 dl</td><td>5 g</td>', '<td>150 g</td><td>150 g</td>'))
    expect(out().match(/data-numeric/g)).toHaveLength(2)
  })
  it('marks which way a header points', () => {
    make(table('<th></th><th>2025</th>', '<th>Lund</th><td>1</td>'))
    expect(out()).toContain('<th scope="row"><p>Lund</p></th>')
  })
  it('writes Markdown with the figures to the right', () => {
    make(table('<th>Ort</th><th>Antal</th>', '<td>Lund</td><td>12</td>'))
    expect(toMarkdown(editor)).toMatch(/^\| Ort\s+\| Antal \|\n\| -+ \| -+: \|\n\| Lund\s+\|\s*12\s*\|$/)
  })
  const word = (text: string) => {
    let at = 0
    editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === text) at = pos })
    editor.commands.setTextSelection(at + 1)
  }
  const cells = () => [...new DOMParser().parseFromString(toHTML(editor), 'text/html').querySelectorAll('tr')].map(r => [...r.children].map(c => c.textContent).join(''))
  it('adds, moves and removes rows and columns, and leaves the header on top', () => {
    make(table('<th>H</th><th>I</th>', '<td>a</td><td>b</td>', '<td>c</td><td>d</td>'))
    word('a')
    expect(currentTable(editor)).toMatchObject({ headerRow: true, headerColumn: false, up: false, down: true, left: false, right: true, merge: false, split: false })
    changeTable(editor, 'down')
    expect(cells()).toEqual(['HI', 'cd', 'ab'])
    expect(editor.state.selection.$from.parent.textContent).toBe('a')
    word('d')
    changeTable(editor, 'left')
    expect(cells()).toEqual(['IH', 'dc', 'ba'])
    word('H')
    expect(currentTable(editor)).toMatchObject({ up: false, down: false })
    word('c')
    changeTable(editor, 'rowBelow')
    changeTable(editor, 'columnRight')
    expect(cells()).toHaveLength(4)
    word('c')
    changeTable(editor, 'deleteRow')
    expect(cells()).toEqual(['IH', '', 'ba'])
    changeTable(editor, 'deleteTable')
    expect(toHTML(editor)).toBe('')
  })
  it('can switch the header off and on', () => {
    make(table('<th>H</th><th>I</th>', '<td>a</td><td>b</td>'))
    word('a')
    changeTable(editor, 'headerRow')
    expect(out()).not.toContain('<th')
    changeTable(editor, 'headerColumn')
    expect(currentTable(editor)).toMatchObject({ headerRow: false, headerColumn: true })
  })
  it('does not fill undo with its own tidying', () => {
    make(table('<td>a</td><td>x</td>'))
    const before = out()
    word('x')
    editor.commands.insertContentAt({ from: editor.state.selection.from - 1, to: editor.state.selection.from }, '12')
    expect(out()).toContain('data-numeric')
    editor.commands.undo()
    expect(out()).toBe(before)
  })
})
