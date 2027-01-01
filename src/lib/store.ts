import { useSyncExternalStore } from 'react'
import { readProfileJson } from './migrations.ts'
import { defaultProfile, validateProfile, type Profile } from './schema.ts'
import { isPreview } from './preview.ts'
import { localDay, today } from './today.ts'

// THE ONE PLACE A PROFILE LIVES. In memory it is a single immutable object that components read through
// `useProfile()`; on this device it is one localStorage entry, written a moment after the last edit and again
// the instant the page is hidden. Nothing here touches a network — a profile leaves the device only when its
// owner exports it (lib/noNetwork.test.ts holds that line).
//
// A profile that cannot be read is NEVER silently thrown away: the unreadable text is copied to a second key
// before a blank profile takes its place (the copy it displaces is kept one generation back), and the Données page
// hands both back as a download. And a profile is never WRITTEN unless it would read back: `save()` checks it against
// the schema first, because a stored profile the schema refuses is blanked at the next launch.

const KEY = 'horizon-profile'
const UNREADABLE_KEY = 'horizon-profile-unreadable'
const UNREADABLE_OLDER_KEY = 'horizon-profile-unreadable-older'
const SAVE_DELAY_MS = 250

/**
 * What the store has to tell the person, if anything:
 *   unavailable · this browser does not keep data (private browsing, a full disk)
 *   unreadable  · the stored profile could not be read; a blank one was loaded, a copy is kept
 *   newer       · the stored profile was written by a LATER version of the app; same, and the message says so
 *   unsaved     · the profile on screen would not read back (a figure outside its limits): it was NOT written
 *   conflict    · another tab saved while this one had an edit pending; the other tab's profile was taken
 *   planDropped · the profile loaded, but a named plan in it could not be read and was left out; the file as it was is kept
 */
export type StorageIssue = 'unavailable' | 'unreadable' | 'newer' | 'unsaved' | 'conflict' | 'planDropped' | null

let issue: StorageIssue = null
let current: Profile = load()
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function load(fromOtherTab = false): Profile {
  // The portfolio preview never reads the visitor's own profile: it shows an invented one (components/PreviewGate.tsx), from a blank start.
  if (isPreview()) return defaultProfile(today())
  let text: string | null
  try {
    text = localStorage.getItem(KEY)
  } catch {
    issue = 'unavailable'
    return defaultProfile(today())
  }
  if (text === null) return defaultProfile(today())
  const result = readProfileJson(text)
  if (result.ok) {
    // A named plan that could not be read was left out (migrations.ts): the profile around it loads, but the file as it was is kept like an unreadable
    // one — the next save writes the profile WITHOUT that plan, and this copy (« Copie illisible », page Sauvegarde et réglages) is then the only place it survives.
    // …and the person is TOLD: a plan that vanishes without a word is a plan they will not think to rescue.
    if (result.droppedPlans > 0) {
      keepUnreadable(text)
      issue = 'planDropped'
    }
    return result.profile
  }
  // A file from a NEWER version stays where it is (save() never writes over it): copying it again each time that other version saves would push an older
  // rescued copy out of the two slots — and then the profile itself. Copied once, on this tab's own first read.
  if (!(fromOtherTab && result.reason === 'newer')) keepUnreadable(text)
  issue = result.reason === 'newer' ? 'newer' : 'unreadable'
  return defaultProfile(today())
}

/**
 * An IMPORTED file that left a named plan out (migrations.ts `droppedPlans`): kept like a stored one, and said by the same notice — the person must know
 * the plan is not in the profile now on screen.
 */
export function noteDroppedPlans(text: string): void {
  keepUnreadable(text)
  issue = 'planDropped'
  notify()
}

/** Copy a stored file that could not be read whole to the rescue key — never erasing an earlier copy that may not have been rescued yet. */
function keepUnreadable(text: string): void {
  try {
    // A second unreadable profile must not erase the first one's copy: that one may never have been rescued.
    const earlier = localStorage.getItem(UNREADABLE_KEY)
    if (earlier !== null && earlier !== text) localStorage.setItem(UNREADABLE_OLDER_KEY, earlier)
    localStorage.setItem(UNREADABLE_KEY, text)
  } catch {
    /* nothing more to do: what the page says about the profile is still honest */
  }
}

