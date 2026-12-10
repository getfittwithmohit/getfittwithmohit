import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientBreak } from '@/lib/utils/programmeWeek'

// Breaks for many clients with any Supabase client (server routes use the
// service-role client). If supabase/client_breaks.sql hasn't been run yet
// this returns no breaks, so every week number stays as it was.
export async function fetchBreaks(db: SupabaseClient, clientIds?: string[]): Promise<Map<string, ClientBreak[]>> {
  let q = db.from('client_breaks').select('client_id, id, start_date, end_date, note').order('start_date')
  if (clientIds) {
    if (!clientIds.length) return new Map()
    q = q.in('client_id', clientIds)
  }
  const { data, error } = await q
  if (error) {
    if (/client_breaks|schema cache|does not exist/i.test(error.message)) return new Map()
    throw new Error(error.message)
  }
  const m = new Map<string, ClientBreak[]>()
  for (const r of (data || []) as ({ client_id: string } & ClientBreak)[]) m.set(r.client_id, [...(m.get(r.client_id) || []), r])
  return m
}
