import { NextResponse } from 'next/server'
import { ownClientId, pushReady, sendToClient } from '@/lib/push/server'

// "Send me a test" on the Reminders screen.
export async function POST() {
  const clientId = await ownClientId()
  if (!clientId) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  if (!pushReady()) return NextResponse.json({ error: 'Reminders aren’t switched on for the app yet. Tell Coach Mohit.' }, { status: 503 })
  const delivered = await sendToClient(clientId, {
    title: 'Reminders are on ✅',
    body: 'This is how Coach Mohit’s nudges will look. See you tomorrow morning.',
    url: '/me/reminders',
    tag: 'test',
  })
  if (!delivered) return NextResponse.json({ error: 'Couldn’t reach this phone. Turn reminders off and on again.' }, { status: 502 })
  return NextResponse.json({ delivered })
}
