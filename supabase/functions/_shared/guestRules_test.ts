import {
  normalizeGuestContact,
  validateGuestFields,
} from './guestRules.ts'

Deno.test('validates every required field and rejects wrong input types', () => {
  const errors = validateGuestFields(
    {
      full_name: 17,
      email: [],
      phone: 17,
      adults: '2',
      children: 0.5,
      infants: false,
      pets: '0',
      special_requests: 4,
      arrival_datetime: 5,
    },
    {
      requiredFields: [
        'full_name',
        'email',
        'phone',
        'adults',
        'children',
        'arrival_datetime',
      ],
    },
  )

  for (const field of [
    'full_name',
    'email',
    'phone',
    'adults',
    'children',
    'infants',
    'pets',
    'special_requests',
    'arrival_datetime',
  ]) {
    if (!errors[field as keyof typeof errors]) {
      throw new Error(`Expected a validation error for ${field}`)
    }
  }
})

Deno.test('accepts accented names and normalizes guest contact before storage', () => {
  const errors = validateGuestFields({
    full_name: 'Jose\u0301 Nu\u0301n\u0303ez',
    email: ' Guest@Example.com ',
    phone: '(0912) 345-6789',
  })

  if (Object.keys(errors).length > 0) {
    throw new Error(`Expected valid guest contact, received ${JSON.stringify(errors)}`)
  }

  const normalized = normalizeGuestContact({
    full_name: '  Jose\u0301 Nu\u0301n\u0303ez  ',
    email: ' Guest@Example.com ',
    phone: '(0912) 345-6789',
  })
  if (
    normalized.full_name !== 'José Núñez' ||
    normalized.email !== 'guest@example.com' ||
    normalized.phone !== '09123456789'
  ) {
    throw new Error(`Unexpected normalized contact: ${JSON.stringify(normalized)}`)
  }
})

Deno.test('rejects invalid phone formats and more than two pets', () => {
  const errors = validateGuestFields({
    phone: '123-abc',
    pets: 3,
  })

  if (!errors.phone || !errors.pets) {
    throw new Error('Expected phone and pet-count field errors')
  }
})

Deno.test('enforces name, email, and special-request length limits', () => {
  const errors = validateGuestFields({
    full_name: 'A'.repeat(101),
    email: `a@${'b'.repeat(250)}.com`,
    special_requests: 'x'.repeat(1001),
  })

  if (!errors.full_name || !errors.email || !errors.special_requests) {
    throw new Error('Expected length errors for name, email, and special requests')
  }
})

Deno.test('requires an actual future arrival date', () => {
  const now = Date.parse('2026-01-01T00:00:00Z')
  const future = validateGuestFields(
    { arrival_datetime: '2026-01-02T14:00:00+08:00' },
    { requiredFields: ['arrival_datetime'], now },
  )
  const past = validateGuestFields(
    { arrival_datetime: '2000-01-01T14:00:00+08:00' },
    { requiredFields: ['arrival_datetime'], now },
  )
  const malformed = validateGuestFields(
    { arrival_datetime: '2026-02-31T14:00:00+08:00' },
    { requiredFields: ['arrival_datetime'], now },
  )

  if (future.arrival_datetime || !past.arrival_datetime || !malformed.arrival_datetime) {
    throw new Error('Unexpected arrival date validation result')
  }
})
