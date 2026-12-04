// cal.com booking link — safe to import in the browser.

export const BOOKING_CAL_LINK = 'getfittwithmohit/weekly-review-call-for-1-1-clients-only'
export const BOOKING_URL = `https://cal.com/${BOOKING_CAL_LINK}?overlayCalendar=true`

/** Prefill the client's name + email so the booking matches them in the app. */
export function bookingUrlFor(client: { full_name?: string | null; email?: string | null } | null): string {
  const url = new URL(BOOKING_URL)
  if (client?.full_name) url.searchParams.set('name', client.full_name)
  if (client?.email) url.searchParams.set('email', client.email)
  return url.toString()
}
