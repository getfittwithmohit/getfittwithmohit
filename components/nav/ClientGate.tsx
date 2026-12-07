'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase/client'
import { Icon, type IconName } from '@/components/ui/Icon'
import { T } from '@/components/ui/ios'
import { go } from '@/lib/ui/navigate'

// Paused or inactive clients see a locked screen instead of the app's
// features. Their own progress (My transformation, photos) stays open, so a
// returning client can see what they built. The coach is never locked.

type Status = 'active' | 'paused' | 'inactive'

// Pages a locked client can still open
const OPEN = [/^\/me\/transformation$/, /^\/me\/photos$/]
// Pages that are never gated (sign-in, coach, onboarding)
const NOT_CLIENT = [/^\/$/, /^\/login/, /^\/auth/, /^\/coach/, /^\/onboarding/]

const LOCKED: { icon: IconName; label: string }[] = [
  { icon: 'sunrise', label: 'Morning ritual & daily check-in' },
  { icon: 'dumbbell', label: 'Your workout plan' },
  { icon: 'plate', label: 'Your nutrition plan, recipes & PEAK Plate' },
  { icon: 'book', label: 'Courses, audios & PEAK Ideas' },
  { icon: 'trophy', label: 'XP & leaderboard' },
  { icon: 'calendar', label: 'Weekly check-in & review calls' },
]

const RECHECK_MS = 5 * 60 * 1000

export function ClientGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/'
  const [status, setStatus] = useState<Status | null>(null)
  const [name, setName] = useState('')
  const checkedAt = useRef(0)
  const userRef = useRef<string | null>(null)

  const load = async (userId: string | null) => {
    userRef.current = userId
    checkedAt.current = Date.now()
    if (!userId) { setStatus(null); return }
    const { data } = await supabase.from('clients').select('status, full_name').eq('auth_user_id', userId).maybeSingle()
    if (userRef.current !== userId) return
    setStatus((data?.status as Status) || null)
    setName((data?.full_name || '').split(' ')[0])
  }

  // Follow sign-in / sign-out
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session?.user.id ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      const id = session?.user.id ?? null
      if (id !== userRef.current) load(id)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  // Pick up a pause/renewal made by the coach while the app is open
  useEffect(() => {
    if (userRef.current && Date.now() - checkedAt.current > RECHECK_MS) load(userRef.current)
  }, [pathname])

  const locked =
    (status === 'paused' || status === 'inactive') &&
    !NOT_CLIENT.some((r) => r.test(pathname)) &&
    !OPEN.some((r) => r.test(pathname))

  if (!locked) return <>{children}</>

  const paused = status === 'paused'
  const signOut = async () => {
    await supabase.auth.signOut()
    go('/login', { replace: true })
  }

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto text-white" style={{ background: T.navy }}>
      <div className="max-w-md mx-auto px-6 pt-[max(env(safe-area-inset-top),40px)] pb-10 flex flex-col gap-5">
        <span className="w-16 h-16 rounded-2xl flex items-center justify-center" style={{ background: 'rgba(0,212,232,0.14)', color: T.cyan }}>
          <Icon name="lock" size={32} />
        </span>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-bold tracking-[0.14em] uppercase" style={{ color: T.cyan }}>GFM 1:1 Coaching</span>
          <h1 className="m-0 text-[30px] leading-tight font-extrabold tracking-tight">
            {paused ? 'Your coaching is paused' : 'Your coaching has ended'}
          </h1>
          <p className="m-0 text-[17px] leading-relaxed text-white/75">
            {paused
              ? `${name ? `${name}, everything` : 'Everything'} is saved: your plan, progress and history. When you’re ready to restart, message Coach Mohit in your WhatsApp group and he’ll unlock it.`
              : `${name ? `${name}, your` : 'Your'} progress is saved. Want to keep going? Message Coach Mohit in your WhatsApp group to renew and pick up right where you left off.`}
          </p>
        </div>

        <div className="rounded-3xl p-2" style={{ background: 'rgba(255,255,255,0.05)' }}>
          {LOCKED.map((f, i) => (
            <div key={f.label} className="flex items-center gap-3 px-3 min-h-[52px]" style={{ borderTop: i ? '1px solid rgba(255,255,255,0.07)' : 'none' }}>
              <span className="text-white/40"><Icon name={f.icon} size={20} /></span>
              <span className="flex-1 text-[15px] text-white/60">{f.label}</span>
              <span className="text-white/40"><Icon name="lock" size={16} /></span>
            </div>
          ))}
        </div>

        <button type="button" onClick={() => go('/me/transformation')} className="h-[54px] rounded-2xl text-[17px] font-bold" style={{ background: T.cyan, color: T.navy }}>
          See my transformation
        </button>
        <button type="button" onClick={signOut} className="h-[50px] rounded-2xl text-base font-semibold text-white/80" style={{ background: 'rgba(255,255,255,0.08)' }}>
          Sign out
        </button>
      </div>
    </div>
  )
}
