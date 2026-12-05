import { describe, expect, it } from 'vitest'
import { isHtmlFallbackForNonRoute, neverAClientRoute } from './notAPage'

const HTML = 'text/html; charset=utf-8'

describe('worker/notAPage', () => {
  it.each([
    '/config.env',
    '/sample.env',
    '/dev.env',
    '/README.md',
    '/CLAUDE.md',
    '/AGENTS.md',
    '/undefined',
    '/null',
    '/.git/config',
    '/.env',
    '/a/b/wp-login.php',
    '/x/.hidden/y',
  ])('%s is a 404 when the assets layer answered with the shell', (p) => expect(isHtmlFallbackForNonRoute(p, HTML)).toBe(true))
  it.each(['/', '/resultats', '/profil', '/hypotheses', '/decider', '/fiche', '/glossaire', '/donnees', '/dev/kit', '/partage', '/og/scenario', '/resultats/'])(
    '%s stays a page',
    (p) => expect(isHtmlFallbackForNonRoute(p, HTML)).toBe(false),
  )
  it('leaves a real file alone: its response is not HTML', () => {
    expect(isHtmlFallbackForNonRoute('/manifest.webmanifest', 'application/manifest+json')).toBe(false)
    expect(isHtmlFallbackForNonRoute('/og/generic.png', 'image/png')).toBe(false)
    expect(isHtmlFallbackForNonRoute('/robots.txt', 'text/plain')).toBe(false)
    expect(isHtmlFallbackForNonRoute('/version.json', null)).toBe(false)
  })
  it('matches only the exact words undefined/null', () => {
    expect(neverAClientRoute('/undefinedx')).toBe(false)
    expect(neverAClientRoute('/dev/undefined')).toBe(false)
  })
})
