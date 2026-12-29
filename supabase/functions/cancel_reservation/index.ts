import { handleCors, corsHeaders } from '../_shared/cors.ts'
import { badRequest, methodNotAllowed, internalError, unauthorized, validationError } from '../_shared/errors.ts'
import { getAdminClient } from '../_shared/adminClient.ts'
import { getAdminUser } from '../_shared/auth.ts'
import { mapTransitionError, isUuid, writeAudit } from '../_shared/reservations.ts'
import { reservationGuestContact } from '../_shared/contactSnapshots.ts'
import {
  normalizeReservationCode,
  validateGuestFields,
  validateReservationCode,
} from '../_shared/guestRules.ts'
import {
  readSmsSettings,
  sendSms,
  guestCancelledMessage,
  ownerGuestCancelledMessage,
} from '../_shared/sms.ts'

const SELECT =
  'id, reference_code, status, guest_count, guest_full_name, guest_email, guest_phone, guest_contact_snapshot_source, arrival_datetime, checkout_datetime, cancelled_at, cancelled_by, guest:guests(id, full_name, email, phone), villa:villas(slug, name)'

function attachGuestSnapshot<T extends {
  guest_full_name: string | null
  guest_email: string | null
  guest_phone: string | null
  guest_contact_snapshot_source: 'captured_at_booking' | 'legacy_profile_unverified' | 'legacy_unavailable'
  guest: { id?: string; full_name?: string | null; email?: string | null; phone?: string | null } | null
}>(reservation: T) {
  reservation.guest = reservationGuestContact(reservation)
  return reservation
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return methodNotAllowed(req.method)

  try {
    const parsed = await req.json().catch(() => null)
    const authHeader = req.headers.get('Authorization') ?? ''
    const token = authHeader.replace(/^Bearer\s+/i, '').trim()

    if (token) {
      const admin = getAdminClient()
      const { data: authUser, error } = await admin.auth.getUser(token)
      if (error || !authUser.user) {
        // Not a real user session (e.g. anon key) -> treat as guest.
        return handleGuestCancel(parsed)
      }
      const adminCheck = await getAdminUser(req)
      if (!adminCheck.ok) return adminCheck.response
      return handleAdminCancel(req, parsed)
    }

    return handleGuestCancel(parsed)
  } catch (err) {
    return internalError(err)
  }
})

