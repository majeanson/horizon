// A path that can never be a client route, so the SPA fallback (200 + index.html) is wrong for it.
// Scanners ask for /config.env, /README.md, /.git/config, /undefined; none of these is a Horizon page
// (the routes in src/router.tsx are plain words: /profil, /resultats, /dev/kit, …). A file name has a dot
// in its last segment; a dot-led segment is a hidden file or folder; « undefined » and « null » are what
// a script prints when it built a link from a missing value.
export function neverAClientRoute(path: string): boolean {
  const segments = path.split('/').filter(Boolean)
  if (segments.length === 0) return false
  if (segments.length === 1 && (segments[0] === 'undefined' || segments[0] === 'null')) return true
  if (segments.some((s) => s.startsWith('.'))) return true
  return segments[segments.length - 1].includes('.')
}

// True when the assets layer answered with the SPA fallback (HTML) for such a path: that is a 404, not a page.
export function isHtmlFallbackForNonRoute(path: string, contentType: string | null): boolean {
  return (contentType ?? '').includes('text/html') && neverAClientRoute(path)
}
