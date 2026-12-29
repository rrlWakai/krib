import { useRef, useState } from "react"
import { motion } from "framer-motion"
import { Search, Loader2, Mail, KeyRound } from "lucide-react"
import { cn } from "../../lib/cn"
import { validateReservationCode } from "../../../supabase/functions/_shared/guestRules"
import {
  presentGuestFieldErrors,
  presentReservationCodeError,
  validateGuestFieldsForDisplay,
} from "../../lib/guestValidationMessages"
import { ValidatedField } from "../ui/ValidatedField"

interface LookupFormProps {
  onFound: (reservation: { id: string; email: string }) =>
    Promise<Record<string, string> | void> | Record<string, string> | void
  onError: (message: string) => void
  onSearching: (searching: boolean) => void
  searching: boolean
}

export function LookupForm({ onFound, onError, onSearching, searching }: LookupFormProps) {
  const [code, setCode] = useState("")
  const [email, setEmail] = useState("")
  const [focused, setFocused] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const submitLockRef = useRef(false)

  function validateField(field: "reference_code" | "email", value: string) {
    const message = field === "reference_code"
      ? presentReservationCodeError(validateReservationCode(value))
      : validateGuestFieldsForDisplay({ email: value }, { requiredFields: ["email"] }).email
    setFieldErrors((previous) => {
      const next = { ...previous }
      if (message) next[field] = message
      else delete next[field]
      return next
    })
    return message
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onError("")

    const nextErrors: Record<string, string> = {}
    const codeError = presentReservationCodeError(validateReservationCode(code))
    const emailError = validateGuestFieldsForDisplay(
      { email },
      { requiredFields: ["email"] },
    ).email
    if (codeError) nextErrors.reference_code = codeError
    if (emailError) nextErrors.email = emailError
    setFieldErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      document.getElementById(Object.keys(nextErrors)[0])?.focus()
      return
    }
    if (submitLockRef.current) return
    submitLockRef.current = true
    onSearching(true)
    try {
      const serverErrors = await onFound({
        id: code.trim().toUpperCase(),
        email: email.trim().toLowerCase(),
      })
      if (serverErrors && Object.keys(serverErrors).length > 0) {
        const displayErrors = {
          ...presentGuestFieldErrors(serverErrors),
          ...(serverErrors.reference_code
            ? { reference_code: "Please enter a valid reservation code." }
            : {}),
        }
        setFieldErrors(displayErrors)
        document.getElementById(Object.keys(displayErrors)[0])?.focus()
      }
    } catch {
      onError("Unable to look up this reservation. Please try again.")
      onSearching(false)
    } finally {
      submitLockRef.current = false;
    }
  }

  return (
    <div className="max-w-lg mx-auto">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        {/* Card */}
        <div className="rounded-[24px] border border-outline-variant/60 bg-white p-8 max-md:p-6 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
          {/* Label */}
          <div className="flex items-center gap-3 mb-8">
            <span className="w-6 h-px bg-primary/40" />
            <span className="font-body text-label-caps text-on-surface-variant/60 uppercase tracking-[0.15em] text-[11px]">
              Find Your Reservation
            </span>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <ValidatedField
              id="reference_code"
              label="Reservation Code"
              error={fieldErrors.reference_code}
              labelClassName="font-body text-sm font-medium text-on-surface block mb-2"
              className="w-full pl-11 pr-4 py-4 bg-transparent font-body text-body-md text-on-surface placeholder:text-on-surface-variant/30 focus:outline-none tracking-wide"
              invalidClassName=""
            >
              {(fieldProps) => (
                <div className={cn(
                  "relative flex items-center rounded-xl border transition-all duration-200",
                  fieldErrors.reference_code
                    ? "border-red-500"
                    : focused === "code"
                      ? "border-primary ring-[3px] ring-primary/10"
                      : "border-outline-variant hover:border-outline",
                )}>
                  <KeyRound size={16} className="absolute left-4 text-on-surface-variant/40" />
                  <input
                    {...fieldProps}
                    type="text"
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value.toUpperCase())
                      if (fieldErrors.reference_code) {
                        validateField("reference_code", e.target.value)
                      }
                    }}
                    onFocus={() => setFocused("code")}
                    onBlur={() => {
                      setFocused(null)
                      validateField("reference_code", code)
                    }}
                    placeholder="KRB-XXXXXXXX"
                    autoComplete="off"
                    disabled={searching}
                  />
                </div>
              )}
            </ValidatedField>
            <p className="font-body text-xs text-on-surface-variant/50 mt-2.5 pl-1">
              Sent to your mobile number after you book (e.g. KRB-3F9A2B7).
            </p>

            <ValidatedField
              id="email"
              label="Email Address"
              error={fieldErrors.email}
              labelClassName="font-body text-sm font-medium text-on-surface block mb-2 mt-6"
              className="w-full pl-11 pr-4 py-4 bg-transparent font-body text-body-md text-on-surface placeholder:text-on-surface-variant/30 focus:outline-none"
              invalidClassName=""
            >
              {(fieldProps) => (
                <div className={cn(
                  "relative flex items-center rounded-xl border transition-all duration-200",
                  fieldErrors.email
                    ? "border-red-500"
                    : focused === "email"
                      ? "border-primary ring-[3px] ring-primary/10"
                      : "border-outline-variant hover:border-outline",
                )}>
                  <Mail size={16} className="absolute left-4 text-on-surface-variant/40" />
                  <input
                    {...fieldProps}
                    type="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (fieldErrors.email) validateField("email", e.target.value)
                    }}
                    onFocus={() => setFocused("email")}
                    onBlur={() => {
                      setFocused(null)
                      validateField("email", email)
                    }}
                    placeholder="you@example.com"
                    autoComplete="email"
                    disabled={searching}
                  />
                </div>
              )}
            </ValidatedField>
            <p className="font-body text-xs text-on-surface-variant/50 mt-2.5 pl-1">
              The email address you used when booking.
            </p>

            {/* Submit */}
            <button
              type="submit"
              disabled={searching}
              className={cn(
                "w-full flex items-center justify-center gap-2.5 px-8 py-4 mt-6 rounded-full",
                "bg-primary text-on-primary font-body text-label-caps uppercase tracking-[0.14em] text-[11px]",
                "shadow-[0_4px_16px_rgba(0,71,171,0.2)]",
                "hover:bg-primary-hover hover:shadow-[0_6px_24px_rgba(0,71,171,0.28)]",
                "transition-all duration-300 cursor-pointer",
                "disabled:opacity-50 disabled:cursor-not-allowed",
              )}
            >
              {searching ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Searching...
                </>
              ) : (
                <>
                  <Search size={14} />
                  Find Reservation
                </>
              )}
            </button>
          </form>

          {/* Trust signals */}
          <div className="mt-6 pt-5 border-t border-outline-variant/40">
            <p className="font-body text-xs text-on-surface-variant/50 text-center">
              Both your reservation code and email are required to view your booking.
            </p>
          </div>
        </div>

        {/* Trust signals */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4, duration: 0.5 }}
          className="mt-8 text-center space-y-2"
        >
          <p className="font-body text-xs text-on-surface-variant/40">
            No payment is required until your reservation is approved.
          </p>
          <p className="font-body text-xs text-on-surface-variant/40">
            We&apos;ll keep you updated every step of the way.
          </p>
        </motion.div>
      </motion.div>
    </div>
  )
}
