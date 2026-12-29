import { handleCors, corsHeaders } from '../_shared/cors.ts'
import { badRequest, methodNotAllowed, internalError, unauthorized, validationError } from '../_shared/errors.ts'
import { getAdminClient } from '../_shared/adminClient.ts'
import { getAdminUser } from '../_shared/auth.ts'
import { getOrCreateGuestId, writeAudit } from '../_shared/reservations.ts'
import {
  normalizeGuestContact,
  validateGuestFields,
} from '../_shared/guestRules.ts'

const MANILA_OFFSET_MINUTES = 480
const FIXED_ARRIVAL_HOUR = 14

type ManualReservationInput = Record<string, unknown>

const SELECT =
  'id, reference_code, villa_id, guest_id, guest_count, guest_full_name, guest_email, guest_phone, guest_contact_snapshot_source, status, special_requests, terms_accepted, privacy_accepted, arrival_datetime, checkout_datetime, created_at, updated_at, approved_at, approved_by, declined_at, declined_by, cancelled_at, cancelled_by, completed_at, is_party, additional_guest_fee, party_fee, total_amount, guest:guests(id, created_at, full_name, email, phone), villa:villas(id, name, slug, description, base_price, max_guests, is_active, created_at, updated_at)'

function conflict(message: string): Response {
  return new Response(
    JSON.stringify({
      code: 'DATE_UNAVAILABLE',
      message,
      fields: { arrival_date: message },
    }),
    { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  )
}

function parseArrivalDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return null

  return new Date(
    Date.UTC(year, month - 1, day, FIXED_ARRIVAL_HOUR, 0) -
      MANILA_OFFSET_MINUTES * 60 * 1000,
  )
}

function mapInsertError(error: { code: string; message: string }): Response {
  if (error.code === '23P01') {
    return conflict('This date is no longer available. Another reservation has already been made for this schedule.')
  }
  if (error.code === '23503') return badRequest('Invalid villa or guest reference.')
  if (error.code === '23514' || error.code === 'P0001') {
    return badRequest('The reservation does not satisfy a booking rule.')
  }
  return internalError(error)
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return methodNotAllowed(req.method)
    
  try {
    const auth = await getAdminUser(req)
    if (!auth.ok) return auth.response

    const parsed = await req.json().catch(() => null)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return validationError({ full_name: 'Enter the guest full name.' })
    }
    const input = parsed as ManualReservationInput
    const fields: Record<string, string> = {
      ...validateGuestFields(input, {
        requiredFields: [
          'full_name',
          'email',
          'phone',
          'adults',
          'children',
          'arrival_date',
        ],
      }),
    }
    if (typeof input.villa_id !== 'string' || !input.villa_id.trim()) {
      fields.villa_id = 'Choose a villa.'
    }
    if (input.is_party !== undefined && typeof input.is_party !== 'boolean') {
      fields.is_party = 'Choose a valid party booking option.'
    }
    if (Object.keys(fields).length > 0) return validationError(fields)

    const contact = normalizeGuestContact({
      full_name: input.full_name as string,
      email: input.email as string,
      phone: input.phone as string,
    })
    const villaSlug = (input.villa_id as string).trim()
    const arrivalDate = (input.arrival_date as string).trim()
    const arrival = parseArrivalDate(arrivalDate)
    if (!arrival) {
      return validationError({
        arrival_date: 'Choose a valid arrival date and time in the future.',
      })
    }

    const adults = input.adults as number
    const children = input.children as number
    const infants = (input.infants ?? 0) as number
    const pets = (input.pets ?? 0) as number

    // guest_count is derived server-side and re-validated inside the RPC
    // (create_manual_reservation): guest_count = adults + children.
    // Infants and pets are never counted toward the guest limit.
    const guestCount = adults + children
    const isParty = input.is_party === true
    const admin = getAdminClient()

    const { data: villaData, error: villaError } = await admin
      .from('villas')
      .select('id, slug, name, max_guests, base_price, is_active')
      .eq('slug', villaSlug)
      .eq('is_active', true)
      .maybeSingle()
    if (villaError) throw villaError
    const villa = villaData as { id: string; slug: string; name: string } | null
    if (!villa) return validationError({ villa_id: 'Choose an active villa.' })

    const guestResult = await getOrCreateGuestId(admin, contact)
    if (guestResult.error || !guestResult.id) {
      console.error('Guest record creation failed:', guestResult.error)
      return internalError()
    }

    const { data: createdData, error: createError } = await admin.rpc('create_manual_reservation', {
      p_villa_id: villa.id,
      p_guest_id: guestResult.id,
      p_arrival_datetime: arrival.toISOString(),
      p_special_requests: (input.special_requests as string | undefined)?.trim() ?? '',
      p_is_party: isParty,
      p_admin_user_id: auth.admin.id,
      p_guest_count: guestCount,
      p_adults: adults,
      p_children: children,
      p_infants: infants,
      p_pets: pets,
      p_guest_full_name: contact.full_name,
      p_guest_email: contact.email,
      p_guest_phone: contact.phone,
    })
    const created = createdData as { id: string } | null

    if (createError || !created) {
      return mapInsertError({
        code: createError?.code ?? 'P0001',
        message: createError?.message ?? 'Manual reservation was not created',
      })
    }

    const { data: reservationData, error: reservationError } = await admin
      .from('reservations')
      .select(SELECT)
      .eq('id', created.id)
      .single()

    const reservation = reservationData as {
      id: string
      reference_code: string
      guest_full_name: string
      guest_email: string
      guest_phone: string
      guest_contact_snapshot_source: 'captured_at_booking' | 'legacy_profile_unverified' | 'legacy_unavailable'
      guest: {
        id: string
        created_at: string
        full_name?: string | null
        email?: string | null
        phone?: string | null
      } | null
    } | null
    if (reservationError || !reservation) throw reservationError ?? new Error('Created reservation could not be loaded')
    reservation.guest = {
      id: guestResult.id,
      full_name: contact.full_name,
      email: contact.email,
      phone: contact.phone,
      created_at: reservation.guest?.created_at ?? new Date().toISOString(),
    }

    await writeAudit(admin, auth.admin.id, 'create_manual', 'reservation', reservation.id, {
      status: 'approved',
      reference_code: reservation.reference_code,
      villa_slug: villa.slug,
      arrival_date: arrivalDate,
      guest_id: guestResult.id,
    })

    return new Response(
      JSON.stringify({ reservation }),
      { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    if (err instanceof Error && err.message === 'Authentication required') {
      return unauthorized(err.message)
    }
    return internalError(err)
  }
})
