'use client'

import Link from 'next/link'
import { Icon } from '@/components/ui/Icon'
import { Card, T } from '@/components/ui/ios'
import { levelFor } from '@/lib/constants/dailyCheckin'

export const DEFAULT_IDENTITY = 'I am someone who shows up every day.'

// Top of Today: who the client is becoming, not just what's left to do.
// Every finished task is a "vote" for that identity.
export function IdentityHeader({
  greeting,
  streak,
  totalXp,
  identity,
  votes,
  slots,
  xpToday,
}: {
  greeting: string
  streak: number
  totalXp: number
  identity: string | null
  votes: number
  slots: number
  xpToday: number
}) {
  const level = levelFor(totalXp)
  const statement = (identity || DEFAULT_IDENTITY).trim()

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-base font-semibold">{greeting}</span>
        {streak > 0 && (
          <span className="flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap" style={{ color: '#B45309' }}>
            <Icon name="flame" size={18} />{streak}-day streak
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <Link href="/leaderboard" className="self-start text-xs font-bold tracking-[0.12em] uppercase" style={{ color: T.teal }}>
          {level.name} · Level {level.number}
        </Link>
        <span className="text-[19px] leading-snug font-bold tracking-tight" style={{ color: T.ink }}>
          “{statement}”
        </span>
        {!identity && (
          <Link href="/identity" className="self-start text-sm font-semibold" style={{ color: T.teal }}>
            Write your own identity statement
          </Link>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="flex gap-1.5" role="img" aria-label={`${votes} of ${slots} votes cast today`}>
          {Array.from({ length: slots }, (_, i) => (
            <span
              key={i}
              className="w-3 h-3 rounded-full transition-colors"
              style={{ background: i < votes ? T.cyan : '#E5E7EB' }}
            />
          ))}
        </span>
        <span className="text-sm font-semibold" style={{ color: T.sec }}>
          {votes === 0
            ? 'Each task today is a vote for this'
            : `${votes} vote${votes === 1 ? '' : 's'} cast today${xpToday ? ` · +${xpToday} XP` : ''}`}
        </span>
      </div>
    </Card>
  )
}
