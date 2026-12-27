import { sv, type Locale } from 'tiptap-locale-typography'
import { languageOf } from '../labels/index.ts'
import { english } from './en.ts'

/** Rules for the language of the text. One we have no rules for is left alone: better none than Swedish ones. */
export function typographyFor(tag: string): Locale {
  const lang = languageOf(tag)
  return { sv, en: english }[lang] ?? { lang, rules: [] }
}

export { english }
