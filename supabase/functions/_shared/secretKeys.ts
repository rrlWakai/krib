const SECRET_KEYS_ENV = 'SUPABASE_SECRET_KEYS'
const SECRET_KEY_PREFIX = 'sb_secret_'

export function parseDefaultSecretKey(rawValue: string | undefined): string {
  if (!rawValue) {
    throw new Error(
      `Missing required environment variable: ${SECRET_KEYS_ENV}`,
    )
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawValue)
  } catch {
    throw new Error(`${SECRET_KEYS_ENV} must contain a valid JSON object`)
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    !Object.prototype.hasOwnProperty.call(parsed, 'default')
  ) {
    throw new Error(`${SECRET_KEYS_ENV} must contain a default secret key`)
  }

  const defaultKey = (parsed as Record<string, unknown>).default
  if (
    typeof defaultKey !== 'string' ||
    !defaultKey.startsWith(SECRET_KEY_PREFIX) ||
    defaultKey.length === SECRET_KEY_PREFIX.length
  ) {
    throw new Error(
      `${SECRET_KEYS_ENV} contains an invalid default secret key`,
    )
  }

  return defaultKey
}

export function getDefaultSecretKey(): string {
  return parseDefaultSecretKey(Deno.env.get(SECRET_KEYS_ENV))
}

export function createSecretKeyHeaders(secretKey: string): Headers {
  return new Headers({ apikey: secretKey })
}

export function createSecretKeyFetch(
  secretKey: string,
  fetchImplementation: typeof fetch = globalThis.fetch.bind(globalThis),
): typeof fetch {
  return (input, init) => {
    const inheritedHeaders = input instanceof Request ? input.headers : undefined
    const headers = new Headers(init?.headers ?? inheritedHeaders)
    const authorization = headers.get('authorization')
    const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1].trim()

    if (bearer === secretKey) {
      headers.delete('authorization')
    }

    return fetchImplementation(input, { ...init, headers })
  }
}

export function isAuthorizedPushRequest(
  request: Request,
  secretKey: string,
  legacyServiceRoleKey?: string,
): boolean {
  const apiKey = request.headers.get('apikey')
  if (apiKey && constantTimeEquals(apiKey, secretKey)) return true

  if (!legacyServiceRoleKey) return false

  const authorization = request.headers.get('authorization')
  const legacyBearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1].trim()
  return legacyBearer !== undefined &&
    constantTimeEquals(legacyBearer, legacyServiceRoleKey)
}

function constantTimeEquals(left: string, right: string): boolean {
  const encoder = new TextEncoder()
  const leftBytes = encoder.encode(left)
  const rightBytes = encoder.encode(right)
  const length = Math.max(leftBytes.length, rightBytes.length)
  let difference = leftBytes.length ^ rightBytes.length

  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0)
  }

  return difference === 0
}
