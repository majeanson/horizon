// A path that can never be a client route, so the SPA fallback (200 + index.html) is wrong for it.
// The routes in src/router.tsx are plain lowercase words (/profil, /resultats, /dev/kit, …);
// notAPage.test.ts reads them out of that file and fails if this rule would swallow one. Each shape
// below is here because a scanner asked for it and got the shell (Cloudflare's log of real traffic):
//   · a dot in ANY segment: a file name (/config.env, /README.md) or a script under a folder
//     (/webroot/index.php/_environment — the dot sits in a middle segment, not the last);
//     That also covers a segment that starts with a dot: a hidden file or folder (/.git/config, /.env);
//   · a segment that starts with « _ »: framework internals (/_environment, /_ignition/execute-solution);
//   · a quote, a colon or an angle bracket, raw or %-encoded (/%22/:id): a route template or a
//     fragment of HTML a crawler pasted into a link, never a character a Horizon route uses;
//   · exactly /undefined or /null: what a script prints when it built a link from a missing value.
// Only the pathname reaches this: a query string never counts.
const NEVER_IN_A_ROUTE = /[:"<>]|%22|%3c|%3e/i

function decoded(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    // a malformed escape (/%E0%A4%A) is no route either; test it raw
    return path
  }
}

function shapeNeverARoute(path: string): boolean {
  if (NEVER_IN_A_ROUTE.test(path)) return true
  const segments = path.split('/').filter(Boolean)
  if (segments.length === 0) return false
  if (segments.length === 1 && (segments[0] === 'undefined' || segments[0] === 'null')) return true
  if (segments.some((s) => s.startsWith('_'))) return true
  return segments.some((s) => s.includes('.'))
}

export function neverAClientRoute(path: string): boolean {
  return shapeNeverARoute(path) || shapeNeverARoute(decoded(path))
}

// True when the assets layer answered with the SPA fallback (HTML) for such a path: that is a 404, not a page.
export function isHtmlFallbackForNonRoute(path: string, contentType: string | null): boolean {
  return (contentType ?? '').includes('text/html') && neverAClientRoute(path)
}

// The first segment of every address the app answers: the routes in src/router.tsx ('' is the index; /dev/kit is under 'dev'), the Worker's two
// share routes (worker/shareRoutes.ts: /partage, /og/scenario) and the hashed build output (/assets). notAPage.test.ts fails when router.tsx
// gains a top-level path missing here. Anything else is a guess: Cloudflare's log showed probes with no dot getting the shell with a 200
// (/node_modules/, /vendor/, /health, /wp-admin/), and a person's mistyped /a-propos did the same.
export const KNOWN_FIRST_SEGMENTS: ReadonlySet<string> = new Set([
  '',
  'profil',
  'hypotheses',
  'resultats',
  'decider',
  'documents',
  'saisie',
  'fiche',
  'partage',
  'glossaire',
  'donnees',
  'dev',
  'og',
  'assets',
])

// React Router matches without regard to letter case (no route sets caseSensitive) and ignores a trailing slash, and it reads the DECODED path:
// /Profil, /profil/ and /pr%6Ffil all open Profil, so all three are known here.
export function unknownFirstSegment(path: string): boolean {
  const first = decoded(path).split('/').filter(Boolean)[0] ?? ''
  return !KNOWN_FIRST_SEGMENTS.has(first.toLowerCase())
}

// True when the assets layer answered with the shell for an address the app has no page for, and the plain-text 404 above did not already
// claim it. index.ts then sends the SAME shell with a 404: a person who mistyped still gets the app, whose `path="*"` takes them to `/`, and a
// scanner reads a 404. (A browser's navigation never reaches the Worker for these — the assets layer answers it before — so this is mostly
// what a script sees; the service worker caches a navigation only when it is ok, so a 404 shell never replaces the offline copy.)
export function isShellForUnknownPath(path: string, contentType: string | null): boolean {
  return (contentType ?? '').includes('text/html') && !neverAClientRoute(path) && unknownFirstSegment(path)
}
