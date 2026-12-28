# Environment Configuration

## Variables

### Frontend (VITE_-prefixed)

| Variable | Required | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | Yes | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Yes | Supabase anonymous key (safe in browser) |
| `VITE_VAPID_PUBLIC_KEY` | No | Public VAPID key for browser push |
| `VITE_APP_TITLE` | No | Application title (default: "KRiB Beverly Place") |

### Supabase Edge Function secrets (never VITE_-prefixed)

| Variable | Required | Description |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Service role key, Edge Functions only |
| `SEMAPHORE_API_KEY` | Yes | Semaphore SMS API key, Edge Functions only |
| `SEMAPHORE_SENDER_NAME` | No | SMS sender name (default: "KRiB") |
| `VAPID_PRIVATE_KEY` | For push | Private VAPID key, Edge Functions only |

## Validation

### Frontend (`src/config/env.ts`)

Uses zod to validate `import.meta.env` at module load time. Missing or
invalid variables crash the app immediately with a clear error message
naming the missing key.

```typescript
const envSchema = z.object({
  VITE_SUPABASE_URL: z.string().url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(1),
  VITE_APP_TITLE: z.string().min(1).default('KRiB Beverly Place'),
})

export const env = envSchema.parse(import.meta.env)
```

### Server-side (Edge Functions)

Edge Functions read their runtime configuration from Deno environment
variables. Set private values as Supabase Edge Function secrets, not in the
frontend `.env` file:

```powershell
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY SEMAPHORE_API_KEY=YOUR_SEMAPHORE_API_KEY SEMAPHORE_SENDER_NAME=KRiB
```

Replace the placeholder values locally before running the command. Do not
paste real key values into source files, documentation, or chat. `VAPID_PRIVATE_KEY`
must also be configured as an Edge Function secret when push is enabled.

Remove `SUPABASE_SERVICE_ROLE_KEY` and `SEMAPHORE_API_KEY` from any existing
local `.env`. `SEMAPHORE_SENDER_NAME` is not a credential, but it is only read
by Edge Functions and should be configured there rather than in the frontend
environment.

### Environment Check

`npm run env:check` validates that frontend variables in `.env.example` are
present in `.env` or the environment. Run it locally when configuring the
frontend.

No GitHub Actions workflow currently uses these private credentials. Do not
add them as CI secrets unless a specific job requires them.

## Security

- Only browser-safe values belong in `VITE_` variables. The Supabase anon key
  and VAPID public key are designed to be public; service-role, Semaphore, and
  VAPID private keys are not.
- `.env.example` lists frontend variables only. Keep Edge Function secrets
  out of local frontend `.env` files.
- Never commit `.env`
