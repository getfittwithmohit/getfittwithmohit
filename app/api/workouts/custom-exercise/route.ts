import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { AuthError, requireOwnClientOrCoach, authErrorResponse } from '@/lib/supabase/serverAuth'
import { MUSCLE_GROUPS } from '@/lib/types/workouts'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

const schema = z.object({
  clientId: z.string().uuid(),
  name: z.string().trim().min(2, 'Give the exercise a name').max(60, 'Keep the name under 60 characters'),
  muscle_group: z.enum(MUSCLE_GROUPS).catch('Full body'),
  log_type: z.enum(['weight_reps', 'reps', 'time', 'time_distance']),
})

// A client types in an exercise that isn't in the coach's library, for their
// own workout. Exercise names are unique, so a name that already exists
// (library or another client's) is reused rather than duplicated.
export async function POST(req: NextRequest) {
  try {
    const parsed = schema.safeParse(await req.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Check the exercise details' }, { status: 400 })
    }
    const { clientId, muscle_group, log_type } = parsed.data
    const name = parsed.data.name.replace(/\s+/g, ' ')
    const { isCoach } = await requireOwnClientOrCoach(clientId)
    if (isCoach) return NextResponse.json({ error: 'Add library exercises from the coach library' }, { status: 403 })

    // Same name already there (any capitalisation)? Use it.
    const escaped = name.replace(/[\\%_]/g, (c) => `\\${c}`)
    const { data: existing, error: findError } = await supabaseAdmin
      .from('exercises')
      .select('*')
      .ilike('name', escaped)
      .limit(1)
      .maybeSingle()
    if (findError) throw findError
    if (existing) {
      if (!existing.is_active && !existing.is_custom) {
        return NextResponse.json({ error: `"${existing.name}" isn't available right now — pick another exercise.` }, { status: 409 })
      }
      return NextResponse.json({ exercise: existing })
    }

    const { data, error } = await supabaseAdmin
      .from('exercises')
      .insert({
        name,
        muscle_group,
        equipment: 'Other',
        locations: ['gym', 'home', 'hotel'],
        log_type,
        cues: [],
        is_custom: true,
        created_by_client: clientId,
      })
      .select()
      .single()
    if (error) {
      if (error.code === 'PGRST204' || error.code === '42703') {
        return NextResponse.json(
          { error: 'Typing your own exercises isn’t switched on yet — pick one from the list for now.' },
          { status: 503 }
        )
      }
      throw error
    }
    return NextResponse.json({ exercise: data })
  } catch (error: unknown) {
    if (error instanceof AuthError) return authErrorResponse(error)
    console.error('Custom exercise error:', error)
    return NextResponse.json({ error: 'Could not add that exercise' }, { status: 500 })
  }
}
