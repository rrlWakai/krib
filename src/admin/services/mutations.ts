import { invalidateAdminCache } from '../hooks/useAdminQuery'
import { invokeAdminFunction, type AdminFunctionError } from './edge'
import type { Reservation, SmsLog } from '../types'
import { getSupabaseClient } from '../../lib/supabase/client'
import type { Database } from '../../types/generated/database'
import type {
  BusinessSettings,
  LegalSettings,
  SiteSettings,
  SmsSettings,
} from '../../services/api/settings'

export async function updateSiteSettings(
  payload: {
    business?: Partial<BusinessSettings>
    sms?: Partial<SmsSettings>
    legal?: Partial<LegalSettings>
  },
): Promise<{ data: SiteSettings | null; error: AdminFunctionError | null }> {
  const supabase = getSupabaseClient()
  const updatePayload = payload as unknown as Database['public']['Tables']['settings']['Update']
  const { data, error } = await supabase
    .from('settings')
    .update(updatePayload)
    .eq('id', 1)
    .select('id, business, sms, legal, updated_at')
    .single()

  if (error) {
    const constraintFields: Record<string, { field: string; message: string }> = {
      settings_business_name_valid: {
        field: 'business_name',
        message: 'Please enter a valid business name.',
      },
      settings_business_email_valid: {
        field: 'email',
        message: 'Please enter a valid email address.',
      },
      settings_business_phone_valid: {
        field: 'phone',
        message: 'Please enter a valid phone number.',
      },
      settings_party_fee_valid: {
        field: 'party_fee',
        message: 'Please enter a zero or positive party fee.',
      },
      settings_sms_sender_name_valid: {
        field: 'sender_name',
        message: 'Please enter a sender name of 1 to 11 characters.',
      },
      settings_sms_owner_mobile_valid: {
        field: 'owner_mobile',
        message: 'Please enter a valid phone number.',
      },
    }
    let match = Object.entries(constraintFields).find(([constraint]) =>
      error.message.includes(constraint),
    )?.[1]
    if (!match && error.message.includes('settings_business_urls_valid')) {
      const urlField = (['facebook', 'instagram', 'website', 'map_url'] as const).find((field) => {
        const value = payload.business?.[field]
        if (!value) return false
        try {
          const url = new URL(value)
          return url.protocol !== 'http:' && url.protocol !== 'https:'
        } catch {
          return true
        }
      })
      if (urlField) {
        match = { field: urlField, message: 'Please enter a valid web address.' }
      }
    }
    return {
      data: null,
      error: {
        code: match ? 'VALIDATION_ERROR' : 'SETTINGS_SAVE_FAILED',
        message: match?.message ?? 'Settings could not be saved. Check the fields and try again.',
        ...(match ? { fields: { [match.field]: match.message } } : {}),
      },
    }
  }
  invalidateAdminCache('site-settings')
  return { data: (data ?? null) as SiteSettings | null, error: null }
}

export async function approveAdminUser(id: string) {
  const { data, error } = await getSupabaseClient().rpc('approve_admin_user', { target_admin_id: id })
  if (error) {
    return { data: null, error: { code: error.code ?? 'APPROVAL_FAILED', message: error.message } }
  }
  return { data, error: null }
}

function invalidateReservationData(id: string) {
  invalidateAdminCache('reservations', 'sms-logs', `reservation:${id}`)
}

export interface CreateManualReservationInput {
  villa_id: string
  arrival_date: string
  full_name: string
  email: string
  phone: string
  adults: number
  children: number
  infants?: number
  pets?: number
  is_party?: boolean
  special_requests?: string
}

export async function createManualReservation(
  payload: CreateManualReservationInput,
): Promise<{ data: Reservation | null; error: AdminFunctionError | null }> {
  const result = await invokeAdminFunction<{ reservation: Reservation }>(
    'create_manual_reservation',
    payload as unknown as Record<string, unknown>,
  )
  if (result.error) return { data: null, error: result.error }
  invalidateAdminCache('reservations', 'guests', 'audit-logs')
  return { data: result.data?.reservation ?? null, error: null }
}

export async function approveReservation(
  reservationId: string,
): Promise<{ data: Reservation | null; error: AdminFunctionError | null }> {
  const result = await invokeAdminFunction<{ reservation: Reservation }>('approve_reservation', {
    reservation_id: reservationId,
  })
  if (result.error) return { data: null, error: result.error }
  invalidateReservationData(reservationId)
  return { data: result.data?.reservation ?? null, error: null }
}

export async function declineReservation(
  reservationId: string,
  reason?: string,
): Promise<{ data: Reservation | null; error: AdminFunctionError | null }> {
  const result = await invokeAdminFunction<{ reservation: Reservation }>('decline_reservation', {
    reservation_id: reservationId,
    reason: reason ?? '',
  })
  if (result.error) return { data: null, error: result.error }
  invalidateReservationData(reservationId)
  return { data: result.data?.reservation ?? null, error: null }
}

export async function cancelReservation(
  reservationId: string,
): Promise<{ data: Reservation | null; error: AdminFunctionError | null }> {
  const result = await invokeAdminFunction<{ reservation: Reservation }>('cancel_reservation', {
    reservation_id: reservationId,
  })
  if (result.error) return { data: null, error: result.error }
  invalidateReservationData(reservationId)
  return { data: result.data?.reservation ?? null, error: null }
}

export async function completeReservation(
  reservationId: string,
): Promise<{ data: Reservation | null; error: AdminFunctionError | null }> {
  const result = await invokeAdminFunction<{ reservation: Reservation }>('complete_reservation', {
    reservation_id: reservationId,
  })
  if (result.error) return { data: null, error: result.error }
  invalidateReservationData(reservationId)
  return { data: result.data?.reservation ?? null, error: null }
}

export async function sendReservationSms(
  reservationId: string,
  options: { type?: 'confirmation' | 'checkout' | 'cancellation'; message?: string },
): Promise<{ data: SmsLog | null; error: AdminFunctionError | null }> {
  const result = await invokeAdminFunction<{ sms: SmsLog }>('send_sms', {
    reservation_id: reservationId,
    ...(options.type ? { type: options.type } : {}),
    ...(options.message ? { message: options.message } : {}),
  })
  if (result.error) return { data: null, error: result.error }
  invalidateReservationData(reservationId)
  return { data: result.data?.sms ?? null, error: null }
}

export async function deleteReservation(
  reservationId: string,
): Promise<{ data: { success: boolean; reference_code: string } | null; error: AdminFunctionError | null }> {
  const result = await invokeAdminFunction<{ success: boolean; reference_code: string }>('delete_reservation', {
    reservation_id: reservationId,
  })
  if (result.error) return { data: null, error: result.error }
  invalidateAdminCache('reservations', 'sms-logs', 'guests', `reservation:${reservationId}`)
  return { data: result.data ?? null, error: null }
}
