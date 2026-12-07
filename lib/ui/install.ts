// "Add to Home Screen": which phone this is, whether the app is already
// installed, and Android's one-tap install prompt (iPhone has none — clients
// follow the Share → Add to Home Screen steps on the guide page).

export type Platform = 'ios' | 'android' | 'other'

export function platform(): Platform {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent
  // iPadOS reports itself as a Mac; touch points give it away
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  return 'other'
}

export function isInstalled(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

// The phone could install it but hasn't yet
export function shouldSuggestInstall(): boolean {
  return platform() !== 'other' && !isInstalled()
}

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallPrompt | null = null
const listeners = new Set<() => void>()

// Chrome fires this once, early in the page's life — so start listening at app start.
export function initInstallCapture() {
  if (typeof window === 'undefined') return () => {}
  const onPrompt = (e: Event) => {
    e.preventDefault()
    deferred = e as InstallPrompt
    listeners.forEach((l) => l())
  }
  const onInstalled = () => {
    deferred = null
    listeners.forEach((l) => l())
  }
  window.addEventListener('beforeinstallprompt', onPrompt)
  window.addEventListener('appinstalled', onInstalled)
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt)
    window.removeEventListener('appinstalled', onInstalled)
  }
}

export function canPromptInstall() {
  return deferred !== null
}

export function onInstallChange(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

// Shows Android's install sheet. True when the client accepted.
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  const p = deferred
  deferred = null
  await p.prompt()
  const { outcome } = await p.userChoice
  listeners.forEach((l) => l())
  return outcome === 'accepted'
}
