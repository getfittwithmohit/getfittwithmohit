'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { useClient } from '@/hooks/useClient'
import { Icon } from '@/components/ui/Icon'
import { Badge, Card, Group, LargeTitle, Row, Screen, SectionTitle, T, ScreenSkeleton } from '@/components/ui/ios'
import { FitnessRadar } from '@/components/assessment/FitnessRadar'
import { ASSESSMENT_EVERY_DAYS, daysSinceLast, getAssessments, type AssessmentRow } from '@/lib/assessment/progress'
import { supabase } from '@/lib/supabase/client'
import { getTransformationReport, type TransformationReportData } from '@/lib/supabase/queries/transformationReport'
import { TransformationReport } from '@/components/reports/TransformationReport'
import { generateBlueprint, isHeightPlausible } from '@/lib/utils/blueprint'
import { BlueprintCard } from '@/components/blueprint/BlueprintCard'
import { calcWHtR } from '@/lib/utils/whtr'
import { WHtRCard } from '@/components/blueprint/WHtRCard'
import { getPhotoSets, mergeWeek, signPaths } from '@/lib/photos/progressPhotos'

// Me → My transformation: before/now photos, the full transformation report,
// the Fat Loss Blueprint and WHtR, and the fitness baseline. Replaces the
// separate "My progress" and "Transformation report" screens.

type Photos = { firstWeek: number; lastWeek: number; before: string | null; now: string | null } | null

export default function TransformationPage() {
  const { checking } = useAuthGuard()
  const { client, loading } = useClient()
  const [report, setReport] = useState<TransformationReportData | null | undefined>(undefined)
  const [body, setBody] = useState<{ height: number | null; waist: number | null }>({ height: null, waist: null })
  const [photos, setPhotos] = useState<Photos | undefined>(undefined)
  const [assessments, setAssessments] = useState<AssessmentRow[] | null>(null)

  useEffect(() => {
    if (checking || loading || !client) return
    let cancelled = false

    getTransformationReport(client.id)
      .then((r) => { if (!cancelled) setReport(r) })
      .catch((e) => { console.error('Report:', e); if (!cancelled) setReport(null) })

    Promise.resolve(supabase.from('body_metrics').select('height_inches, waist_inches').eq('client_id', client.id).order('recorded_at', { ascending: true }).limit(1).maybeSingle())
      .then(({ data }) => {
        if (cancelled) return
        setBody({
          height: data?.height_inches ? parseFloat(data.height_inches) : null,
          waist: data?.waist_inches ? parseFloat(data.waist_inches) : null,
        })
      })
      .catch(() => {})

    getAssessments(client.id)
      .then((rows) => { if (!cancelled) setAssessments(rows) })
      .catch((e) => { console.error('Assessments:', e); if (!cancelled) setAssessments([]) })

    getPhotoSets(client.id)
      .then(async (sets) => {
        const weeks = [...new Set(sets.map((s) => s.week))].sort((a, b) => a - b)
        if (!weeks.length) return null
        const first = mergeWeek(sets, weeks[0]).front
        const last = weeks.length > 1 ? mergeWeek(sets, weeks[weeks.length - 1]).front : null
        const urls = await signPaths([first, last])
        return { firstWeek: weeks[0], lastWeek: weeks[weeks.length - 1], before: first ? urls[first] ?? null : null, now: last ? urls[last] ?? null : null }
      })
      .then((p) => { if (!cancelled) setPhotos(p) })
      .catch(() => { if (!cancelled) setPhotos(null) })

    return () => { cancelled = true }
  }, [checking, loading, client])

  if (checking || loading) return <ScreenSkeleton title="My transformation" blocks={[220, 120, 320]} />

  const heightOk = body.height !== null && isHeightPlausible(body.height)

  return (
    <Screen>
      <LargeTitle eyebrow="Me" title="My transformation" />

      {/* Before → now */}
      {photos === undefined ? null : photos ? (
        <Link href="/me/photos" className="bg-white rounded-[22px] p-3 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <PhotoTile url={photos.before} label={`Week ${photos.firstWeek}`} />
            <PhotoTile url={photos.now} label={photos.now ? `Week ${photos.lastWeek}` : 'Next photos'} placeholder="Your next set shows here" />
          </div>
          <span className="flex items-center justify-between px-1 text-[15px] font-semibold" style={{ color: T.teal }}>
            All progress photos <Icon name="chevron" size={18} />
          </span>
        </Link>
      ) : (
        <Group>
          <Row icon="camera" title="Add your first progress photos" subtitle="Front, side, back · your ‘before’" href="/me/photos" last />
        </Group>
      )}

      {/* The report */}
      {report === undefined ? (
        <Card><span className="text-[15px]" style={{ color: T.ter }}>Loading your report…</span></Card>
      ) : report ? (
        <div className="-mx-4">
          <TransformationReport data={report} />
        </div>
      ) : (
        <Card className="flex flex-col gap-2 items-start">
          <span className="text-[17px] font-semibold">Your report builds itself</span>
          <span className="text-[15px]" style={{ color: T.sec }}>After a few weekly check-ins, your charts, milestones and scorecard appear here — automatically, every week.</span>
          <Link href="/checkin" className="min-h-11 flex items-center text-[15px] font-semibold" style={{ color: T.teal }}>Go to weekly check-in</Link>
        </Card>
      )}

      {report && body.height !== null && (
        heightOk ? (
          <>
            <BlueprintCard data={generateBlueprint(report.currentWeight || 0, body.height, client?.gender || null)} currentWeightKg={report.currentWeight || 0} />
            {body.waist && (() => {
              const whtr = calcWHtR(body.waist, body.height)
              return whtr ? <WHtRCard data={whtr} waistInches={body.waist} heightInches={body.height} /> : null
            })()}
          </>
        ) : (
          <Card>
            <span className="text-[15px]" style={{ color: '#B45309' }}>
              Your height on file looks wrong, so the Fat Loss Blueprint is hidden. Message Coach Mohit to correct it.
            </span>
          </Card>
        )
      )}

      <SectionTitle>Fitness</SectionTitle>
      {assessments && assessments.length > 0 && <FitnessRadar rows={assessments} />}
      <Group>
        {(() => {
          const since = assessments ? daysSinceLast(assessments) : null
          const due = since === null || since >= ASSESSMENT_EVERY_DAYS
          const subtitle = assessments === null
            ? '7 parameters · every 2 weeks'
            : since === null
              ? 'Set your baseline · 7 tests · about 30 min'
              : due
                ? '7 tests · about 30 min'
                : `Next one in ${ASSESSMENT_EVERY_DAYS - since} day${ASSESSMENT_EVERY_DAYS - since === 1 ? '' : 's'}`
          return (
            <Row
              icon="activity"
              title="Fitness assessment"
              subtitle={subtitle}
              href="/assessment"
              trailing={assessments !== null && due ? <Badge>Due</Badge> : undefined}
              last
            />
          )
        })()}
      </Group>
    </Screen>
  )
}

function PhotoTile({ url, label, placeholder }: { url: string | null; label: string; placeholder?: string }) {
  return (
    <div className="relative aspect-[3/4] rounded-2xl overflow-hidden" style={{ background: '#EEF2F6' }}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={label} className="w-full h-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-center px-4 text-sm" style={{ color: T.ter }}>{placeholder}</span>
      )}
      <span className="absolute left-2 bottom-2 px-2.5 py-1 rounded-full text-xs font-bold text-white" style={{ background: 'rgba(15,23,42,0.7)' }}>{label}</span>
    </div>
  )
}
