import { capturedContactSnapshot } from './contactSnapshots.ts'

Deno.test('new booking snapshots use the documented captured-at-booking source', () => {
  const snapshot = capturedContactSnapshot({
    full_name: 'Guest Example',
    email: 'guest@example.test',
    phone: '+639171234567',
  })

  if (
    snapshot.guest_contact_snapshot_source !== 'captured_at_booking' ||
    snapshot.guest_full_name !== 'Guest Example' ||
    snapshot.guest_email !== 'guest@example.test' ||
    snapshot.guest_phone !== '+639171234567'
  ) {
    throw new Error('Expected the new reservation to store its booking contact snapshot')
  }
})
