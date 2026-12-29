import { handleCors, corsHeaders } from '../_shared/cors.ts'
import { methodNotAllowed, internalError, validationError } from '../_shared/errors.ts'
import { getAdminClient } from '../_shared/adminClient.ts'
import { validateGuestFields } from '../_shared/guestRules.ts'

const STAY_HOURS = 21

function overlapIntervals(
  firstArrival: string,
  firstCheckout: string,
  secondArrival: string,
  secondCheckout: string,
): boolean {
  const firstArrivalTime = new Date(firstArrival).getTime()
  const firstCheckoutTime = new Date(firstCheckout).getTime()
  const secondArrivalTime = new Date(secondArrival).getTime()
  const secondCheckoutTime = new Date(secondCheckout).getTime()

  if ([firstArrivalTime, firstCheckoutTime, secondArrivalTime, secondCheckoutTime].some(Number.isNaN)) {
    return true
  }

  return firstArrivalTime < secondCheckoutTime && firstCheckoutTime > secondArrivalTime
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req)
  if (cors) return cors
  if (req.method !== 'GET') return methodNotAllowed(req.method)

  try {
    const url = new URL(req.url)
    const villaSlug = (url.searchParams.get('villa') ?? '').trim()
    const hasArrival = url.searchParams.has('arrival')
    const hasCheckout = url.searchParams.has('checkout')
    const arrivalRaw = url.searchParams.get('arrival')?.trim()
    const checkoutRaw = url.searchParams.get('checkout')?.trim()
    const fields: Record<string, string> = {}
    if (!villaSlug) fields.villa_id = 'Choose a villa.'
    if (hasArrival && !arrivalRaw) {
      fields.arrival_datetime = 'Choose a valid arrival date and time in the future.'
    }
    if (hasCheckout && !checkoutRaw) {
      fields.checkout_datetime = 'Choose a valid checkout date and time.'
    }

    let arrival: Date | null = null
    let checkout: Date | null = null

    if (arrivalRaw) {
      const arrivalError = validateGuestFields(
        { arrival_datetime: arrivalRaw },
        { requiredFields: ['arrival_datetime'] },
      ).arrival_datetime
      if (arrivalError) fields.arrival_datetime = arrivalError
      else arrival = new Date(arrivalRaw)

      if (checkoutRaw) {
        checkout = new Date(checkoutRaw)
        if (!/^\d{4}-\d{2}-\d{2}T/.test(checkoutRaw) || Number.isNaN(checkout.getTime())) {
          fields.checkout_datetime = 'Choose a valid checkout date and time.'
        }
      } else if (arrival) {
        checkout = new Date(arrival.getTime() + STAY_HOURS * 3600000)
      }

      if (arrival && checkout && checkout.getTime() <= arrival.getTime()) {
        fields.checkout_datetime = 'Checkout must be after arrival.'
      }
      if (
        arrival &&
        checkout &&
        checkout.getTime() !== arrival.getTime() + STAY_HOURS * 3600000
      ) {
        fields.checkout_datetime = 'Checkout must be 21 hours after arrival.'
      }
    } else if (checkoutRaw) {
      fields.checkout_datetime = 'Checkout requires a valid arrival date and time.'
    }
    if (Object.keys(fields).length > 0) return validationError(fields)

    const admin = getAdminClient()

    const { data: villa, error: villaError } = await admin
      .from('villas')
      .select('id, slug, name, base_price, max_guests')
      .eq('slug', villaSlug)
      .eq('is_active', true)
      .maybeSingle()

    if (villaError) throw villaError
    if (!villa) return validationError({ villa_id: 'Choose an active villa.' })

    const now = new Date().toISOString()

    let query = admin
      .from('reservations')
      .select('id, status, arrival_datetime, checkout_datetime')
      .eq('villa_id', villa.id)
      .in('status', ['pending', 'approved'])
      .gte('checkout_datetime', now)

    if (arrival && checkout) {
      query = query
        .lt('arrival_datetime', checkout.toISOString())
        .gt('checkout_datetime', arrival.toISOString())
    }

    const { data: reservations, error: reservationsError } = await query
    if (reservationsError) throw reservationsError

    const candidates = reservations ?? []
    const booked = arrival && checkout
      ? candidates.filter((reservation) =>
          overlapIntervals(
            arrival.toISOString(),
            checkout.toISOString(),
            reservation.arrival_datetime,
            reservation.checkout_datetime,
          ),
        )
      : candidates

    return new Response(
      JSON.stringify({
        villa: {
          id: villa.id,
          slug: villa.slug,
          name: villa.name,
          base_price: villa.base_price,
          max_guests: villa.max_guests,
        },
        arrival: arrival ? arrival.toISOString() : null,
        checkout: checkout ? checkout.toISOString() : null,
        available: arrival ? booked.length === 0 : null,
        conflicts: arrival ? booked : [],
        upcoming: arrival ? [] : booked,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    return internalError(err)
  }
})