async function handleAdminCancel(
  req: Request,
  parsed: unknown,
): Promise<Response> {
  const auth = await getAdminUser(req)
  if (!auth.ok) return auth.response
  const adminUser = auth.admin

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
    .update({ status: 'cancelled', cancelled_by: adminUser.id })
    .eq('id', reservationId)
    .select(SELECT)
    .single()

  if (updateError) {
    const mapped = mapTransitionError(updateError)
    if (mapped) return mapped
    throw updateError
  }
  attachGuestSnapshot(reservation as unknown as Parameters<typeof attachGuestSnapshot>[0])

  await writeAudit(admin, adminUser.id, 'cancel', 'reservation', reservationId, {
    status: 'cancelled',
    reference_code: reservation.reference_code,
    actor: 'admin',
  })

  // B2: notify the guest on cancellation (best-effort).
  await notifyGuestCancelled(admin, reservationId, reservation)

  return new Response(
    JSON.stringify({ reservation }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  )
}

async function handleGuestCancel(parsed: unknown): Promise<Response> {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return validationError({
      reference_code: 'Enter a valid reservation code.',
      email: 'Enter a valid email address.',
    })
  }
  const input = parsed as Record<string, unknown>
  const fields: Record<string, string> = {}
  const referenceError = validateReservationCode(input.reference_code)
  if (referenceError) fields.reference_code = referenceError
  Object.assign(
    fields,
    validateGuestFields(
      { ...(Object.prototype.hasOwnProperty.call(input, 'email') ? { email: input.email } : {}) },
      { requiredFields: ['email'] },
    ),
  )
  if (Object.keys(fields).length > 0) return validationError(fields)

  const referenceCode = normalizeReservationCode(input.reference_code as string)
  const email = (input.email as string).trim().toLowerCase()

  const admin = getAdminClient()

  const { data: reservation, error: fetchError } = await admin
    .from('reservations')
    .select(SELECT)
    .eq('reference_code', referenceCode)
    .maybeSingle()

  if (fetchError) throw fetchError
  if (!reservation) {
    return new Response(
      JSON.stringify({
        code: 'NOT_FOUND',
        message: 'No reservation found for that reference code',
      }),
      { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  }
  attachGuestSnapshot(reservation as unknown as Parameters<typeof attachGuestSnapshot>[0])

  const guestEmail = reservation.guest_email ?? reservation.guest?.email
  if (!guestEmail || guestEmail.toLowerCase() !== email.toLowerCase()) {
    return unauthorized('Email does not match the reservation')
  }

  if (reservation.status !== 'pending') {
    return new Response(
      JSON.stringify({
        code: 'GUEST_CANCEL_NOT_ALLOWED',
        message:
          'Only pending reservations can be cancelled online. Please contact us to cancel an approved reservation.',
      }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  }

  const { data: cancelled, error: updateError } = await admin
    .from('reservations')
    .update({ status: 'cancelled' })
    .eq('id', reservation.id)
    .select(SELECT)
    .single()

  if (updateError) {
    const mapped = mapTransitionError(updateError)
    if (mapped) return mapped
    throw updateError
  }
  attachGuestSnapshot(cancelled as unknown as Parameters<typeof attachGuestSnapshot>[0])

  // C1: audit the guest-initiated cancellation.
  const guestId = (reservation.guest as unknown as { id?: string })?.id ?? ''
  await writeAudit(admin, guestId, 'cancel', 'reservation', reservation.id, {
    status: 'cancelled',
    reference_code: reservation.reference_code,
    actor: 'guest',
    actor_email: email,
  })

  // B2: notify the guest (confirmation) and the owner (best-effort).
  await notifyGuestCancelled(admin, reservation.id, cancelled)
  try {
    const r = cancelled as unknown as {
      id: string
      reference_code: string
      guest_count: number
      arrival_datetime: string
      guest: { full_name?: string; phone?: string }
      villa: { name?: string }
    }
    const smsSettings = await readSmsSettings(admin)
    if (smsSettings.enabled && smsSettings.ownerMobile) {
      await sendSms(
        admin,
        r.id,
        smsSettings.ownerMobile,
        ownerGuestCancelledMessage({
          reference_code: r.reference_code,
          villa_name: r.villa?.name ?? 'KRiB Beverly Place',
          guest_name: r.guest?.full_name ?? '',
          guest_phone: r.guest?.phone ?? '',
          arrival_datetime: r.arrival_datetime,
        }),
      )
    }
  } catch (err) {
    console.error('Owner SMS notification failed:', err)
  }

  return new Response(
    JSON.stringify({ reservation: cancelled }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  )
}

async function notifyGuestCancelled(
  admin: ReturnType<typeof getAdminClient>,
  reservationId: string,
  reservation: {
    reference_code: string
    arrival_datetime: string
    guest: unknown
    villa: unknown
  },
): Promise<void> {
  try {
    const guest = reservation.guest as { full_name?: string; phone?: string }
    const villa = reservation.villa as { name?: string }
    if (!guest?.phone) return

    const smsSettings = await readSmsSettings(admin)
    if (!smsSettings.enabled) return

    await sendSms(
      admin,
      reservationId,
      guest.phone,
      guestCancelledMessage({
        reference_code: reservation.reference_code,
        villa_name: villa?.name ?? 'KRiB Beverly Place',
        guest_name: guest?.full_name ?? '',
        guest_phone: guest?.phone ?? '',
        arrival_datetime: reservation.arrival_datetime,
      }),
    )
  } catch (err) {
    console.error('Guest SMS notification failed:', err)
  }
}
