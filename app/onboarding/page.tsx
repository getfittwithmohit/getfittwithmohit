'use client'

import { confirmDialog, toast } from '@/lib/ui/feedback'
import { useState } from 'react'
import { useOnboardingStore } from '@/store/onboardingStore'
import { FormShell } from '@/components/layout/FormShell'
import { SuccessScreen } from '@/components/layout/SuccessScreen'
import { Step01Personal } from '@/components/forms/onboarding/Step01Personal'
import { Step02Metrics } from '@/components/forms/onboarding/Step02Metrics'
import { Step03Medical } from '@/components/forms/onboarding/Step03Medical'
import { Step04Fitness } from '@/components/forms/onboarding/Step04Fitness'
import { Step05Lifestyle } from '@/components/forms/onboarding/Step05Lifestyle'
import { Step06Nutrition } from '@/components/forms/onboarding/Step06Nutrition'
import { Step07Hormonal } from '@/components/forms/onboarding/Step07Hormonal'
import { Step08Psychology } from '@/components/forms/onboarding/Step08Psychology'
import { Step09Expectations } from '@/components/forms/onboarding/Step09Expectations'
import { Step10Photos } from '@/components/forms/onboarding/Step10Photos'
import { Step11BloodWork } from '@/components/forms/onboarding/Step11BloodWork'
import { supabase } from '@/lib/supabase/client'
import {
  uploadProgressPhoto,
  uploadBloodWork,
} from '@/lib/utils/upload'
import { compressImage } from '@/lib/photos/progressPhotos'
import { signOut } from '@/lib/supabase/queries/auth'
import { useEffect } from 'react'
import { getCurrentClient } from '@/lib/supabase/queries/auth'
import { PageLoader } from '@/components/ui/PageLoader'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { go } from '@/lib/ui/navigate'



