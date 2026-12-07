'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Badge, Card, Group, LargeTitle, Screen, SectionTitle, T, ScreenSkeleton } from '@/components/ui/ios'
import { canPromptInstall, isInstalled, onInstallChange, platform, promptInstall, type Platform } from '@/lib/ui/install'
import { toast } from '@/lib/ui/feedback'

// "How to use GFM 1:1": put it on the Home Screen, then the daily and weekly
// rhythm, how XP and the streak work. Linked from Me and from Today until
// the app is installed.

const DAY: { icon: IconName; when: string; title: string; text: string }[] = [
  { icon: 'sunrise', when: 'Morning', title: 'Morning ritual', text: 'The 10-minute daily core: 5 minutes of The Strangest Secret, goal card, affirmations in your voice, 5 goals written fresh. On Sunday, the full ritual.' },
  { icon: 'bulb', when: 'Morning', title: 'Today’s PEAK Idea', text: 'One idea, one small promise. Keep it and tap “Done” later.' },
  { icon: 'dumbbell', when: 'Your workout time', title: 'Train', text: 'Open Today and tap Start workout. Log every set — it’s how your coach sees your progress.' },
  { icon: 'plate', when: 'After each meal', title: 'Eat', text: 'Tick the meal you ate — one tap. At a restaurant? Eat → Eating out: snap the menu and get your best order.' },
  { icon: 'moon', when: 'Before bed', title: 'Daily check-in', text: 'Steps, sleep, energy, water — the rest is filled in from the app. Add one win from your day. This keeps your streak alive.' },
]

const WEEK: { icon: IconName; title: string; text: string }[] = [
  { icon: 'sparkle', title: 'Your week in review · Sunday', text: 'A quick swipe through your week: workouts, protein days, wins and rank. It appears on Today.' },
  { icon: 'clipboard', title: 'Weekly check-in · Sunday', text: 'Weight and measurements, how the week went. Most answers are already filled from your daily check-ins.' },
  { icon: 'calendar', title: 'Review call with Coach Mohit', text: 'Book it from Today or Me after your weekly check-in.' },
  { icon: 'camera', title: 'Progress photos · every 4 weeks', text: 'Front, side, back. The app reminds you when they’re due.' },
]

const XP: [string, string][] = [
  ['Daily check-in (on the day)', '+10'],
  ['Steps 8,000+ · Sleep 7h+ · Water 3L+ · Nutrition 8+', '+5 each'],
  ['Workout logged in the app', '+20'],
  ['Personal best', '+15'],
  ['Morning ritual (daily core or full)', '+10'],
  ['Full Sunday ritual — whole talk + 20 goals', '+10 bonus'],
  ['Protein target hit', '+10'],
  ['Every meal ticked', '+5'],
  ['PEAK Idea promise kept', '+10'],
  ['Weekly check-in', '+25'],
  ['Progress photos', '+15'],
  ['Course lesson · Audio finished', '+5'],
  ['7-day streak · 30-day streak', '+25 · +100'],
  ['Comeback check-in after a missed day', '+10'],
]

