import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0'
import {
  createSecretKeyFetch,
  createSecretKeyHeaders,
  isAuthorizedPushRequest,
  parseDefaultSecretKey,
} from './secretKeys.ts'

const TEST_SECRET_KEY = 'sb_secret_test-value-not-a-real-credential'
const TEST_USER_JWT = 'test-user-jwt'

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertThrows(action: () => unknown, message: string): void {
  let threw = false
  try {
    action()
  } catch {
    threw = true
  }
  assert(threw, message)
}

function response(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.test('parses the default key from a JSON dictionary', () => {
  const parsed = parseDefaultSecretKey(
    JSON.stringify({
      default: TEST_SECRET_KEY,
      notifications: 'sb_secret_other',
    }),
  )
  assert(parsed === TEST_SECRET_KEY, 'Expected the default secret key')
})

Deno.test('rejects missing, malformed, and invalid secret dictionaries', () => {
  for (
    const value of [
      undefined,
      '',
      '{',
      'null',
      '[]',
      '{}',
      JSON.stringify({ default: '' }),
      JSON.stringify({ default: 'legacy-jwt-key' }),
    ]
  ) {
    assertThrows(
      () => parseDefaultSecretKey(value),
      'Expected invalid secret configuration to be rejected',
    )
  }
})

Deno.test('PostgREST requests retain apikey and omit only the secret Bearer', async () => {
  const requests: Array<{ url: string; headers: Headers }> = []
  const testFetch: typeof fetch = async (input, init) => {
    requests.push({
      url: input instanceof Request ? input.url : String(input),
      headers: new Headers(init?.headers),
    })
    return response([])
  }
  const client = createClient(
    'https://unit-test.supabase.co',
    TEST_SECRET_KEY,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: createSecretKeyFetch(TEST_SECRET_KEY, testFetch) },
    },
  )

  const { error } = await client.from('reservations').select('id')
  assert(!error, 'Expected the mocked PostgREST query to succeed')
  assert(requests.length === 1, 'Expected one PostgREST request')
  assert(
    requests[0].url.includes('/rest/v1/reservations'),
    'Expected PostgREST URL',
  )
  assert(
    requests[0].headers.get('apikey') === TEST_SECRET_KEY,
    'Expected the secret to remain in apikey',
  )
  assert(
    requests[0].headers.get('authorization') === null,
    'Secret must not be sent as Authorization',
  )
})

Deno.test('Edge Function requests retain apikey and omit secret Bearer', async () => {
  const requests: Array<{ url: string; headers: Headers }> = []
  const testFetch: typeof fetch = async (input, init) => {
    requests.push({
      url: input instanceof Request ? input.url : String(input),
      headers: new Headers(init?.headers),
    })
    return response({ ok: true })
  }
  const client = createClient(
    'https://unit-test.supabase.co',
    TEST_SECRET_KEY,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: createSecretKeyFetch(TEST_SECRET_KEY, testFetch) },
    },
  )

  const { error } = await client.functions.invoke('internal-test', {
    body: { ok: true },
  })
  assert(!error, 'Expected the mocked function invocation to succeed')
  assert(requests.length === 1, 'Expected one Edge Function request')
  assert(
    requests[0].url.includes('/functions/v1/internal-test'),
    'Expected function URL',
  )
  assert(
    requests[0].headers.get('apikey') === TEST_SECRET_KEY,
    'Expected the secret to remain in apikey',
  )
  assert(
    requests[0].headers.get('authorization') === null,
    'Secret must not be sent as Authorization',
  )
})

Deno.test('preserves admin-user JWT and unrelated Authorization headers', async () => {
  const requests: Headers[] = []
  const testFetch: typeof fetch = async (_input, init) => {
    requests.push(new Headers(init?.headers))
    return response({
      id: 'test-user-id',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'admin@example.test',
      created_at: '2026-01-01T00:00:00.000Z',
    })
  }
  const client = createClient(
    'https://unit-test.supabase.co',
    TEST_SECRET_KEY,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: createSecretKeyFetch(TEST_SECRET_KEY, testFetch) },
    },
  )

  await client.auth.getUser(TEST_USER_JWT)
  assert(
    requests[0].get('authorization') === `Bearer ${TEST_USER_JWT}`,
    'Expected the explicit admin-user JWT to be preserved',
  )
  assert(
    requests[0].get('apikey') === TEST_SECRET_KEY,
    'Expected the secret apikey to remain on Auth requests',
  )

  const headers = createSecretKeyHeaders(TEST_SECRET_KEY)
  headers.set('Authorization', 'Bearer unrelated-token')
  const guard = createSecretKeyFetch(TEST_SECRET_KEY, testFetch)
  await guard('https://unit-test.supabase.co/rest/v1/test', { headers })
  assert(
    requests[1].get('authorization') === 'Bearer unrelated-token',
    'Expected unrelated Authorization to be preserved',
  )
})

Deno.test('push sender headers authenticate with apikey only', () => {
  const headers = createSecretKeyHeaders(TEST_SECRET_KEY)
  headers.set('Content-Type', 'application/json')
  const request = new Request(
    'https://unit-test.supabase.co/functions/v1/send_push_notifications',
    {
      method: 'POST',
      headers,
    },
  )

  assert(
    isAuthorizedPushRequest(request, TEST_SECRET_KEY),
    'Expected new-key auth',
  )
  assert(
    request.headers.get('authorization') === null,
    'Sender must not send Bearer',
  )
})

Deno.test('push receiver accepts the exact new key and temporary legacy credential only', () => {
  const newKeyRequest = new Request(
    'https://unit-test.supabase.co/functions/v1/send_push_notifications',
    { headers: { apikey: TEST_SECRET_KEY } },
  )
  assert(
    isAuthorizedPushRequest(newKeyRequest, TEST_SECRET_KEY),
    'Expected new apikey',
  )

  const legacyRequest = new Request(
    'https://unit-test.supabase.co/functions/v1/send_push_notifications',
    { headers: { Authorization: 'Bearer legacy-test-key' } },
  )
  assert(
    isAuthorizedPushRequest(legacyRequest, TEST_SECRET_KEY, 'legacy-test-key'),
    'Expected the temporary exact legacy fallback',
  )
  assert(
    !isAuthorizedPushRequest(legacyRequest, TEST_SECRET_KEY),
    'Legacy credentials must not work without the transition fallback',
  )

  const invalidRequest = new Request(
    'https://unit-test.supabase.co/functions/v1/send_push_notifications',
    {
      headers: {
        apikey: 'wrong-test-key',
        Authorization: 'Bearer wrong-test-key',
      },
    },
  )
  assert(
    !isAuthorizedPushRequest(
      invalidRequest,
      TEST_SECRET_KEY,
      'legacy-test-key',
    ),
    'Expected invalid credentials to be rejected',
  )
})
