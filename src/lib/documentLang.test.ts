import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DOCUMENT_META, applyDocumentLang } from './documentLang.ts'

// A static index.html and a static manifest cannot follow the reader, so the page says BOTH languages for the readers
// that never run a script, and the app narrows it to one at run time. This pins all four pieces: the static page, the
// two manifests, the service worker's list of files, and the run-time switch.

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel: string) => readFileSync(join(rootDir, rel), 'utf8')
const html = read('index.html')
const manifest = (name: string) => JSON.parse(read(`public/${name}`)) as Record<string, unknown>

/** A document with index.html's <head>, as the app finds it before it runs. */
function pageFromIndexHtml(): Document {
  const doc = document.implementation.createHTMLDocument('Horizon')
  doc.documentElement.lang = 'fr'
  doc.head.innerHTML = html.slice(html.indexOf('<head>') + 6, html.indexOf('</head>')).replace(/<script[\s\S]*?<\/script>/g, '')
  return doc
}

const meta = (doc: Document, selector: string) => doc.head.querySelector<HTMLMetaElement>(selector)?.content
const href = (doc: Document) => doc.head.querySelector('link[rel="manifest"]')?.getAttribute('href')

describe('index.html says both languages to a reader that runs no script', () => {
  it('carries a French and an English sentence in the description and the link preview', () => {
    const doc = pageFromIndexHtml()
    for (const selector of ['meta[name="description"]', 'meta[property="og:description"]']) {
      const text = meta(doc, selector)!
      expect(text, selector).toMatch(/retraite/)
      expect(text, selector).toMatch(/retire/)
    }
    expect(meta(doc, 'meta[property="og:locale"]')).toBe('fr_CA')
    expect(meta(doc, 'meta[property="og:locale:alternate"]')).toBe('en_CA')
  })

  it('points at the French manifest by default', () => {
    expect(href(pageFromIndexHtml())).toBe(DOCUMENT_META.fr.manifest)
  })

  /** index.html's <body> as a parsed document, scripts dropped. */
  function bodyFromIndexHtml(): Document {
    const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
    const doc = document.implementation.createHTMLDocument('Horizon')
    doc.body.innerHTML = body
    return doc
  }
  /** The one French element, then the one English element, under `scope`. */
  function bothLanguagesIn(scope: ParentNode): [Element, Element] {
    const fr = scope.querySelectorAll('[lang^="fr"]')
    const en = scope.querySelectorAll('[lang^="en"]')
    expect(fr.length, 'one French element').toBe(1)
    expect(en.length, 'one English element').toBe(1)
    expect(fr[0].compareDocumentPosition(en[0]) & Node.DOCUMENT_POSITION_FOLLOWING, 'French first').toBeTruthy()
    return [fr[0], en[0]]
  }
  const sentence = /\p{Lu}[^.!?]{10,}[.!?]/u

  it('says what Horizon is, VISIBLY, in #root above the skeleton, French then English, never as a heading', () => {
    // A <noscript> shows nothing while a slow phone waits for the script, and many fetchers drop it: the pitch sits in the shell itself.
    const main = bodyFromIndexHtml().querySelector('#root main.shell__main')!
    expect(main, '#root main.shell__main').not.toBeNull()
    const [fr, en] = bothLanguagesIn(main)
    for (const el of [fr, en]) {
      expect(el.tagName, 'a paragraph: PageHead owns the one <h1>').toBe('P')
      expect(el.closest('[aria-hidden="true"]'), 'readable by a screen reader').toBeNull()
      expect(el.textContent ?? '').toMatch(sentence)
      expect(el.compareDocumentPosition(main.querySelector('.skeleton')!) & Node.DOCUMENT_POSITION_FOLLOWING, 'above the skeleton').toBeTruthy()
    }
    expect(fr.textContent).toMatch(/retraite/)
    expect(en.textContent).toMatch(/retire/)
    expect(fr.textContent, 'French punctuation takes a nonbreaking space').not.toMatch(/ [:?!;»]|« /)
    expect(main.querySelector('h1, h2, h3'), 'no heading before React mounts').toBeNull()
  })

  it('tells a reader with no script, in a <noscript> outside #root, only what the pitch does not: the calculator needs JavaScript', () => {
    const doc = bodyFromIndexHtml()
    const noscript = doc.body.querySelector('noscript')
    expect(noscript, '<noscript> in <body>').not.toBeNull()
    expect(doc.getElementById('root')?.querySelector('noscript') ?? null, 'a <noscript> inside #root').toBeNull()
    // Read the contents as markup whatever the parser made of them (a scripting parser keeps <noscript> as raw text).
    const inner = document.createElement('div')
    inner.innerHTML = noscript!.innerHTML.includes('&lt;') ? noscript!.textContent ?? '' : noscript!.innerHTML
    const [fr, en] = bothLanguagesIn(inner)
    for (const el of [fr, en]) {
      expect(el.textContent ?? '').toMatch(sentence)
      expect(el.textContent).toMatch(/JavaScript/)
    }
    // The pitch is already on screen for this reader: saying it twice is noise.
    expect(fr.textContent, 'the pitch, a second time').not.toMatch(/retraite/)
    expect(en.textContent, 'the pitch, a second time').not.toMatch(/retire/)
  })
})

