import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0'
import type { Database } from '../../../src/types/generated/database.ts'
import { createSecretKeyFetch, getDefaultSecretKey } from './secretKeys.ts'

export type AdminClient = SupabaseClient<Database>

let cachedClient: AdminClient | null = null

export function getAdminClient(): AdminClient {
  if (cachedClient) return cachedClient

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  if (!supabaseUrl) {
    throw new Error('Missing required environment variable: SUPABASE_URL')
  }

  const secretKey = getDefaultSecretKey()

  cachedClient = createClient<Database>(supabaseUrl, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      fetch: createSecretKeyFetch(secretKey),
    },
  })

  return cachedClient
}