export default function OnboardingPage() {
  const { checking } = useAuthGuard()


  const [checkingClient, setCheckingClient] = useState(true)

  
useEffect(() => {
  async function check() {
    const client = await getCurrentClient()
    if (client) {
      go('/home')
    } else {
      setCheckingClient(false)
    }
  }
  check()
}, [])

  const { currentStep, setStep, data, reset } = useOnboardingStore()
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [clientId, setClientId] = useState<string>('')

  
  // File state — lives here, not in Zustand
  const [selectedPhotos, setSelectedPhotos] = useState<{
    front: File | null
    side: File | null
    back: File | null
  }>({ front: null, side: null, back: null })

  const [bloodWorkFile, setBloodWorkFile] = useState<File | null>(null)
  const [bloodWorkStatus, setBloodWorkStatus] = useState<string>('')

  // Answers are saved on this device as they go. Someone coming back halfway
  // through is told so, and can start again from the beginning.
  // (Read once on first render; the form itself only shows after the auth
  // check, so server and browser render the same loader first.)
  const [resumedAt, setResumedAt] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null
    const step = useOnboardingStore.getState().currentStep
    return step > 1 ? step : null
  })

  const startOver = async () => {
    if (!(await confirmDialog('Start onboarding again from the beginning? Your answers so far will be cleared.', { confirmLabel: 'Start over', destructive: true }))) return
    reset()
    setSelectedPhotos({ front: null, side: null, back: null })
    setBloodWorkFile(null)
    setResumedAt(null)
    window.scrollTo(0, 0)
  }

  if (checking) return <PageLoader />
  const next = () => {
    // Skip Section 7 (Hormonal) for non-female clients
    if (currentStep === 6 && data.personal.gender !== 'Female') {
      setStep(8)
      return
    }
    setStep(currentStep + 1)
  }

  const back = () => {
    // Skip back over Section 7 for non-female clients
    if (currentStep === 8 && data.personal.gender !== 'Female') {
      setStep(6)
      return
    }
    setStep(currentStep - 1)
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    try {
      // Get current session token
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token || ''

      const res = await fetch('/api/onboarding', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(data),
      })

      const result = await res.json()
      if (!result.success) throw new Error(result.error)

      const cid = result.clientId

      // Upload progress photos (compressed). Only files that really uploaded
      // are recorded, so the coach never sees a photo record without a file.
      const photoPath = async (pose: 'front' | 'side' | 'back', file: File | null) => {
        if (!file) return null
        const blob = await compressImage(file)
        const upload = new File([blob], `${pose}.jpg`, { type: blob.type || 'image/jpeg' })
        const url = await uploadProgressPhoto(cid, 1, pose, upload)
        if (!url) {
          console.error(`Onboarding: ${pose} photo upload failed`)
          return null
        }
        return `${cid}/week-1/${pose}.${upload.name.split('.').pop()}`
      }
      const [frontPath, sidePath, backPath] = await Promise.all([
        photoPath('front', selectedPhotos.front),
        photoPath('side', selectedPhotos.side),
        photoPath('back', selectedPhotos.back),
      ])
      if (frontPath || sidePath || backPath) {
        await supabase.from('progress_photos').insert({
          client_id: cid,
          week_number: 1,
          front_photo_url: frontPath,
          side_photo_url: sidePath,
          back_photo_url: backPath,
        })
      }

      // Upload blood work
      console.log('Blood work file:', bloodWorkFile)
      if (bloodWorkFile) {
        const reportUrl = await uploadBloodWork(cid, bloodWorkFile)
        if (reportUrl) {
          await supabase.from('blood_work').insert({
            client_id: cid,
            report_url: reportUrl,
            reviewed: false,
          })
        }
      }

      setClientId(cid)
      reset()
      setSubmitted(true)
    } catch (error: any) {
      console.error('Submit error:', error)
      toast('Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  // Success screen
 if (submitted) {
    return (
      <SuccessScreen
        name={data.personal.first_name || 'there'}
        title="Welcome to the programme!"
        message="Coach Mohit will review your profile within 24 hours and reach out to schedule your first consultation call."
      />
    )
  }

  if (checkingClient) return <PageLoader />

  return (
    <FormShell
      eyebrow="Client onboarding"
      title={data.personal.first_name ? `Welcome, ${data.personal.first_name}.` : 'Welcome to GFM 1:1.'}
      subtitle="Takes 10–12 minutes. Be as honest as possible — the more you share, the more personalised your programme will be."
      progress={{ current: currentStep, total: 11 }}
      back={null}
      topRight={<button onClick={signOut} className="text-[15px] min-h-11 px-1" style={{ color: '#64748b' }}>Sign out</button>}
      stepKey={currentStep}
    >
        {resumedAt !== null && currentStep > 1 && (
          <div className="rounded-2xl px-4 py-3 flex items-center gap-3" style={{ background: '#E6F7F9' }}>
            <span className="flex-1 text-[15px]" style={{ color: '#0f172a' }}>
              Welcome back — you’re on section {currentStep} of 11. Your earlier answers are saved.
            </span>
            <button type="button" onClick={startOver} className="min-h-11 px-2 text-[15px] font-semibold whitespace-nowrap" style={{ color: '#007A8A' }}>
              Start over
            </button>
          </div>
        )}

        {currentStep === 1 && (
          <Step01Personal onNext={next} />
        )}
        {currentStep === 2 && (
          <Step02Metrics onNext={next} onBack={back} />
        )}
        {currentStep === 3 && (
          <Step03Medical onNext={next} onBack={back} />
        )}
        {currentStep === 4 && (
          <Step04Fitness onNext={next} onBack={back} />
        )}
        {currentStep === 5 && (
          <Step05Lifestyle onNext={next} onBack={back} />
        )}
        {currentStep === 6 && (
          <Step06Nutrition onNext={next} onBack={back} />
        )}
        {currentStep === 7 && (
          <Step07Hormonal onNext={next} onBack={back} />
        )}
        {currentStep === 8 && (
          <Step08Psychology onNext={next} onBack={back} />
        )}
        {currentStep === 9 && (
          <Step09Expectations onNext={next} onBack={back} />
        )}
        {currentStep === 10 && (
          <Step10Photos
            onNext={next}
            onBack={back}
            onPhotosSelect={setSelectedPhotos}
          />
        )}
        {currentStep === 11 && (
  <Step11BloodWork
    onNext={handleSubmit}
    onBack={back}
    onBloodWorkFile={setBloodWorkFile}
    onBloodWorkStatus={setBloodWorkStatus}
    submitting={submitting}
  />
)}

    </FormShell>
  )
}