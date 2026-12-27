import { CURSOR, END, JOINER, NBSP, START, glueRule, quoteRule, replaceRule, type Locale, type Rule } from 'tiptap-locale-typography'

const UNITS =
  'kg|g|mg|lbs|lb|oz|km|cm|mm|m|mi|ft|yd|ml|l|L|mph|kph|kW|kWh|W|V|A|Hz|kHz|MHz|GHz|kB|KB|MB|GB|TB|px|pt|am|pm|a\\.m\\.|p\\.m\\.|AM|PM|' +
  'million|billion|percent|seconds|second|minutes|minute|hours|hour|days|day|weeks|week|months|month|years|year|degrees'
const UNIT = `(?:(?:${UNITS})${END}|°C|°F|°)`
const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec'
const FRACTION = '[¼½¾⅓⅔⅛⅜⅝⅞]'
const TO = `–${JOINER}`

const PAIR = new RegExp(`(?<![\\p{L}\\p{N}\\-–.,:/+#$])(\\d{1,4})-(\\d{1,4})(?![\\p{N}${CURSOR}]|[\\-–/:.,]\\d)`, 'gu')
const BEFORE = new RegExp(`${START}(?:pp\\.?|p\\.|pages|chapters|ages|aged|between|about|around|scale of|${MONTHS})\\.?[ \\u00A0]$`, 'iu')
const AFTER = new RegExp(`^(?:[ \\u00A0]?(?:${UNIT}|%)|[ \\u00A0](?:${MONTHS}|people|times|players|pages)${END}|-(?:year|day|week|month|hour|minute|mile)s?${END})`, 'u')
/** 30-40 eggs, but not 9-11 attacks. */
const COUNTED = /^[ \u00A0](?!(?:is|was|has|this|as|its|plus|versus)(?!\p{L}))\p{Ll}+s(?![\p{L}\p{N}\uE000])/u
const CLOCK = new RegExp(`(?<=(?<![\\d:.])\\d{1,2}:\\d{2})-(?=\\d{1,2}:\\d{2}(?![\\d:${CURSOR}]))`, 'gu')
const isYear = (n: string) => /^(?:1[4-9]|20)\d\d$/.test(n)

const range: Rule = {
  name: 'range',
  label: 'Ranges',
  find: text => [
    ...[...text.matchAll(PAIR)].flatMap(({ index, 0: found, 1: a, 2: b }) => {
      if (/^0/.test(a) || /^0/.test(b)) return []
      const rising = Number(a) < Number(b)
      const years = isYear(a) && ((isYear(b) && rising) || (b.length === 2 && Number(b) > Math.max(12, Number(a.slice(2)))))
      const after = text.slice(index + found.length)
      const things = a.length < 4 && b.length < 4 && !(a === '9' && b === '11') && COUNTED.test(after)
      const named = rising && (things || BEFORE.test(text.slice(0, index)) || AFTER.test(after))
      const at = index + a.length
      return years || named ? [{ from: at, to: at + 1, insert: TO }] : []
    }),
    ...[...text.matchAll(CLOCK)].map(({ index }) => ({ from: index, to: index + 1, insert: TO })),
    // Already right, but free to break after the dash.
    ...[...text.matchAll(/(?<=\p{Nd})–(?=\p{Nd})/gu)].map(({ index }) => ({ from: index + 1, to: index + 1, insert: JOINER })),
  ],
}

/** Kept here until it has been used for a while. It belongs in tiptap-locale-typography. */
export const english: Locale = {
  lang: 'en',
  rules: [
    // '90s and 'tis have an apostrophe, although it looks like a quote that opens. It comes first, so it wins.
    replaceRule('apostrophe', 'Leading apostrophes', new RegExp(`(?<![\\p{L}\\p{N}])['‘](?=\\d0s${END}|(?:tis|twas|til|em|cause)${END})`, 'giu'), '’'),
    quoteRule('Quotation marks and apostrophes', { double: ['“', '”'], single: ['‘', '’'], apostrophe: '’' }),
    replaceRule('dash', 'Dashes', /(?<=[^\s\-–—][ \u00A0]?)--(?!-)/gu, '—'),
    replaceRule('spaced-dash', 'Spaced dashes', /(?<=[^\s\-–—] )-(?= )/gu, '–'),
    range,
    replaceRule('minus', 'Minus signs', new RegExp(`(?<=^|[\\s(])-(?=\\d+(?:\\.\\d+)?[ \\u00A0]?(?:°|degrees${END}))`, 'gu'), '−'),
    replaceRule('multiply', 'Multiplication signs', /(?<=\d) x (?=\d)|(?<=\d)x(?=\d+(?:\.\d+)? ?(?:mm|cm|m|in|ft|px)(?![\p{L}\p{N}\uE000]))/gu, `${NBSP}×${NBSP}`),
    replaceRule('ellipsis', 'Ellipses', /(?<!\.)\.{3}(?!\.)/g, '…'),
    glueRule('units', 'Numbers and units', new RegExp(`(?:(?<![\\p{L}\\p{N}])|(?<=\\dx))(?:\\d+(?:[.,]\\d+)*${FRACTION}?|${FRACTION}) (?=${UNIT})`, 'gu')),
    glueRule('numbering', 'References', new RegExp(`${START}(?:pp?\\.|No\\.|fig\\.|ch\\.|vol\\.|page|chapter|figure|table|step|section) (?=\\d)`, 'giu')),
    glueRule('dates', 'Dates', new RegExp(`(?<![\\p{L}\\p{N}])\\d{1,2} (?=(?:${MONTHS})${END})|${START}(?:${MONTHS})\\.? (?=\\d{1,2}(?![\\p{N}${CURSOR}]))`, 'gu')),
    glueRule('titles', 'Titles', new RegExp(`${START}(?:Mr|Mrs|Ms|Dr|Prof|St)\\.? (?=\\p{Lu})`, 'gu')),
  ],
}
