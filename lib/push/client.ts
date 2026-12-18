import { isInstalled, platform } from '@/lib/ui/install'

// Phone side of reminders: service worker + push subscription.

export type PushStatus = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ''

export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

// Called once at app start. Harmless if push is never turned on: the worker
// only shows notifications and never touches page loads.
export function registerServiceWorker() {
  if (!pushSupported()) return
  navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Service worker:', e))
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) || navigator.serviceWorker.register('/sw.js')
}

export async function pushStatus(): Promise<PushStatus> {
  // iPhone only allows reminders once the app is on the Home Screen
  if (platform() === 'ios' && !isInstalled()) return 'needs-install'
  if (!pushSupported() || !VAPID) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = reg ? await reg.pushManager.getSubscription() : null
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

function keyBytes(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

// Asks permission, subscribes this phone, and saves it on the server.
// `path` lets the coach save his own phone (/api/coach/push).
export async function enablePush(path = '/api/push/subscribe'): Promise<PushStatus> {
  if (!pushSupported() || !VAPID) return 'unsupported'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'
  const reg = await registration()
  await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }))
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not turn on reminders')
  return 'on'
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = reg ? await reg.pushManager.getSubscription() : null
  if (!sub) return
  await fetch('/api/push/subscribe', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  }).catch(() => {})
  await sub.unsubscribe()
}
