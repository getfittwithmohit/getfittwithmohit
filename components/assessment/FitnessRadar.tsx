'use client'

import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer } from 'recharts'
import { PARAMETERS, PARAMETER_COLORS } from '@/lib/constants/assessment'
import { computeProgress, formatResult, type AssessmentRow } from '@/lib/assessment/progress'

// The 7 PEAK fitness parameters on one radar: the dashed ring is the client's
// own baseline (100), the filled shape is where they are now.
export function FitnessRadar({ rows, audience = 'client' }: { rows: AssessmentRow[]; audience?: 'client' | 'coach' }) {
  const progress = computeProgress(rows)
  if (!progress.length) return null

  const byParam = new Map(progress.map((p) => [p.parameter, p]))
  const onlyBaseline = progress.every((p) => p.tests < 2)
  const max = Math.max(150, ...progress.map((p) => p.score))
  const chartData = PARAMETERS.map((parameter) => ({
    parameter,
    Baseline: byParam.has(parameter) ? 100 : 0,
    Now: byParam.get(parameter)?.score ?? 0,
  }))
  const tested = progress.length
  const improved = progress.filter((p) => p.score > 100).length

  return (
    <div className="bg-white rounded-3xl p-5 shadow-[0_0_0_1px_rgba(15,23,42,0.05)]">
      <p className="m-0 text-xs font-bold uppercase tracking-[0.12em] text-[#007A8A]">Fitness · 7 parameters</p>
      <p className="m-0 mt-1 text-[17px] font-bold text-[#0f172a] leading-snug">
        {onlyBaseline
          ? audience === 'client' ? 'Your baseline is set' : 'Baseline set'
          : `${improved} of ${tested} parameters up since baseline`}
      </p>
      <p className="m-0 mt-1 text-sm text-[#64748b] leading-relaxed">
        {onlyBaseline
          ? audience === 'client'
            ? 'This is your starting point (100). Every assessment from here shows how far you’ve come.'
            : 'First results recorded. Progress shows from the next assessment.'
          : 'Baseline = 100. 130 means 30% better than your first test.'}
      </p>

      {tested >= 3 && (
        <div className="h-[260px] -mx-2 mt-2">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={chartData} outerRadius="72%">
              <PolarGrid stroke="#e2e8f0" />
              <PolarAngleAxis dataKey="parameter" tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }} />
              <PolarRadiusAxis domain={[0, max]} tick={false} axisLine={false} />
              <Radar name="Baseline" dataKey="Baseline" stroke="#94a3b8" strokeDasharray="4 4" fill="transparent" isAnimationActive={false} />
              {!onlyBaseline && (
                <Radar name="Now" dataKey="Now" stroke="#00B8CC" strokeWidth={2} fill="#00D4E8" fillOpacity={0.25} isAnimationActive={false} />
              )}
            </RadarChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="flex flex-col mt-2">
        {PARAMETERS.map((parameter, i) => {
          const p = byParam.get(parameter)
          const color = PARAMETER_COLORS[parameter]
          const diff = p ? p.score - 100 : 0
          return (
            <div key={parameter} className={`flex items-center gap-3 py-2.5 ${i ? 'border-t border-[#F1F5F9]' : ''}`}>
              <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: color }} />
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="text-[15px] font-semibold text-[#0f172a]">{parameter}</span>
                <span className="text-xs text-[#64748b] truncate">
                  {p
                    ? p.tests > 1
                      ? `${p.testName} · ${formatResult(p.testId, p.baseline)} → ${formatResult(p.testId, p.latest)}`
                      : `${p.testName} · ${formatResult(p.testId, p.latest)}`
                    : 'Not tested yet — included in the next assessment'}
                </span>
              </span>
              {p && p.tests > 1 && (
                <span
                  className="text-[13px] font-bold px-2 py-0.5 rounded-full tabular-nums"
                  style={diff > 0 ? { background: '#DCFCE7', color: '#15803D' } : diff < 0 ? { background: '#FEF3C7', color: '#B45309' } : { background: '#F1F5F9', color: '#64748b' }}
                >
                  {p.score}
                </span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
