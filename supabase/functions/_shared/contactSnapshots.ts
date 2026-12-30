export type ContactSnapshotSource =
  | 'captured_at_booking'
  | 'legacy_profile_unverified'
  | 'legacy_unavailable'

export interface GuestContact {
  id?: string
  created_at?: string
  full_name?: string | null
  email?: string | null
  phone?: string | null
}

export interface ReservationContactSnapshot {
  guest_full_name: string | null
  guest_email: string | null
  guest_phone: string | null
  guest_contact_snapshot_source: ContactSnapshotSource
  guest: GuestContact | null
}

export interface ResolvedGuestContact {
  id: string
  created_at?: string
  full_name: string
  email: string
  phone: string
}

export type CapturedContactSnapshot = Pick<
  ReservationContactSnapshot,
  | 'guest_full_name'
  | 'guest_email'
  | 'guest_phone'
  | 'guest_contact_snapshot_source'
>

export function capturedContactSnapshot(contact: {
  full_name: string
  email: string
  phone: string
}): CapturedContactSnapshot {
  return {
    guest_full_name: contact.full_name,
    guest_email: contact.email,
    guest_phone: contact.phone,
    guest_contact_snapshot_source: 'captured_at_booking',
  }
}

export function reservationGuestContact(
  reservation: ReservationContactSnapshot,
): ResolvedGuestContact {
  const guestId = reservation.guest?.id
  if (!guestId) {
    throw new Error('Reservation is missing its related guest record.')
  }

  return {
    ...reservation.guest,
    id: guestId,
    full_name: reservation.guest_full_name ?? reservation.guest?.full_name ?? '',
    email: reservation.guest_email ?? reservation.guest?.email ?? '',
    phone: reservation.guest_phone ?? reservation.guest?.phone ?? '',
  }
}
