import { handleCors, corsHeaders } from '../_shared/cors.ts'
import { badRequest, methodNotAllowed, internalError, validationError } from '../_shared/errors.ts'
import { getAdminClient } from '../_shared/adminClient.ts'
import { getOrCreateGuestId, writeAudit } from '../_shared/reservations.ts'
import { readSmsSettings, sendSms, ownerNewReservationMessage } from '../_shared/sms.ts'
import {
  normalizeGuestContact,
  validateGuestFields,
} from '../_shared/guestRules.ts'

const STAY_HOURS = 21

interface CreateReservationInput {
  [key: string]: unknown
}

function conflict(message: string): Response {
  return new Response(
    JSON.stringify({
      code: 'DATE_UNAVAILABLE',
      message,
      fields: { arrival_datetime: message },
    }),
    { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  )
}

function mapReservationError(error: { code: string; message: string }): Response {
  switch (error.code) {
    case 'P0001':
    case '23514':
      return badRequest('The reservation does not satisfy a booking rule.')
    case '23P01':
      return conflict(
        'That villa is already reserved for your requested dates. Please choose another arrival date.',
      )
    case '23505':
      return conflict('A duplicate reservation was detected. Please try again.')
    case '23503':
      return badRequest('Invalid villa reference.')
    default:
      return internalError(error)
  }
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return methodNotAllowed(req.method)

  try {
    const parsed = await req.json().catch(() => null)

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return validationError({ full_name: 'Enter your full name.' })
    }
    const input = parsed as CreateReservationInput
    const fields: Record<string, string> = {
      ...validateGuestFields(input, {
        requiredFields: [
          'full_name',
          'email',
          'phone',
          'adults',
          'children',
          'arrival_datetime',
        ],
      }),
    }
    if (typeof input.villa_id !== 'string' || !input.villa_id.trim()) {
      fields.villa_id = 'Choose a villa.'
    }
    if (input.is_party !== undefined && typeof input.is_party !== 'boolean') {
      fields.is_party = 'Choose a valid party booking option.'
    }
    if (input.terms_accepted !== true) {
      fields.terms_accepted = 'Accept the Terms & Conditions to continue.'
    }
    if (input.privacy_accepted !== true) {
      fields.privacy_accepted = 'Accept the Privacy Policy to continue.'
    }
    if (Object.keys(fields).length > 0) return validationError(fields)

    const contact = normalizeGuestContact({
      full_name: input.full_name as string,
      email: input.email as string,
      phone: input.phone as string,
    })
    const arrival = new Date(input.arrival_datetime as string)
    const adults = input.adults as number
    const children = input.children as number
    const infants = (input.infants ?? 0) as number
    const pets = (input.pets ?? 0) as number
    const isParty = input.is_party === true

    const guestCount = adults + children

    // Backend contract (B1): checkout is always arrival + 21 hours,
    // computed server-side. Any client-supplied checkout is ignored.
    const checkout = new Date(arrival.getTime() + STAY_HOURS * 3600000)

    const admin = getAdminClient()

    const { data: villa, error: villaError } = await admin
      .from('villas')
      .select('id, slug, name, max_guests, base_price, is_active')
      .eq('slug', (input.villa_id as string).trim())
      .maybeSingle()

    if (villaError) throw villaError
    if (!villa || !villa.is_active) {
      return validationError({ villa_id: 'Choose an active villa.' })
    }

    const { data: conflictReservation, error: conflictError } = await admin
      .from('reservations')
      .select('id')
      .eq('villa_id', villa.id)
      .in('status', ['pending', 'approved'])
      .lt('arrival_datetime', checkout.toISOString())
      .gt('checkout_datetime', arrival.toISOString())
      .limit(1)
      .maybeSingle()

    if (conflictError) throw conflictError
    if (conflictReservation) {
      return conflict(
        'That villa is already reserved for your requested dates. Please choose another arrival date.',
      )
    }

    const guestResult = await getOrCreateGuestId(admin, contact)
    if (guestResult.error || !guestResult.id) {
      console.error('Guest record creation failed:', guestResult.error)
      return internalError()
    }

    const { data: reservation, error: reservationError } = await admin
      .from('reservations')
      .insert({
        reference_code: '',
        villa_id: villa.id,
        guest_id: guestResult.id,
        guest_full_name: contact.full_name,
        guest_email: contact.email,
        guest_phone: contact.phone,
        guest_contact_snapshot_source: 'captured_at_booking',
        guest_count: guestCount,
        arrival_datetime: arrival.toISOString(),
        checkout_datetime: checkout.toISOString(),
        special_requests: (input.special_requests as string | undefined) ?? '',
        terms_accepted: true,
        privacy_accepted: true,
        is_party: isParty,
        status: 'pending',
      })
      .select(
        'id, reference_code, status, guest_count, arrival_datetime, checkout_datetime, created_at, special_requests, is_party, additional_guest_fee, party_fee, total_amount, guest_full_name, guest_email, guest_phone, guest_contact_snapshot_source, guest:guests(id, full_name, email, phone), villa:villas(slug, name)',
      )
      .single()

    if (reservationError) {
      return mapReservationError(reservationError)
    }
    reservation.guest = {
      id: guestResult.id,
      full_name: contact.full_name,
      email: contact.email,
      phone: contact.phone,
    }

    // Notify active admins (best-effort: notification failure must never
    // roll back a successful reservation).
    try {
      const { data: admins } = await admin
        .from('admin_users')
        .select('id')
        .eq('is_active', true)

      if (admins && admins.length > 0) {
        await admin.from('admin_notifications').insert(
          admins.map((a: { id: string }) => ({
            admin_user_id: a.id,
            type: 'new_reservation',
            title: 'New Reservation',
            message: `A new reservation has been submitted for ${villa.name}.`,
            reservation_id: reservation.id,
          })),
        )
      }
    } catch (err) {
      console.error('Admin notification creation failed:', err)
    }

    // Fire-and-forget browser push delivery (async, isolated from success).
    try {
      const supabaseUrl = Deno.env.get('SUPABASE_URL')
      const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
      if (supabaseUrl && serviceRoleKey) {
        const pushReq = fetch(
          `${supabaseUrl}/functions/v1/send_push_notifications`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              type: 'new_reservation',
              reservation_id: reservation.id,
              villa_name: villa.name,
            }),
          },
        )
        pushReq.catch(() => {})
      }
    } catch (err) {
      console.error('Browser push trigger failed:', err)
    }

    // B1: notify the owner on every new reservation request (best-effort).
    try {
      const r = reservation as unknown as {
        id: string
        reference_code: string
        guest_count: number
        arrival_datetime: string
        is_party: boolean
        guest: { full_name?: string; phone?: string }
        villa: { name?: string }
      }
      const smsSettings = await readSmsSettings(admin)
      if (smsSettings.enabled && smsSettings.ownerMobile) {
        await sendSms(
          admin,
          r.id,
          smsSettings.ownerMobile,
          ownerNewReservationMessage(
            {
              reference_code: r.reference_code,
              villa_name: r.villa?.name ?? 'KRiB Beverly Place',
              guest_name: r.guest?.full_name ?? '',
              guest_phone: r.guest?.phone ?? '',
              arrival_datetime: r.arrival_datetime,
            },
            r.guest_count,
          ),
        )
      }
    } catch (err) {
      console.error('Owner SMS notification failed:', err)
    }

    // C1: audit the guest-created reservation.
    await writeAudit(admin, guestResult.id, 'create', 'reservation', reservation.id, {
      status: 'pending',
      reference_code: reservation.reference_code,
      actor_name: contact.full_name,
      actor_email: contact.email,
    })

    return new Response(
      JSON.stringify({ reservation }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    return internalError(err)
  }
})