/** The unreadable profile(s) kept on this device, newest first — what « télécharger la copie illisible » hands back. */
export function unreadableCopies(): string[] {
  try {
    return [localStorage.getItem(UNREADABLE_KEY), localStorage.getItem(UNREADABLE_OLDER_KEY)].filter((t): t is string => t !== null)
  } catch {
    return []
  }
}

function notify(): void {
  for (const l of listeners) l()
}

function save(deliberate = false): void {
  timer = undefined
  // The preview's household lives in memory only: nothing it shows or that is changed in it is ever written to this device.
  if (isPreview()) return
  // NEVER WRITE WHAT WOULD NOT READ BACK. A profile with a figure outside the schema's limits saved fine and blanked the
  // whole plan at the next launch. The pages hold the same limits at the keyboard (numberFieldBounds.test.ts); this is
  // the net under them, so an edit that slips past them costs one unsaved figure, not the household's plan.
  // A stored profile written by a NEWER version of the app is one this build cannot read: an edit here must never write over it (it is the person's real
  // profile, still open in that other version). Only a deliberate replace — an import, the example, a reset — takes its place.
  if (issue === 'newer' && !deliberate) return
  const check = validateProfile(current)
  if (!check.ok) {
    console.error('[horizon] not saved — the profile would not read back:', check.problems.map((p) => `${p.path} (${p.problem})`).join(', '))
    if (issue !== 'unsaved') {
      issue = 'unsaved'
      notify()
    }
    return
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
    noteUnbackedEdit()
    if (issue === 'unavailable' || issue === 'unsaved' || issue === 'conflict' || issue === 'newer') {
      issue = null
      notify()
    }
  } catch {
    if (issue !== 'unavailable') {
      issue = 'unavailable'
      notify()
    }
  }
}

// THE BACKUP NUDGE. The device's copy is the only copy: « clear site data », a private window or a browser's idle-site
// eviction takes it with no warning. Two small stamps (their own keys — the schema is untouched) say when the OLDEST
// edit not yet exported was made; past BACKUP_AFTER_MS the shell asks for an export. The first successful save also asks
// the browser to treat the storage as durable, which spares it the idle-site eviction.
const UNBACKED_KEY = 'horizon-unbacked-since'
// « Plus tard » on the notice: it comes back after a week, not at the next reload — a nudge a person cannot put off is a nag.
const SNOOZED_KEY = 'horizon-backup-snoozed-until'
const BACKUP_AFTER_MS = 3600 * 1000 // an hour of typing is the first thing worth keeping
const LAST_EXPORT_KEY = 'horizon-last-export'
const SNOOZE_MS = 7 * 24 * 3600 * 1000
let persistAsked = false

function noteUnbackedEdit(): void {
  try {
    if (localStorage.getItem(UNBACKED_KEY) === null) localStorage.setItem(UNBACKED_KEY, String(Date.now()))
    if (!persistAsked) {
      persistAsked = true
      void navigator.storage?.persist?.().catch(() => undefined)
    }
  } catch {
    /* a browser that keeps nothing cannot be nudged either; the 'unavailable' notice already says so */
  }
}

/** Called when a profile file has just been handed to its owner. */
export function markExported(): void {
  try {
    localStorage.removeItem(UNBACKED_KEY)
    localStorage.setItem(LAST_EXPORT_KEY, String(Date.now()))
  } catch {
    /* see noteUnbackedEdit */
  }
  notify()
}

/**
 * Called once a profile restored from a file has been saved: the person holds that very file, so nothing is due until the next edit. Not
 * `markExported()`: no copy was made today, and « Dernière copie de sauvegarde » must not say so.
 */
