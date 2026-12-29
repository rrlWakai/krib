import { handleCors, corsHeaders } from '../_shared/cors.ts'
import { methodNotAllowed, internalError, unauthorized, notFound, validationError } from '../_shared/errors.ts'
import { getAdminClient } from '../_shared/adminClient.ts'
import { isUuid } from '../_shared/reservations.ts'
import { reservationGuestContact } from '../_shared/contactSnapshots.ts'
import {
  normalizeReservationCode,
  validateGuestFields,
  validateReservationCode,
} from '../_shared/guestRules.ts'

const SELECT =
  'id, reference_code, status, guest_count, guest_full_name, guest_email, guest_phone, guest_contact_snapshot_source, arrival_datetime, checkout_datetime, special_requests, created_at, approved_at, cancelled_at, guest:guests(id, full_name, email, phone), villa:villas(slug, name, base_price, max_guests)'

Deno.serve(async (req: Request) => {
  const cors = handleCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return methodNotAllowed(req.method)

  try {
    const parsed = await req.json().catch(() => null)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return validationError({ email: 'Enter the email address used to book.' })
    }
    const input = parsed as Record<string, unknown>
    const hasReference = Object.prototype.hasOwnProperty.call(input, 'reference_code')
    const hasId = Object.prototype.hasOwnProperty.call(input, 'id')
    const referenceCode = typeof input.reference_code === 'string'
      ? normalizeReservationCode(input.reference_code)
      : ''
    const id = typeof input.id === 'string' ? input.id.trim() : ''
    const emailErrors = validateGuestFields(
      { ...(Object.prototype.hasOwnProperty.call(input, 'email') ? { email: input.email } : {}) },
      { requiredFields: ['email'] },
    )
    const fields: Record<string, string> = { ...emailErrors }

    // A reservation can only be retrieved when the guest proves ownership:
    // a reservation identifier (reference_code or id) AND the matching email.
    // Email-only lookups are intentionally not supported (PII protection).
    if (!hasReference && !hasId) {
      fields.reference_code = 'Enter a reservation code.'
    }
    if (hasReference) {
      const codeError = validateReservationCode(input.reference_code)
      if (codeError) fields.reference_code = codeError
    }
    if (hasId && (typeof input.id !== 'string' || !isUuid(id))) {
      fields.id = 'Enter a valid reservation ID.'
    }
    if (Object.keys(fields).length > 0) return validationError(fields)
    const email = (input.email as string).trim().toLowerCase()

    const admin = getAdminClient()

    let query = admin.from('reservations').select(SELECT)

    if (referenceCode) {
      query = query.eq('reference_code', referenceCode)
    } else {
      if (!id || !isUuid(id)) {
        return validationError({ id: 'Enter a valid reservation ID.' })
      }
      query = query.eq('id', id)
    }

    const { data: reservation, error: fetchError } = await query.maybeSingle()

    if (fetchError) throw fetchError
    if (!reservation) {
      return notFound('No reservation found')
    }

    const guestEmail = reservation.guest_email ?? reservation.guest?.email
    if (!guestEmail || guestEmail.toLowerCase() !== email.toLowerCase()) {
      return unauthorized('Email does not match the reservation')
    }
    reservation.guest = reservationGuestContact(reservation as unknown as Parameters<typeof reservationGuestContact>[0])

    return new Response(
      JSON.stringify({ reservation }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    return internalError(err)
  }
})
