'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { Icon } from '@/components/ui/Icon'
import { Card, Group, LargeTitle, Screen, SectionTitle, T, ScreenSkeleton } from '@/components/ui/ios'
import { disablePush, enablePush, pushStatus, type PushStatus } from '@/lib/push/client'
import { toast } from '@/lib/ui/feedback'

// Me → Reminders: turn phone reminders on for this phone, pick times, test.

type Settings = {
  morning_on: boolean
  morning_time: string
  evening_on: boolean
  evening_time: string
  last_call_on: boolean
  weekly_on: boolean
}

const fmt = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date(Date.UTC(2000, 0, 1, h, m))
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
}

export default function RemindersPage() {
  const { checking } = useAuthGuard()
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [busy, setBusy] = useState(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    pushStatus().then(setStatus).catch(() => setStatus('unsupported'))
    fetch('/api/push/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.settings && setSettings(j.settings))
      .catch(() => {})
  }, [])

  if (checking || status === null) return <ScreenSkeleton title="Reminders" blocks={[150, 260]} />

  const turnOn = async () => {
    setBusy(true)
    try {
      const s = await enablePush()
      setStatus(s)
      if (s === 'on') toast('Reminders are on for this phone', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const turnOff = async () => {
    setBusy(true)
    try {
      await disablePush()
      setStatus('off')
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/push/test', { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) toast(j.error || 'Test didn’t go through', 'error')
      else toast('Sent — check your notifications', 'success')
    } finally {
      setBusy(false)
    }
  }

  const update = (patch: Partial<Settings>) => {
    if (!settings) return
    const next = { ...settings, ...patch }
    setSettings(next)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      const r = await fetch('/api/push/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }).catch(() => null)
      if (!r?.ok) toast('Couldn’t save your reminder times', 'error')
    }, 500)
  }

  return (
    <Screen>
      <LargeTitle eyebrow="Me" title="Reminders" />

      <Card className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span
            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
            style={status === 'on' ? { background: '#DCFCE7', color: '#15803D' } : { background: '#E6F7F9', color: T.teal }}
          >
            <Icon name={status === 'on' ? 'check' : 'bell'} size={22} />
          </span>
          <span className="flex-1 text-[17px] font-semibold">
            {status === 'on' ? 'Reminders are on for this phone' : 'Nudges from Coach Mohit, right on time'}
          </span>
        </div>

        {status === 'needs-install' && (
          <>
            <p className="m-0 text-[15px]" style={{ color: T.sec }}>On iPhone, reminders work once GFM 1:1 is on your Home Screen. It takes a minute.</p>
            <Link href="/me/guide" className="h-[52px] rounded-2xl flex items-center justify-center text-base font-bold" style={{ background: T.cyan, color: '#0a0f1a' }}>
              Show me how
            </Link>
          </>
        )}
        {status === 'unsupported' && (
          <p className="m-0 text-[15px]" style={{ color: T.sec }}>
            This browser can’t show reminders. On Android, open the app in Chrome. On iPhone, add it to your Home Screen from Safari.
          </p>
        )}
        {status === 'denied' && (
          <p className="m-0 text-[15px]" style={{ color: T.sec }}>
            Notifications are blocked. On iPhone: Settings → Notifications → GFM 1:1 → Allow. On Android: Chrome → ⋮ → Settings → Notifications → allow this site. Then come back here.
          </p>
        )}
        {status === 'off' && (
          <>
            <p className="m-0 text-[15px]" style={{ color: T.sec }}>Only when something’s still to do — never spam. Tap below, then tap <b>Allow</b>.</p>
            <button type="button" disabled={busy} onClick={turnOn} className="h-[52px] rounded-2xl text-base font-bold disabled:opacity-50" style={{ background: T.cyan, color: '#0a0f1a' }}>
              {busy ? 'Turning on…' : 'Turn on reminders'}
            </button>
          </>
        )}
        {status === 'on' && (
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={test} className="flex-1 min-h-[50px] rounded-2xl text-base font-semibold disabled:opacity-50" style={{ background: T.navy, color: T.cyan }}>
              Send me a test
            </button>
            <button type="button" disabled={busy} onClick={turnOff} className="flex-1 min-h-[50px] rounded-2xl text-base font-medium disabled:opacity-50" style={{ background: '#fff', border: `1px solid ${T.line}`, color: T.sec }}>
              Turn off
            </button>
          </div>
        )}
      </Card>

      {settings && (
        <>
          <SectionTitle>What you’ll get</SectionTitle>
          <Group>
            <SettingRow
              title="Morning ritual"
              subtitle="If your ritual isn’t done yet"
              on={settings.morning_on}
              onToggle={(v) => update({ morning_on: v })}
              time={settings.morning_time}
              onTime={(t) => update({ morning_time: t })}
            />
            <SettingRow
              title="Daily check-in"
              subtitle="If you haven’t checked in yet"
              on={settings.evening_on}
              onToggle={(v) => update({ evening_on: v })}
              time={settings.evening_time}
              onTime={(t) => update({ evening_time: t })}
            />
            <SettingRow
              title="Streak last call"
              subtitle={`${fmt('22:30')} · only if your streak is at risk`}
              on={settings.last_call_on}
              onToggle={(v) => update({ last_call_on: v })}
            />
            <SettingRow
              title="Weekly check-in"
              subtitle={`Sunday ${fmt('10:00')} · if it’s not in yet`}
              on={settings.weekly_on}
              onToggle={(v) => update({ weekly_on: v })}
              last
            />
          </Group>
          <p className="m-0 px-1 text-sm" style={{ color: T.ter }}>Times are India time. A reminder can arrive up to 15 minutes after the time you pick.</p>
        </>
      )}
    </Screen>
  )
}

function SettingRow({
  title,
  subtitle,
  on,
  onToggle,
  time,
  onTime,
  last,
}: {
  title: string
  subtitle: string
  on: boolean
  onToggle: (v: boolean) => void
  time?: string
  onTime?: (t: string) => void
  last?: boolean
}) {
  return (
    <div className="flex items-center gap-3 px-4 min-h-16 py-2" style={{ borderBottom: last ? 'none' : `1px solid ${T.line}` }}>
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="text-base font-semibold">{title}</span>
        <span className="text-sm" style={{ color: T.ter }}>{subtitle}</span>
      </span>
      {time !== undefined && onTime && on && (
        <input
          type="time"
          value={time}
          onChange={(e) => e.target.value && onTime(e.target.value)}
          aria-label={`${title} time`}
          className="min-h-11 px-2 rounded-lg text-[15px] font-semibold"
          style={{ background: '#F2F4F7', color: T.ink }}
        />
      )}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={title}
        onClick={() => onToggle(!on)}
        className="w-[51px] h-[31px] rounded-full p-[2px] flex-shrink-0 transition-colors"
        style={{ background: on ? '#34C759' : '#E5E7EB' }}
      >
        <span className="block w-[27px] h-[27px] rounded-full bg-white shadow transition-transform" style={{ transform: on ? 'translateX(20px)' : 'translateX(0)' }} />
      </button>
    </div>
  )
}