describe('applyDocumentLang narrows the page to the reader’s language', () => {
  it('English: <html lang>, the description, the link preview, the locale and the manifest all follow', () => {
    const doc = pageFromIndexHtml()
    applyDocumentLang('en', doc)
    expect(doc.documentElement.lang).toBe('en')
    expect(meta(doc, 'meta[name="description"]')).toBe(DOCUMENT_META.en.description)
    expect(meta(doc, 'meta[property="og:description"]')).toBe(DOCUMENT_META.en.ogDescription)
    expect(meta(doc, 'meta[property="og:locale"]')).toBe('en_CA')
    expect(href(doc)).toBe('/manifest.en.webmanifest')
    expect(meta(doc, 'meta[name="description"]')).not.toMatch(/retraite/)
  })

  it('French again after English (a reader switching back), and idempotent', () => {
    const doc = pageFromIndexHtml()
    applyDocumentLang('en', doc)
    applyDocumentLang('fr', doc)
    applyDocumentLang('fr', doc)
    expect(doc.documentElement.lang).toBe('fr')
    expect(meta(doc, 'meta[name="description"]')).toBe(DOCUMENT_META.fr.description)
    expect(meta(doc, 'meta[property="og:locale"]')).toBe('fr_CA')
    expect(href(doc)).toBe('/manifest.webmanifest')
  })

  it('does nothing — and does not throw — for a tag the page does not have', () => {
    const doc = document.implementation.createHTMLDocument('x')
    expect(() => applyDocumentLang('en', doc)).not.toThrow()
    expect(doc.documentElement.lang).toBe('en')
    expect(doc.head.children.length).toBe(0)
  })

  it('writes each language in its own language', () => {
    expect(DOCUMENT_META.fr.description).not.toBe(DOCUMENT_META.en.description)
    expect(DOCUMENT_META.fr.ogDescription).not.toBe(DOCUMENT_META.en.ogDescription)
    expect(DOCUMENT_META.fr.description).toMatch(/retraite/)
    expect(DOCUMENT_META.en.description).toMatch(/retire/)
  })
})

describe('the two install manifests', () => {
  const fr = manifest('manifest.webmanifest')
  const en = manifest('manifest.en.webmanifest')

  it('are each a real file, one per language the app speaks', () => {
    for (const m of Object.values(DOCUMENT_META)) expect(existsSync(join(rootDir, 'public', m.manifest.slice(1))), m.manifest).toBe(true)
    expect(fr.lang).toBe('fr')
    expect(en.lang).toBe('en')
  })

  it('name and describe the app in their own language', () => {
    expect(en.name).not.toBe(fr.name)
    expect(en.description).not.toBe(fr.description)
    expect(String(fr.description)).toMatch(/retraite/)
    expect(String(en.description)).toMatch(/retire/)
    expect(en.short_name).toBe(fr.short_name)
  })

  it('are ONE app: same identity, scope, start page, icons and colours — only the words differ', () => {
    // The home-screen shortcuts carry words (their names) AND addresses: the words differ, the addresses must not (src/lib/pwa.test.ts holds them).
    const words = new Set(['name', 'description', 'lang', 'shortcuts'])
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort())
    for (const key of Object.keys(fr)) if (!words.has(key)) expect(en[key], key).toEqual(fr[key])
    const urls = (m: Record<string, unknown>) => (m.shortcuts as { url: string }[]).map((s) => s.url)
    expect(urls(en)).toEqual(urls(fr))
    expect(fr.id).toBe('/')
  })
})

describe('the service worker keeps both manifests for an offline start', () => {
  it('lists every language’s manifest among the files it precaches', () => {
    const vite = read('vite.config.ts')
    const shell = vite.slice(vite.indexOf('const PUBLIC_SHELL'), vite.indexOf(']', vite.indexOf('const PUBLIC_SHELL')))
    for (const m of Object.values(DOCUMENT_META)) expect(shell, m.manifest).toContain(`'${m.manifest}'`)
  })
})

describe('canary: the two-language check can fail', () => {
  const bothLanguages = (text: string) => /retraite/.test(text) && /retire/.test(text)
  it('a description in one language only is caught, and the two languages carry different manifests', () => {
    expect(bothLanguages('Quand pouvez-vous prendre votre retraite ?')).toBe(false)
    expect(bothLanguages('When can you retire?')).toBe(false)
    expect(bothLanguages('Quand prendre sa retraite ? When can you retire?')).toBe(true)
    expect(DOCUMENT_META.fr.manifest).not.toBe(DOCUMENT_META.en.manifest)
  })
})
