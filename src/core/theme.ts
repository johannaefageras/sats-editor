export interface Axis {
  tag: string
  /** Only for axes the editor has no word for. It knows the common ones, in each language. */
  label?: string
  min: number
  max: number
  step?: number
  default: number
}

export interface Font {
  name: string
  /** The CSS font stack. */
  family: string
  /** Leave out `opsz`: the browser sets optical size by itself. */
  axes: Axis[]
  /** Set this if the font has old-style figures (the `onum` feature). */
  oldstyle?: boolean
}

export interface Voice {
  font: string
  leading: number
  axes: Record<string, number>
}

export interface Theme {
  text: Voice & { size: number; measure: number }
  heading: Voice & { scale: number; tracking: number }
  hyphens: boolean
  oldstyle: boolean
}

export const systemFonts: Font[] = [
  { name: 'Sans', family: 'system-ui, sans-serif', axes: [{ tag: 'wght', min: 400, max: 700, step: 300, default: 400 }] },
  { name: 'Serif', family: 'ui-serif, Georgia, serif', axes: [{ tag: 'wght', min: 400, max: 700, step: 300, default: 400 }] },
]

export const findFont = (fonts: Font[], name: string) => fonts.find(f => f.name === name) ?? fonts[0]

export const defaultTheme = (fonts: Font[]): Theme => ({
  text: { font: fonts[0].name, size: 19, leading: 1.55, measure: 34, axes: {} },
  heading: { font: fonts[0].name, scale: 1.32, leading: 1.12, tracking: -0.01, axes: { wght: 700 } },
  hyphens: false,
  oldstyle: false,
})

const round = (n: number, digits = 3) => Number(n.toFixed(digits))
const clamp = (n: number, axis: Axis) => Math.min(axis.max, Math.max(axis.min, n))

function voice(font: Font, axes: Record<string, number>, extraWeight = 0): string[] {
  const custom: string[] = []
  const lines: string[] = []
  for (const axis of font.axes) {
    const value = clamp((axes[axis.tag] ?? axis.default) + (axis.tag === 'wght' ? extraWeight : 0), axis)
    if (axis.tag === 'wght') lines.push(`font-weight: ${value};`)
    else if (axis.tag === 'wdth') lines.push(`font-stretch: ${value}%;`)
    else custom.push(`"${axis.tag}" ${value}`)
  }
  lines.push(`font-variation-settings: ${custom.join(', ') || 'normal'};`)
  return lines
}

const rule = (selector: string, lines: string[]) => `${selector} {\n${lines.map(l => `  ${l}`).join('\n')}\n}`

/** The same CSS dresses the text in the editor and on the finished page. */
export function themeCSS(theme: Theme, fonts: Font[], scope = '.sats-text'): string {
  const text = findFont(fonts, theme.text.font)
  const heading = findFont(fonts, theme.heading.font)
  const size = (step: number) => `font-size: ${round(theme.heading.scale ** step)}em;`
  return [
    rule(scope, [
      `font-family: ${text.family};`,
      ...voice(text, theme.text.axes),
      `font-size: ${round(theme.text.size / 16)}rem;`,
      `line-height: ${theme.text.leading};`,
      `--measure: ${round((theme.text.size / 16) * theme.text.measure)}rem;`,
      'font-optical-sizing: auto;',
      ...(theme.oldstyle && text.oldstyle ? ['font-variant-numeric: oldstyle-nums;'] : []),
      ...(theme.hyphens ? ['hyphens: auto;', 'hyphenate-limit-chars: 8 4 4;'] : []),
      'hanging-punctuation: first last;',
      'text-wrap: pretty;',
      'overflow-wrap: break-word;',
    ]),
    // Each block is centred by itself, so a wide picture can go outside the text.
    rule(`${scope} > *`, ['max-width: var(--measure);', 'margin-inline: auto;']),
    rule(`:where(${scope}) :where(p, h1, h2, h3, ul, ol, blockquote, aside, pre, figure)`, ['margin-block: 0;']),
    rule(`${scope} > * + *`, ['margin-block-start: 0.8em;']),
    rule(`${scope} :is(h1, h2, h3)`, [
      `font-family: ${heading.family};`,
      ...voice(heading, theme.heading.axes),
      `line-height: ${theme.heading.leading};`,
      `letter-spacing: ${theme.heading.tracking}em;`,
      'hyphens: manual;',
      'text-wrap: balance;',
    ]),
    rule(`${scope} h1`, [size(3)]),
    rule(`${scope} h2`, [size(2)]),
    rule(`${scope} h3`, [size(1)]),
    rule(`${scope} > * + :is(h2, h3)`, ['margin-block-start: 1.4em;']),
    rule(`${scope} :is(strong, b)`, voice(text, theme.text.axes, 250).slice(0, 1)),
    rule(`${scope} blockquote`, ['box-sizing: border-box;', 'padding-inline-start: 1.1em;', 'border-inline-start: 3px solid currentColor;']),
    rule(`${scope} aside`, ['box-sizing: border-box;', 'padding: 1em 1.2em;', 'border-radius: 6px;', 'background: color-mix(in srgb, currentColor 7%, transparent);']),
    rule(`${scope} > :is(ul, ol)`, ['box-sizing: border-box;']),
    rule(`${scope} img`, ['display: block;', 'width: 100%;', 'height: auto;', 'border-radius: 6px;']),
    rule(`${scope} > figure`, ['margin-block: 1.4em;']),
    rule(`${scope} > figure[data-size="small"]`, ['max-width: calc(var(--measure) * 0.6);']),
    rule(`${scope} > figure[data-size="wide"]`, ['max-width: calc(var(--measure) * 1.4);']),
    rule(`${scope} figcaption`, ['max-width: var(--measure);', 'margin: 0.6em auto 0;', 'font-size: 0.82em;', 'line-height: 1.4;']),
    rule(`${scope} > .table-scroll`, ['overflow-x: auto;', 'margin-block: 1.4em;']),
    rule(`${scope} table`, ['border-collapse: collapse;', 'min-width: 100%;', 'font-size: 0.88em;', 'line-height: 1.4;', 'font-variant-numeric: tabular-nums lining-nums;']),
    rule(`${scope} :is(th, td)`, ['padding: 0.55em 1.1em 0.55em 0;', 'text-align: start;', 'vertical-align: top;', 'border-block-end: 1px solid color-mix(in srgb, currentColor 22%, transparent);', 'text-wrap: wrap;', 'overflow-wrap: normal;']),
    rule(`${scope} :is(th, td):last-child`, ['padding-inline-end: 0;']),
    rule(`${scope} th`, voice(text, theme.text.axes, 250).slice(0, 1)),
    rule(`${scope} tr:first-child > th`, ['vertical-align: bottom;', 'border-block-end: 2px solid currentColor;']),
    // Figures end at the same edge, with their digits under each other.
    rule(`${scope} [data-numeric]`, ['text-align: end;']),
    rule(`${scope} :is(aside, blockquote, li, td, th) > * + *`, ['margin-block-start: 0.5em;']),
  ].join('\n\n')
}
