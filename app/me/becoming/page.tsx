'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { useClient } from '@/hooks/useClient'
import { Card, Group, LargeTitle, Row, Screen, SectionTitle, T, ScreenSkeleton } from '@/components/ui/ios'
import { supabase } from '@/lib/supabase/client'
import { getClientXp } from '@/lib/supabase/queries/dailyCheckin'
import { levelFor } from '@/lib/constants/dailyCheckin'
import { DownloadPledgeButton } from '@/components/pledge/DownloadPledgeButton'
import { DEFAULT_IDENTITY } from '@/components/today/IdentityHeader'

// Me → Who I'm becoming: the identity card and the pledge on one screen.

type IdentityRow = {
  surface_goal: string | null
  deep_why: string | null
  life_vision: string | null
  identity_person: string | null
  values: string[] | null
  obstacle: string | null
  identity_statement: string | null
  reengagement_anchor: string | null
  personal_commitment: string | null
}

type PledgeRow = { full_name: string; signed_at: string; doing_this_for: string | null; person_becoming: string | null }

const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })

export default function BecomingPage() {
  const { checking } = useAuthGuard()
  const { client, loading } = useClient()
  const [identity, setIdentity] = useState<IdentityRow | null | undefined>(undefined)
  const [pledge, setPledge] = useState<PledgeRow | null | undefined>(undefined)
  const [xp, setXp] = useState<number | null>(null)

  useEffect(() => {
    if (checking || loading || !client) return
    let cancelled = false
    Promise.all([
      // Oldest card first: if a card was ever saved twice, the first one is the real one
      supabase.from('identity_cards').select('*').eq('client_id', client.id).order('created_at', { ascending: true }).limit(1),
      supabase.from('commitment_pledges').select('full_name, signed_at, doing_this_for, person_becoming').eq('client_id', client.id).order('signed_at', { ascending: true }).limit(1),
      getClientXp(client.id).catch(() => null),
    ]).then(([i, p, x]) => {
      if (cancelled) return
      setIdentity((i.data?.[0] as IdentityRow) ?? null)
      setPledge((p.data?.[0] as PledgeRow) ?? null)
      setXp(x ? x.reduce((s, e) => s + e.points, 0) : null)
    })
    return () => { cancelled = true }
  }, [checking, loading, client])

  if (checking || loading || identity === undefined || pledge === undefined) {
    return <ScreenSkeleton title="Who I’m becoming" blocks={[180, 240, 160]} />
  }

  const statement = identity?.identity_statement?.trim() || DEFAULT_IDENTITY
  const level = xp !== null ? levelFor(xp) : null
  const lines: [string, string | null | undefined][] = [
    ['My why', identity?.deep_why],
    ['The person I’m becoming', identity?.identity_person || pledge?.person_becoming],
    ['My life in a year', identity?.life_vision],
    ['When it gets hard, I remember', identity?.reengagement_anchor],
    ['My commitment', identity?.personal_commitment],
  ]

  return (
    <Screen>
      <LargeTitle eyebrow="Me" title="Who I’m becoming" />

      <div className="rounded-[22px] p-5 flex flex-col gap-2 text-white" style={{ background: T.navy }}>
        <span className="text-xs font-bold tracking-[0.12em] uppercase" style={{ color: T.cyan }}>
          {level ? `${level.name} · Level ${level.number}` : 'My identity'}
        </span>
        <span className="text-[24px] leading-tight font-extrabold tracking-tight">“{statement}”</span>
        {pledge?.doing_this_for && (
          <span className="text-[15px] text-[#CBD5E1]">Doing this for <b className="text-white">{pledge.doing_this_for}</b></span>
        )}
      </div>

      {identity ? (
        <>
          <SectionTitle>My identity card</SectionTitle>
          <Card className="flex flex-col">
            {lines.filter(([, v]) => v && v.trim()).map(([label, v], i) => (
              <div key={label} className="flex flex-col gap-1 py-3" style={{ borderTop: i ? `1px solid ${T.line}` : 'none' }}>
                <span className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: T.ter }}>{label}</span>
                <span className="text-base leading-relaxed">{v}</span>
              </div>
            ))}
            {!!identity.values?.length && (
              <div className="flex flex-col gap-2 py-3" style={{ borderTop: `1px solid ${T.line}` }}>
                <span className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: T.ter }}>My values</span>
                <span className="flex flex-wrap gap-1.5">
                  {identity.values.map((v) => (
                    <span key={v} className="px-3 py-1.5 rounded-full text-sm font-semibold" style={{ background: '#E6F7F9', color: T.teal }}>{v}</span>
                  ))}
                </span>
              </div>
            )}
          </Card>
        </>
      ) : (
        <Group>
          <Row icon="target" tint="violet" title="Build your identity card" subtitle="Your why, values and vision · 10 minutes" href="/identity" last />
        </Group>
      )}

      <SectionTitle>My pledge</SectionTitle>
      {pledge ? (
        <div className="rounded-[22px] p-5 flex flex-col gap-3 text-white" style={{ background: T.navy }}>
          <p className="m-0 text-[17px] leading-relaxed italic text-white/90">
            “I, <b className="not-italic" style={{ color: T.cyan }}>{pledge.full_name}</b>, pledge from today that I will become unstoppable in my health, fitness, and performance.”
          </p>
          <span className="text-sm text-white/60">Signed {fmtDate(pledge.signed_at)} · read it morning and night</span>
          <Link href="/pledge" className="min-h-[54px] rounded-2xl flex items-center justify-center text-base font-bold" style={{ background: T.cyan, color: T.navy }}>
            Read my full pledge
          </Link>
          <DownloadPledgeButton fullName={pledge.full_name} signedAt={pledge.signed_at} />
        </div>
      ) : (
        <Group>
          <Row icon="pen" tint="violet" title="Sign your pledge" subtitle="Your promise to yourself" href="/pledge" last />
        </Group>
      )}
    </Screen>
  )
}
