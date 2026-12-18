'use client'

import { useCallback, useState } from 'react'

// Who Mohit has messaged today from "Who needs you today". Saved in the
// database (coach_messaged) so phone and laptop agree; before that table
// exists it falls back to this device, as before.
export function useMessaged(today: string | null, server: { synced: boolean; messaged: string[] } | null) {
  const key = today ? `gfm-messaged:${today}` : null
  // Ticks added on this device since the last load (shown straight away)
  const [added, setAdded] = useState<{ key: string | null; ids: string[] }>({ key: null, ids: [] })
  const local = added.key === key ? added.ids : []

  const base = server?.synced ? server.messaged : readLocal(key)
  const messaged = [...new Set([...base, ...local])]

  const mark = useCallback(
    (id: string) => {
      setAdded((prev) => ({ key, ids: [...new Set([...(prev.key === key ? prev.ids : []), id])] }))
      if (server?.synced) {
        fetch('/api/coach/needs-you', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: id }) }).catch(() => {})
      } else if (key) {
        try { localStorage.setItem(key, JSON.stringify([...new Set([...readLocal(key), id])])) } catch {}
      }
    },
    [key, server?.synced]
  )

  return { messaged, mark }
}

function readLocal(key: string | null): string[] {
  if (!key || typeof window === 'undefined') return []
  try { return JSON.parse(localStorage.getItem(key) || '[]') } catch { return [] }
}
