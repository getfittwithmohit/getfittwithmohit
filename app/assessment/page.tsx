'use client'

import { toast } from '@/lib/ui/feedback'
import { useState } from 'react'
import { useAssessmentStore } from '@/store/assessmentStore'
import { EnvironmentSelector } from '@/components/assessment/EnvironmentSelector'
import { TestRenderer } from '@/components/assessment/TestRenderer'
import { ResultsSummary } from '@/components/assessment/ResultsSummary'
import { SuccessScreen } from '@/components/layout/SuccessScreen'
import {
  ASSESSMENT_PROTOCOLS,
  Environment,
} from '@/lib/constants/assessment'
import { TestResult } from '@/lib/types/forms'
import { buildAssessmentRow } from '@/lib/assessment/row'
import { supabase } from '@/lib/supabase/client'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { PageLoader } from '@/components/ui/PageLoader'
import { FormShell } from '@/components/layout/FormShell'

type Screen = 'environment' | 'test' | 'results'

export default function AssessmentPage() {
  const { checking } = useAuthGuard()
  

  const { data, setEnvironment, setTestIndex, updateResult, reset } =
    useAssessmentStore()

  const [screen, setScreen] = useState<Screen>('environment')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  if (checking) return <PageLoader />

  const protocol =
    data.environment
      ? ASSESSMENT_PROTOCOLS[data.environment as Environment]
      : null

  const tests = protocol?.tests || []
  const currentTest = tests[data.currentTestIndex]
  const isLastTest = data.currentTestIndex === tests.length - 1

  const handleSelectEnvironment = (env: Environment) => {
    setEnvironment(env)
  }

  const handleStartAssessment = () => {
    if (!data.environment) return
    setScreen('test')
  }

  const handleTestNext = (result: TestResult) => {
    updateResult(result)
    if (isLastTest) {
      setScreen('results')
    } else {
      setTestIndex(data.currentTestIndex + 1)
    }
  }

  const handleTestBack = () => {
    if (data.currentTestIndex === 0) {
      setScreen('environment')
    } else {
      setTestIndex(data.currentTestIndex - 1)
    }
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('You’re signed out. Sign in again and retry — your results are kept.')

      const { data: client, error: clientError } = await supabase
        .from('clients')
        .select('id')
        .eq('auth_user_id', user.id)
        .single()
      if (clientError || !client) throw new Error('Couldn’t find your client profile. Message Coach Mohit.')

      const { count, error: countError } = await supabase
        .from('assessments')
        .select('id', { count: 'exact', head: true })
        .eq('client_id', client.id)
      if (countError) throw countError

      const row = buildAssessmentRow(data.environment, data.results)

      const { error: insertError } = await supabase.from('assessments').insert({
        client_id: client.id,
        assessment_number: (count || 0) + 1,
        assessed_at: new Date().toISOString(),
        environment: data.environment,
        ...row,
      })
      if (insertError) throw insertError

      reset()
      setSubmitted(true)
    } catch (error: unknown) {
      // Results stay in the store, so the client can simply retry
      console.error('Assessment error:', error)
      const msg = error instanceof Error && error.message ? error.message : ''
      toast(msg.startsWith('You’re') || msg.startsWith('Couldn’t') ? msg : 'Couldn’t save your assessment — your results are kept. Check your connection and tap Submit again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <SuccessScreen
        name="you"
        message="Assessment submitted! Coach Mohit will review your results and update your programme within 24 hours. See you in 2 weeks for your next assessment."
      />
    )
  }

  return (
    <FormShell
      eyebrow="Bi-weekly assessment"
      title={screen === 'results' ? 'Your results' : screen === 'test' && currentTest ? `${currentTest.parameter} test` : 'Where are you training?'}
      subtitle={screen === 'environment' ? 'Self-administered · 7 tests · about 30 minutes · every 2 weeks' : undefined}
      progress={screen === 'test' ? { current: data.currentTestIndex + 1, total: tests.length, label: `Test ${data.currentTestIndex + 1} of ${tests.length}${protocol ? ` · ${protocol.label}` : ''}` } : undefined}
      stepKey={screen === 'test' ? `t${data.currentTestIndex}` : screen}
    >
        {screen === 'environment' && (
          <EnvironmentSelector
            selected={data.environment}
            onSelect={handleSelectEnvironment}
            onNext={handleStartAssessment}
          />
        )}

        {screen === 'test' && currentTest && (
          <TestRenderer
            key={currentTest.id}
            test={currentTest}
            testNumber={data.currentTestIndex + 1}
            totalTests={tests.length}
            existingResult={data.results.find(
              (r) => r.testId === currentTest.id
            )}
            onNext={handleTestNext}
            onBack={handleTestBack}
            isLast={isLastTest}
          />
        )}

        {screen === 'results' && (
          <ResultsSummary
            results={data.results}
            tests={tests}
            onSubmit={handleSubmit}
            onBack={() => {
              setTestIndex(tests.length - 1)
              setScreen('test')
            }}
            submitting={submitting}
          />
        )}
    </FormShell>
  )
}