export default function GuidePage() {
  const { checking } = useAuthGuard()
  const [plat, setPlat] = useState<Platform>('other')
  const [installed, setInstalled] = useState(false)
  const [canPrompt, setCanPrompt] = useState(false)

  useEffect(() => {
    const read = () => {
      setPlat(platform())
      setInstalled(isInstalled())
      setCanPrompt(canPromptInstall())
    }
    read()
    return onInstallChange(read)
  }, [])

  if (checking) return <ScreenSkeleton title="How to use GFM 1:1" blocks={[180, 260, 200]} />

  const install = async () => {
    if (await promptInstall()) toast('Installed. Open GFM 1:1 from your Home Screen from now on.', 'success')
  }

  return (
    <Screen>
      <LargeTitle eyebrow="Start here" title="How to use GFM 1:1" />

      <SectionTitle>1 · Put it on your Home Screen</SectionTitle>
      {installed ? (
        <Card className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: '#DCFCE7', color: '#15803D' }}><Icon name="check" size={20} strokeWidth={2.6} /></span>
          <span className="text-base font-semibold">Done — you’re using the installed app.</span>
        </Card>
      ) : (
        <Card className="flex flex-col gap-3">
          <p className="m-0 text-[15px]" style={{ color: T.sec }}>
            It opens full-screen like a normal app, stays signed in, and on iPhone it’s the only way reminders can reach you.
          </p>
          {plat === 'android' && canPrompt ? (
            <button type="button" onClick={install} className="h-[52px] rounded-2xl text-base font-bold" style={{ background: T.cyan, color: '#0a0f1a' }}>
              Install GFM 1:1
            </button>
          ) : (
            <ol className="m-0 pl-5 flex flex-col gap-2 text-[15px]" style={{ color: T.ink }}>
              {plat === 'android' ? (
                <>
                  <li>Open this page in <b>Chrome</b>.</li>
                  <li>Tap the <b>⋮</b> menu at the top right.</li>
                  <li>Tap <b>Add to Home screen</b> (or <b>Install app</b>), then <b>Install</b>.</li>
                </>
              ) : (
                <>
                  <li>Open this page in <b>Safari</b> (not Chrome or the WhatsApp browser).</li>
                  <li>Tap the <b>Share</b> button — the square with an arrow pointing up.</li>
                  <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
                </>
              )}
              <li>From now on, open <b>GFM 1:1</b> from your Home Screen.</li>
            </ol>
          )}
        </Card>
      )}
      <Link href="/me/reminders" className="bg-white rounded-2xl min-h-16 px-3.5 py-2.5 flex items-center gap-3">
        <span className="w-9 h-9 rounded-[10px] flex items-center justify-center flex-shrink-0" style={{ background: '#E6F7F9', color: T.teal }}><Icon name="bell" size={20} /></span>
        <span className="flex-1 min-w-0 flex flex-col">
          <span className="text-base font-semibold">Then turn on reminders</span>
          <span className="text-sm" style={{ color: T.ter }}>Ritual, check-in and streak nudges, only when needed</span>
        </span>
        <span style={{ color: '#94a3b8' }}><Icon name="chevron" size={18} /></span>
      </Link>

      <SectionTitle>2 · Your day</SectionTitle>
      <p className="m-0 -mt-1 px-1 text-[15px]" style={{ color: T.ter }}>Open <b>Today</b> — it always shows the one thing to do next.</p>
      <Group>
        {DAY.map((d, i) => (
          <Step key={d.title} icon={d.icon} title={d.title} badge={d.when} text={d.text} last={i === DAY.length - 1} />
        ))}
      </Group>
      <Card className="flex gap-3 items-start">
        <span style={{ color: '#B45309' }}><Icon name="flame" size={22} /></span>
        <span className="flex flex-col gap-1">
          <span className="text-base font-semibold">Your streak = days you checked in</span>
          <span className="text-[15px]" style={{ color: T.sec }}>Even on a bad day, check in honestly. Showing up is the habit. Rough day? Tap <b>Do the minimum version</b> on Today. Missed one? Never miss twice — the comeback earns bonus XP.</span>
        </span>
      </Card>

      <SectionTitle>3 · Your week</SectionTitle>
      <Group>
        {WEEK.map((w, i) => (
          <Step key={w.title} icon={w.icon} title={w.title} text={w.text} last={i === WEEK.length - 1} />
        ))}
      </Group>

      <SectionTitle>4 · How you earn XP</SectionTitle>
      <Group>
        {XP.map(([what, pts], i) => (
          <div key={what} className="flex items-center gap-3 px-4 min-h-12 py-2.5" style={{ borderBottom: i === XP.length - 1 ? 'none' : `1px solid ${T.line}` }}>
            <span className="flex-1 text-[15px]">{what}</span>
            <span className="text-[15px] font-bold whitespace-nowrap" style={{ color: T.teal }}>{pts}</span>
          </div>
        ))}
      </Group>
      <p className="m-0 px-1 text-sm" style={{ color: T.ter }}>
        XP moves you up the levels — Starter, Committed, Disciplined, Relentless, Elite, Legend — and onto the{' '}
        <Link href="/leaderboard" style={{ color: T.teal, fontWeight: 600 }}>leaderboard</Link>.
      </p>

      <SectionTitle>5 · Need help?</SectionTitle>
      <Card>
        <p className="m-0 text-[15px]" style={{ color: T.sec }}>
          Message Coach Mohit in your WhatsApp group, or tap <b>I need support</b> in your daily check-in.
        </p>
      </Card>
    </Screen>
  )
}

function Step({ icon, title, badge, text, last }: { icon: IconName; title: string; badge?: string; text: string; last?: boolean }) {
  return (
    <div className="flex gap-3 pl-3.5 pt-3">
      <span className="w-9 h-9 rounded-[10px] flex items-center justify-center flex-shrink-0" style={{ background: '#E6F7F9', color: T.teal }}>
        <Icon name={icon} size={20} />
      </span>
      <span className="flex-1 min-w-0 flex flex-col gap-1 pb-3 pr-3.5" style={{ borderBottom: last ? 'none' : `1px solid ${T.line}` }}>
        <span className="flex items-center justify-between gap-2">
          <span className="text-base font-semibold">{title}</span>
          {badge && <Badge tint="slate">{badge}</Badge>}
        </span>
        <span className="text-[15px]" style={{ color: T.sec }}>{text}</span>
      </span>
    </div>
  )
}
