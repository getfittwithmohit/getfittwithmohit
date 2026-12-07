import { redirect } from 'next/navigation'

// Merged into Me → My transformation (Dec 2026). Old links still land there.
export default function Page() {
  redirect('/me/transformation')
}
