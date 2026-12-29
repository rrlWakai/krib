export type GuestField =
  | 'full_name'
  | 'email'
  | 'phone'
  | 'adults'
  | 'children'
  | 'infants'
  | 'pets'
  | 'special_requests'
  | 'arrival_datetime'
  | 'arrival_date'

export type GuestFieldErrors = Partial<Record<GuestField, string>>

export interface GuestValidationOptions {
  requiredFields?: GuestField[]
  now?: number
}

const FIELD_MESSAGES: Record<GuestField, string> = {
  full_name: 'Enter a name with 2 to 100 letters, spaces, periods, apostrophes, or hyphens.',
  email: 'Enter a valid email address of 254 characters or fewer.',
  phone: 'Enter a valid phone number, such as 09123456789 or +639123456789.',
  adults: 'Adults must be a whole number of at least 1.',
  children: 'Children must be a whole number of 0 or more.',
  infants: 'Infants must be a whole number of 0 or more.',
  pets: 'Pets must be a whole number from 0 to 2.',
  special_requests: 'Special requests must be 1,000 characters or fewer.',
  arrival_datetime: 'Choose a valid arrival date and time in the future.',
  arrival_date: 'Choose a valid arrival date and time in the future.',
}

const NAME_PATTERN = /^[\p{L}\p{M} .'-]+$/u
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isPresent(input: Record<string, unknown>, field: GuestField): boolean {
  return Object.prototype.hasOwnProperty.call(input, field)
}

function validFutureArrival(value: unknown, now: number): boolean {
  if (typeof value !== 'string') return false
  const raw = value.trim()

  const isCalendarDateValid = (year: number, month: number, day: number) => {
    const date = new Date(0)
    date.setUTCHours(0, 0, 0, 0)
    date.setUTCFullYear(year, month - 1, day)
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    )
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [year, month, day] = raw.split('-').map(Number)
    if (!isCalendarDateValid(year, month, day)) return false

    // Manual arrivals are fixed at 2:00 PM Manila time (UTC+8).
    const arrival = new Date(0)
    arrival.setUTCFullYear(year, month - 1, day)
    arrival.setUTCHours(6, 0, 0, 0)
    return arrival.getTime() > now
  }

  const dateParts = raw.match(/^(\d{4})-(\d{2})-(\d{2})T/)
  if (!dateParts) return false
  if (!isCalendarDateValid(Number(dateParts[1]), Number(dateParts[2]), Number(dateParts[3]))) {
    return false
  }
  const arrival = Date.parse(raw)
  return Number.isFinite(arrival) && arrival > now
}

function validPhone(value: string): boolean {
  const normalized = value.replace(/[ \-()]/g, '')
  if (/^09\d{9}$/.test(normalized)) return true
  return /^\+\d{8,15}$/.test(normalized)
}

function isValidValue(
  field: GuestField,
  value: unknown,
  now: number,
): boolean {
  switch (field) {
    case 'full_name': {
      if (typeof value !== 'string') return false
      const name = value.trim()
      const length = Array.from(name).length
      return length >= 2 && length <= 100 && NAME_PATTERN.test(name)
    }
    case 'email': {
      if (typeof value !== 'string') return false
      const email = value.trim()
      return email.length <= 254 && EMAIL_PATTERN.test(email)
    }
    case 'phone':
      return typeof value === 'string' && validPhone(value.trim())
    case 'adults':
      return typeof value === 'number' && Number.isInteger(value) && value >= 1
    case 'children':
    case 'infants':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0
    case 'pets':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2
    case 'special_requests':
      return typeof value === 'string' && Array.from(value).length <= 1000
    case 'arrival_datetime':
    case 'arrival_date':
      return validFutureArrival(value, now)
  }
}

export function validateGuestFields(
  input: Record<string, unknown>,
  options: GuestValidationOptions = {},
): GuestFieldErrors {
  const errors: GuestFieldErrors = {}
  const now = options.now ?? Date.now()
  const required = new Set(options.requiredFields ?? [])

  const fields: GuestField[] = [
    'full_name',
    'email',
    'phone',
    'adults',
    'children',
    'infants',
    'pets',
    'special_requests',
    'arrival_datetime',
    'arrival_date',
  ]

  for (const field of fields) {
    if (!isPresent(input, field) && !required.has(field)) continue
    if (!isValidValue(field, input[field], now)) {
      errors[field] = FIELD_MESSAGES[field]
    }
  }

  return errors
}

export function normalizeGuestContact(input: {
  full_name: string
  email: string
  phone: string
}): { full_name: string; email: string; phone: string } {
  return {
    full_name: input.full_name.trim().normalize('NFC'),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim().replace(/[ \-()]/g, ''),
  }
}

export function guestFieldMessage(field: GuestField): string {
  return FIELD_MESSAGES[field]
}

export function normalizeReservationCode(value: string): string {
  return value.trim().toUpperCase()
}

export function validateReservationCode(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    !/^KRB-[A-Z0-9]{7}$/.test(normalizeReservationCode(value))
  ) {
    return 'Enter a valid reservation code, such as KRB-3F9A2B7.'
  }
  return null
}
