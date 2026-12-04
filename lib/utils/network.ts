// Phones drop connections all the time (lift, basement gym, app sent to the
// background mid-request). When that happens fetch() throws a bare TypeError —
// Safari's message is just "Load failed", Chrome's "Failed to fetch" — and
// that was being shown to clients as-is. These helpers retry once and turn
// it into a message a client can act on.

export const OFFLINE_MESSAGE =
  'Could not reach the app — check your internet and tap again. Nothing you entered is lost.'

export function isNetworkError(err: unknown): boolean {
  if (!(err instanceof TypeError)) return false
  return /load failed|failed to fetch|networkerror|network connection was lost|internet connection appears to be offline/i.test(
    err.message
  )
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * fetch() with one automatic retry when the request never reached the server
 * (or the reply never came back). Only use for requests that are safe to send
 * twice. Network failures are rethrown as an Error with OFFLINE_MESSAGE.
 * Returns the Response plus whether a retry happened, so callers can treat
 * "already saved" replies on the retry as success.
 */
export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<{ res: Response; retried: boolean }> {
  try {
    return { res: await fetch(input, init), retried: false }
  } catch (err) {
    if (!isNetworkError(err)) throw err
  }
  await wait(1200)
  try {
    return { res: await fetch(input, init), retried: true }
  } catch (err) {
    if (isNetworkError(err)) throw new Error(OFFLINE_MESSAGE)
    throw err
  }
}

/** Use in catch blocks that show err.message to a client. */
export function friendlyError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (isNetworkError(err)) return OFFLINE_MESSAGE
  if (err instanceof Error && err.message) {
    // Supabase wraps the same browser error, e.g. "Could not load XP: TypeError: Load failed"
    if (/load failed|failed to fetch/i.test(err.message)) return OFFLINE_MESSAGE
    return err.message
  }
  return fallback
}
