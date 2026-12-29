import { corsHeaders } from './cors.ts'
import type { AdminClient } from './adminClient.ts'
import type { Json } from '../../../src/types/generated/database.ts'

export async function getOrCreateGuestId(
  client: AdminClient,
  guest: { full_name: string; email: string; phone: string },
): Promise<{ id: string | null; error: { code?: string; message: string } | null }> {
  const { data, error } = await client
    .from('guests')
    .insert(guest)
    .select('id')
    .maybeSingle()

  if (!error && data) return { id: data.id, error: null }
  if (error?.code === '23505') {
    const { data: existing, error: lookupError } = await client
      .from('guests')
      .select('id')
      .eq('email', guest.email)
      .maybeSingle()
    if (lookupError) return { id: null, error: lookupError }
    if (existing) return { id: existing.id, error: null }
  }

  return {
    id: null,
    error: error ?? { message: 'Guest record could not be created.' },
  }
}

export function transitionConflict(message: string): Response {
  return new Response(
    JSON.stringify({ code: 'INVALID_TRANSITION', message }),
    { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  )
}

export function notFound(entity: string): Response {
  return new Response(
    JSON.stringify({ code: 'NOT_FOUND', message: `${entity} not found` }),
    { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  )
}

export function mapTransitionError(
  error: { code: string; message: string },
): Response | null {
  if (error.code === 'P0001') {
    return transitionConflict('The reservation status cannot be changed from its current state.')
  }
  if (error.code === 'PGRST116') {
    return notFound('Reservation')
  }
  return null
}

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

export function isUuid(value: string): boolean {
  return UUID_RE.test(value)
}

export async function writeAudit(
  client: AdminClient,
  actor: string,
  action: string,
  entity: string,
  entityId: string,
  metadata: Json = {},
): Promise<void> {
  await client.from('audit_logs').insert({
    actor,
    action,
    entity,
    entity_id: entityId,
    metadata,
  })
}
