import { handleCors, corsHeaders } from '../_shared/cors.ts'
import { methodNotAllowed, internalError, validationError } from '../_shared/errors.ts'
import { getAdminClient } from '../_shared/adminClient.ts'
import { getAdminUser } from '../_shared/auth.ts'
import { mapTransitionError, isUuid, writeAudit } from '../_shared/reservations.ts'
import { reservationGuestContact } from '../_shared/contactSnapshots.ts'
import { readSmsSettings, sendSms, guestDeclinedMessage } from '../_shared/sms.ts'

const SELECT =
  'id, reference_code, status, guest_count, guest_full_name, guest_email, guest_phone, guest_contact_snapshot_source, arrival_datetime, checkout_datetime, declined_at, declined_by, guest:guests(id, full_name, email, phone), villa:villas(slug, name)'

Deno.serve(async (req: Request) => {
  const cors = handleCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return methodNotAllowed(req.method)

  try {
    const auth = await getAdminUser(req)
    if (!auth.ok) return auth.response
    const adminUser = auth.admin

    const parsed = await req.json().catch(() => null)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return validationError({ reservation_id: 'Enter a valid reservation ID.' })
    }
    const input = parsed as Record<string, unknown>
    const reservationId = typeof input.reservation_id === 'string'
      ? input.reservation_id.trim()
      : ''
    if (!isUuid(reservationId)) {
      return validationError({ reservation_id: 'Enter a valid reservation ID.' })
    }
    if (input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > 1000)) {
      return validationError({ reason: 'Reason must be a string of 1,000 characters or fewer.' })
    }

    const admin = getAdminClient()

    const { data: existing, error: fetchError } = await admin
      .from('reservations')
      .select('id')
      .eq('id', reservationId)
      .maybeSingle()

    if (fetchError) throw fetchError
    if (!existing) {
      return new Response(
        JSON.stringify({ code: 'NOT_FOUND', message: 'Reservation not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const { data: reservation, error: updateError } = await admin
      .from('reservations')
      .update({ status: 'declined', declined_by: adminUser.id })
      .eq('id', reservationId)
      .select(SELECT)
      .single()

    if (updateError) {
      const mapped = mapTransitionError(updateError)
      if (mapped) return mapped
      throw updateError
    }
    const result = reservation as unknown as {
      guest_full_name: string | null
      guest_email: string | null
      guest_phone: string | null
      guest_contact_snapshot_source: 'captured_at_booking' | 'legacy_profile_unverified' | 'legacy_unavailable'
      guest: { id?: string; full_name?: string | null; email?: string | null; phone?: string | null } | null
    }
    result.guest = reservationGuestContact(result)

    await writeAudit(admin, adminUser.id, 'decline', 'reservation', reservationId, {
      status: 'declined',
      reference_code: reservation.reference_code,
      reason: (input.reason as string | undefined) ?? '',
    })

    // B2: notify the guest on decline (best-effort).
    try {
      const r = reservation as unknown as {
        id: string
        reference_code: string
        arrival_datetime: string
        guest: { full_name?: string; phone?: string }
        villa: { name?: string }
      }
      const smsSettings = await readSmsSettings(admin)
      if (smsSettings.enabled && r.guest?.phone) {
        await sendSms(
          admin,
          r.id,
          r.guest.phone,
          guestDeclinedMessage({
            reference_code: r.reference_code,
            villa_name: r.villa?.name ?? 'KRiB Beverly Place',
            guest_name: r.guest?.full_name ?? '',
            guest_phone: r.guest?.phone ?? '',
            arrival_datetime: r.arrival_datetime,
          }),
        )
      }
    } catch (err) {
      console.error('Guest SMS notification failed:', err)
    }

    return new Response(
      JSON.stringify({ reservation }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    return internalError(err)
  }
})
