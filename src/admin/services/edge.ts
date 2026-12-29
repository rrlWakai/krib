import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { getSupabaseClient } from '../../lib/supabase/client'
import { presentServerErrorMessage } from '../../lib/guestValidationMessages'

export interface AdminFunctionError {
  code: string
  message: string
  fields?: Record<string, string>
}

export async function invokeAdminFunction<T>(
  fn: string,
  body: Record<string, unknown>,
): Promise<{ data: T | null; error: AdminFunctionError | null }> {
  const supabase = getSupabaseClient()

  const { data, error } = await supabase.functions.invoke<T>(fn, { body })

  if (error) {
    if (error instanceof FunctionsHttpError) {
      const payload = (await error.context
        .json()
        .catch(() => null)) as {
          code?: string
          message?: string
          fields?: Record<string, string>
        } | null
      return {
        data: null,
        error: {
          code: payload?.code ?? 'REQUEST_FAILED',
          message: presentServerErrorMessage(payload?.code, 'Request failed. Please try again.'),
          ...(payload?.fields ? { fields: payload.fields } : {}),
        },
      }
    }
    if (error instanceof FunctionsFetchError) {
      return {
        data: null,
        error: { code: 'NETWORK', message: 'Network error. Please check your connection and try again.' },
      }
    }
    return {
      data: null,
      error: { code: 'UNKNOWN', message: 'Request failed. Please try again.' },
    }
  }

  return { data, error: null }
}
