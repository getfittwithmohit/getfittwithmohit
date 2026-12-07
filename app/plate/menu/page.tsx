'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { Icon } from '@/components/ui/Icon'
import { Card, LargeTitle, Screen, SectionTitle, T, ScreenSkeleton } from '@/components/ui/ios'
import { compressImage } from '@/lib/utils/compressImage'
import { mealTypeForNow } from '@/lib/utils/plate'
import { MEAL_TYPES, type MealType } from '@/lib/validation/plate'
import { friendlyError } from '@/lib/utils/network'

// PEAK Plate → Eating out: snap the menu, get the two best orders for the
// rest of your day, one thing to ask the waiter, and what to skip.

type Pick = { order: string; why: string; ask_for: string; calories: number; protein_g: number; carbs_g: number; fat_g: number }
type Result = { place: string; picks: Pick[]; avoid: { dish: string; why: string }[]; tip: string; targets: { protein_g: number } | null }

const LABEL: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' }

export default function EatingOutPage() {
  const { checking } = useAuthGuard()
  const camRef = useRef<HTMLInputElement>(null)
  const [mealType, setMealType] = useState<MealType>(() => mealTypeForNow())
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  if (checking) return <ScreenSkeleton title="Eating out" blocks={[160, 220]} />

  const onPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setResult(null)
    setBusy(true)
    try {
      // Menus have small print: keep a bit more resolution than meal photos
      const image = await compressImage(file, 1600, 0.85)
      setPreview(image)
      const res = await fetch('/api/plate/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, note: note.trim() || null, mealType }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Could not read the menu. Please try again.')
      setResult(j as Result)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen>
      <Link href="/plate" className="self-start text-[17px] min-h-11 flex items-center gap-0.5 -ml-1" style={{ color: T.teal }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        PEAK Plate
      </Link>
      <LargeTitle eyebrow="PEAK Plate" title="Eating out" />

      <Card className="flex flex-col gap-3">
        <p className="m-0 text-[15px]" style={{ color: T.sec }}>
          Snap the menu. You’ll get the two best orders for the rest of your day, what to ask the waiter, and what to skip.
        </p>
        <div className="flex gap-1.5 flex-wrap" role="radiogroup" aria-label="Which meal">
          {MEAL_TYPES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mealType === m}
              onClick={() => setMealType(m)}
              className="min-h-10 px-3.5 rounded-full text-sm font-semibold"
              style={mealType === m ? { background: T.navy, color: T.cyan } : { background: '#F2F4F7', color: T.sec }}
            >
              {LABEL[m]}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={note}
          maxLength={300}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional: veg only, no prawns, craving something spicy…"
          className="w-full px-4 min-h-[50px] text-base rounded-xl focus:outline-none focus:ring-2"
          style={{ background: '#F2F4F7', color: T.ink, ['--tw-ring-color' as string]: T.cyan }}
        />
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
        <button
          type="button"
          disabled={busy}
          onClick={() => camRef.current?.click()}
          className="h-[54px] rounded-2xl flex items-center justify-center gap-2 text-[17px] font-bold disabled:opacity-60"
          style={{ background: T.cyan, color: '#0a0f1a' }}
        >
          <Icon name="camera" size={20} />{busy ? 'Reading the menu…' : result ? 'Snap another page' : 'Snap the menu'}
        </button>
        <p className="m-0 text-sm" style={{ color: T.ter }}>One page at a time, flat and well lit. The photo isn’t saved.</p>
      </Card>

      {error && <div className="rounded-2xl px-4 py-3 text-[15px]" style={{ background: '#FEF2F2', color: '#B91C1C' }}>{error}</div>}

      {busy && preview && (
        <Card className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="" className="w-14 h-14 rounded-xl object-cover" />
          <span className="text-[15px]" style={{ color: T.sec }}>Reading every dish for your best order…</span>
        </Card>
      )}

      {result && (
        <>
          <SectionTitle>Order this{result.place ? ` · ${result.place}` : ''}</SectionTitle>
          {result.picks.map((p, i) => (
            <div key={i} className="rounded-[22px] p-5 flex flex-col gap-3" style={i === 0 ? { background: T.navy, color: '#fff' } : { background: '#fff' }}>
              <span className="text-xs font-bold tracking-[0.12em] uppercase" style={{ color: i === 0 ? T.cyan : T.teal }}>{i === 0 ? 'Best pick' : 'Also great'}</span>
              <span className="text-[22px] leading-tight font-extrabold tracking-tight">{p.order}</span>
              <span className="flex gap-2 flex-wrap">
                <Chip dark={i === 0} strong>{p.protein_g} g protein</Chip>
                <Chip dark={i === 0}>~{p.calories} kcal</Chip>
                <Chip dark={i === 0}>C {p.carbs_g} g · F {p.fat_g} g</Chip>
              </span>
              <span className="text-[15px]" style={{ color: i === 0 ? '#CBD5E1' : T.sec }}>{p.why}</span>
              <span className="rounded-2xl px-3.5 py-3 text-[15px] flex gap-2.5 items-start" style={{ background: i === 0 ? 'rgba(0,212,232,0.12)' : '#E6F7F9' }}>
                <span style={{ color: i === 0 ? T.cyan : T.teal }}><Icon name="chat" size={18} /></span>
                <span><b>Ask for:</b> {p.ask_for}</span>
              </span>
            </div>
          ))}

          {result.avoid.length > 0 && (
            <>
              <SectionTitle>Skip today</SectionTitle>
              <Card className="flex flex-col">
                {result.avoid.map((a, i) => (
                  <div key={i} className="flex flex-col gap-0.5 py-2.5" style={{ borderTop: i ? `1px solid ${T.line}` : 'none' }}>
                    <span className="text-base font-semibold">{a.dish}</span>
                    <span className="text-sm" style={{ color: T.sec }}>{a.why}</span>
                  </div>
                ))}
              </Card>
            </>
          )}

          {result.tip && (
            <Card className="flex gap-3 items-start">
              <span style={{ color: '#B45309' }}><Icon name="bulb" size={22} /></span>
              <span className="text-[15px]">{result.tip}</span>
            </Card>
          )}

          <Link href="/plate" className="min-h-[50px] rounded-2xl flex items-center justify-center text-base font-semibold bg-white" style={{ color: T.teal }}>
            When it arrives, snap your plate to log it
          </Link>
          <p className="m-0 px-1 text-sm" style={{ color: T.ter }}>Numbers are estimates for one restaurant portion.</p>
        </>
      )}
    </Screen>
  )
}

function Chip({ children, dark, strong }: { children: React.ReactNode; dark?: boolean; strong?: boolean }) {
  return (
    <span
      className="px-3 py-1.5 rounded-full text-sm font-semibold"
      style={dark ? { background: strong ? T.cyan : 'rgba(255,255,255,0.1)', color: strong ? '#0a0f1a' : '#fff' } : { background: strong ? '#DCFCE7' : '#F2F4F7', color: strong ? '#15803D' : T.sec }}
    >
      {children}
    </span>
  )
}
