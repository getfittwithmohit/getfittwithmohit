import { supabase } from '@/lib/supabase/client'
import type { ClientBreak } from '@/lib/utils/programmeWeek'
import { fetchBreaks } from '@/lib/breaks/fetch'

// Breaks (Pause / Resume). Table and rules: supabase/client_breaks.sql.
// Missing table (SQL not run yet) reads as "no breaks", so nothing breaks.

const missingTable = (msg?: string) => /client_breaks|schema cache|does not exist/i.test(msg || '')

export async function getClientBreaks(clientId: string): Promise<ClientBreak[]> {
  const { data, error } = await supabase
    .from('client_breaks')
    .select('id, start_date, end_date, note')
    .eq('client_id', clientId)
    .order('start_date', { ascending: true })
  if (error) {
    if (missingTable(error.message)) return []
    throw new Error(error.message)
  }
  return (data || []) as ClientBreak[]
}

// Every client's breaks, keyed by client id (coach screens).
export function getAllBreaks(): Promise<Map<string, ClientBreak[]>> {
  return fetchBreaks(supabase)
}

export async function pauseClient(clientId: string, from: string): Promise<void> {
  const { error } = await supabase.rpc('gfm_pause_client', { p_client_id: clientId, p_from: from })
  if (error) throw new Error(friendly(error.message))
}

export async function resumeClient(args: {
  clientId: string
  on: string
  breakStart?: string | null
  endDate?: string | null
  weeks?: number | null
}): Promise<void> {
  const { error } = await supabase.rpc('gfm_resume_client', {
    p_client_id: args.clientId,
    p_on: args.on,
    p_break_start: args.breakStart || null,
    p_end_date: args.endDate || null,
    p_weeks: args.weeks ?? null,
  })
  if (error) throw new Error(friendly(error.message))
}

// A break in the past (they're already back), or a correction to one.
export async function saveBreak(clientId: string, b: { id?: string; start_date: string; end_date: string | null; note?: string | null }): Promise<void> {
  const row = { client_id: clientId, start_date: b.start_date, end_date: b.end_date, note: b.note ?? null }
  const { error } = b.id
    ? await supabase.from('client_breaks').update(row).eq('id', b.id)
    : await supabase.from('client_breaks').insert(row)
  if (error) throw new Error(friendly(error.message))
}

export async function deleteBreak(id: string): Promise<void> {
  const { error } = await supabase.from('client_breaks').delete().eq('id', id)
  if (error) throw new Error(friendly(error.message))
}

function friendly(msg: string): string {
  if (/gfm_pause_client|gfm_resume_client|client_breaks/i.test(msg) && /schema cache|does not exist|not find/i.test(msg)) {
    return 'Breaks aren’t set up yet — run supabase/client_breaks.sql in Supabase first.'
  }
  if (/client_breaks_dates_ok/.test(msg)) return 'The break has to end on or after the day it starts.'
  if (/client_breaks_one_open/.test(msg)) return 'This client already has a break that hasn’t ended.'
  return msg
}
