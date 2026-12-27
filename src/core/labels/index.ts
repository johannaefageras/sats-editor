import { en } from './en.ts'
import { sv } from './sv.ts'

/** Every word in the interface. Swedish came first, so it decides which there are. */
export type Labels = typeof sv

export const languages: Record<string, Labels> = { sv, en }

export const languageOf = (tag: string | null | undefined) => (tag ?? '').toLowerCase().split('-')[0]

/** The interface in the language asked for, in English if there is none, with the host's own words on top. */
export function labelsFor(tag: string | null | undefined, own: Partial<Labels> = {}): Labels {
  return { ...(languages[languageOf(tag)] ?? en), ...own }
}

export { en, sv }