export function noteRestoredFromFile(): void {
  // The preview saved nothing: the stamp on this device is about the visitor's own profile.
  if (isPreview()) return
  try {
    localStorage.removeItem(UNBACKED_KEY)
  } catch {
    /* see noteUnbackedEdit */
  }
  notify()
}

/** The moment a copy last left this device, or null when none ever did. */
export function lastExported(): number | null {
  try {
    const n = Number(localStorage.getItem(LAST_EXPORT_KEY))
    return n > 0 ? n : null
  } catch {
    return null
  }
}
export const useLastExport = (): number | null => useSyncExternalStore(subscribe, lastExported, lastExported)

/** « Plus tard » on the backup notice: silence it for a week. */
export function snoozeBackup(): void {
  try {
    localStorage.setItem(SNOOZED_KEY, String(Date.now() + SNOOZE_MS))
  } catch {
    /* see noteUnbackedEdit */
  }
  notify()
}

export function backupDue(): boolean {
  try {
    const since = Number(localStorage.getItem(UNBACKED_KEY))
    const snoozedUntil = Number(localStorage.getItem(SNOOZED_KEY))
    return since > 0 && Date.now() - since > BACKUP_AFTER_MS && !(snoozedUntil > Date.now())
  } catch {
    return false
  }
}

/** Write now, if a write is pending. Called when the page is hidden and by tests. */
export function flushProfile(): void {
  if (timer !== undefined) {
    clearTimeout(timer)
    save()
  }
}

export const getProfile = (): Profile => current
export const getStorageIssue = (): StorageIssue => issue

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const useProfile = (): Profile => useSyncExternalStore(subscribe, getProfile, getProfile)
export const useBackupDue = (): boolean => useSyncExternalStore(subscribe, backupDue, backupDue)
export const useStorageIssue = (): StorageIssue => useSyncExternalStore(subscribe, getStorageIssue, getStorageIssue)

/** Replace the profile (an import, the example, a reset). Saved immediately: these are deliberate acts. */
export function replaceProfile(next: Profile): void {
  current = next
  if (timer !== undefined) clearTimeout(timer)
  save(true)
  notify()
}

/** Change the profile. `change` gets the current one and returns the next — never mutate in place. */
export function updateProfile(change: (p: Profile) => Profile): void {
  const next = change(current)
  if (next === current) return
  current = next
  if (timer !== undefined) clearTimeout(timer)
  timer = setTimeout(save, SAVE_DELAY_MS)
  notify()
}

/**
 * Forget the plan on this device: the profile, the unreadable copies, and what the backup nudge remembers of them (a blank plan has nothing to keep, and
 * an old « Plus tard » must not silence the next one). The day of the last copy stays: that copy did leave the device, and the erase can be undone.
 */
export function clearProfile(): void {
  try {
    localStorage.removeItem(KEY)
    localStorage.removeItem(UNREADABLE_KEY)
    localStorage.removeItem(UNREADABLE_OLDER_KEY)
    localStorage.removeItem(UNBACKED_KEY)
    localStorage.removeItem(SNOOZED_KEY)
  } catch {
    /* storage unavailable: there is nothing stored to clear */
  }
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  issue = null
  current = defaultProfile(today())
  notify()
}

/** Re-read storage (another tab saved, or a test seeded it). */
export function reloadProfile(fromOtherTab = false): void {
  issue = null
  current = load(fromOtherTab)
  notify()
}

export const exportProfileJson = (p: Profile): string => JSON.stringify(p, null, 2) + '\n'
export const exportFileName = (): string => `horizon-${localDay(new Date())}.json`

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushProfile)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushProfile()
  })
  // Another tab saved: take its profile rather than overwrite it with a stale one on the next edit. If THIS tab had an
  // edit waiting to be written (the 250 ms window), that edit is the one that loses — say so, instead of dropping it.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    const hadPendingEdit = timer !== undefined
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    reloadProfile(true)
    if (hadPendingEdit) {
      issue = 'conflict'
      notify()
    }
  })
}
