import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { AuthError, authErrorResponse } from '@/lib/supabase/serverAuth'
import { PlateUserError, askClaudeAboutMeal, getTargets, getTodayTotals, obj, requirePlateUser } from '@/lib/plate/server'
import { plateMenuPrompt } from '@/lib/ai/plateMenuPrompt'

export const maxDuration = 60

// PEAK Plate eating-out mode: menu photo in, the two best orders out.
// Like meal scans, the photo only passes through memory to the AI and is
// never stored.

const NUM = { type: 'number' }
const STR = { type: 'string' }
const MENU_SCHEMA = obj({
  is_menu: { type: 'boolean' },
  place: STR,
  picks: {
    type: 'array',
    items: obj({
      order: STR,
      why: STR,
      ask_for: STR,
      calories: NUM,
      protein_g: NUM,
      carbs_g: NUM,
      fat_g: NUM,
    }),
  },
  avoid: { type: 'array', items: obj({ dish: STR, why: STR }) },
  tip: STR,
})

const requestSchema = z.object({
  image: z.string().startsWith('data:image/').max(4_000_000, 'That photo is too large — try again'),
  note: z.string().trim().max(300).optional().nullable(),
  mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).default('lunch'),
})

const resultSchema = z.object({
  is_menu: z.boolean(),
  place: z.string(),
  picks: z.array(z.object({
    order: z.string(),
    why: z.string(),
    ask_for: z.string(),
    calories: z.number(),
    protein_g: z.number(),
    carbs_g: z.number(),
    fat_g: z.number(),
  })),
  avoid: z.array(z.object({ dish: z.string(), why: z.string() })),
  tip: z.string(),
})

export async function POST(req: NextRequest) {
  try {
    const user = await requirePlateUser()
    const parsed = requestSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid request' }, { status: 400 })
    const body = parsed.data

    const [{ targets }, eatenToday] = await Promise.all([getTargets(user), getTodayTotals(user.userId)])
    const raw = await askClaudeAboutMeal(
      plateMenuPrompt({ targets, eatenToday, note: body.note || null, mealType: body.mealType }),
      body.image,
      MENU_SCHEMA
    )
    const result = resultSchema.safeParse(raw)
    if (!result.success) {
      console.error('PEAK Plate menu: invalid AI output', result.error.issues)
      throw new PlateUserError("We couldn't read that menu properly. Try a closer, well-lit photo of one page.")
    }
    if (!result.data.is_menu || !result.data.picks.length) {
      throw new PlateUserError("That doesn't look like a menu. Take a photo of the menu page with the dishes on it.")
    }
    const r = result.data
    return NextResponse.json({
      place: r.place,
      picks: r.picks.slice(0, 2).map((p) => ({ ...p, calories: Math.round(p.calories), protein_g: Math.round(p.protein_g), carbs_g: Math.round(p.carbs_g), fat_g: Math.round(p.fat_g) })),
      avoid: r.avoid.slice(0, 2),
      tip: r.tip,
      targets,
      eatenToday,
    })
  } catch (err) {
    if (err instanceof AuthError) return authErrorResponse(err)
    if (err instanceof PlateUserError) return NextResponse.json({ error: err.message }, { status: 422 })
    console.error('PEAK Plate menu error:', err)
    return NextResponse.json({ error: (err as Error).message || 'Something went wrong' }, { status: 500 })
  }
}
