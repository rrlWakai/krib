import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { createManualReservation } from "../../services/mutations";
import type { Reservation, Villa } from "../../types";
import { formatManilaDateKey } from "../../services/calendarTime";
import type { GuestField } from "../../../../supabase/functions/_shared/guestRules";
import {
  guestValidationMessage,
  presentGuestFieldErrors,
  presentServerErrorMessage,
  validateGuestFieldsForDisplay,
} from "../../../lib/guestValidationMessages";
import { ValidatedField } from "../../../components/ui/ValidatedField";

interface ManualBookingModalProps {
  open: boolean;
  arrivalDate: string;
  villas: Villa[];
  defaultVillaId?: string;
  onClose: () => void;
  onCreated: (reservation: Reservation) => void;
}

export default function ManualBookingModal({
  open,
  arrivalDate,
  villas,
  defaultVillaId,
  onClose,
  onCreated,
}: ManualBookingModalProps) {
  const [villaId, setVillaId] = useState(
    defaultVillaId ?? villas[0]?.slug ?? "",
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [adults, setAdults] = useState("1");
  const [children, setChildren] = useState("0");
  const [infants, setInfants] = useState("0");
  const [pets, setPets] = useState("0");
  const [isParty, setIsParty] = useState(false);
  const [specialRequests, setSpecialRequests] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submitLockRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setVillaId(defaultVillaId ?? villas[0]?.slug ?? "");
    setFullName("");
    setEmail("");
    setPhone("");
    setAdults("1");
    setChildren("0");
    setInfants("0");
    setPets("0");
    setIsParty(false);
    setSpecialRequests("");
    setError(null);
    setFieldErrors({});
    setSaving(false);
    submitLockRef.current = false;
  }, [open, defaultVillaId, villas]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, saving, onClose]);

  const dateLabel = useMemo(
    () =>
      formatManilaDateKey(arrivalDate, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
    [arrivalDate],
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current) return;
    const payload = {
      villa_id: villaId,
      arrival_date: arrivalDate,
      full_name: fullName,
      email,
      phone,
      adults: Number(adults),
      children: Number(children),
      infants: Number(infants),
      pets: Number(pets),
      is_party: isParty,
      special_requests: specialRequests,
    };
    const nextErrors: Record<string, string> = {
      ...validateGuestFieldsForDisplay(payload, {
        requiredFields: [
          "full_name",
          "email",
          "phone",
          "adults",
          "children",
          "arrival_date",
        ],
      }),
    };
    if (!villaId) nextErrors.villa_id = guestValidationMessage("villa_id");
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const firstField = Object.keys(nextErrors)[0];
      document.getElementById(
        firstField === "arrival_date" ? "manual-arrival-date" : firstField,
      )?.focus();
      return;
    }

    submitLockRef.current = true;
    setSaving(true);
    setError(null);

    let result: Awaited<ReturnType<typeof createManualReservation>>;
    try {
      result = await createManualReservation(payload);
    } catch {
      submitLockRef.current = false;
      setSaving(false);
      setError("We couldn't create the booking. Please try again.");
      return;
    }

    setSaving(false);
    if (result.error || !result.data) {
      submitLockRef.current = false;
      if (result.error?.fields) {
        const displayErrors = presentGuestFieldErrors(result.error.fields);
        setFieldErrors(displayErrors);
        const firstField = Object.keys(displayErrors)[0];
        document.getElementById(
          firstField === "arrival_date" ? "manual-arrival-date" : firstField,
        )?.focus();
        return;
      }
      setError(
        presentServerErrorMessage(
          result.error?.code,
          "We couldn't create the booking. Please try again.",
        ),
      );
      return;
    }
    onCreated(result.data);
  }

  function validateOnBlur(field: GuestField, value: unknown) {
    const message = validateGuestFieldsForDisplay(
      { [field]: value },
      { requiredFields: [field] },
    )[field];
    setFieldErrors((previous) => {
      const next = { ...previous };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }

  function clearFixedError(field: GuestField, value: unknown) {
    if (!fieldErrors[field]) return;
    const message = validateGuestFieldsForDisplay(
      { [field]: value },
      { requiredFields: [field] },
    )[field];
    setFieldErrors((previous) => {
      const next = { ...previous };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }

  if (!open) return null;

  const inputClass =
    "h-10 w-full rounded-md border border-[#ECECEC] bg-white px-3 font-body text-[13px] text-[#0A1F44] outline-none focus:border-[#0A1F44]";
  const labelClass =
    "mb-1 block font-body text-[11px] font-medium uppercase tracking-[0.06em] text-[#757575]";

  return (
    <>
      <div
        className="fixed inset-0 z-[60] bg-black/30"
        onClick={saving ? undefined : onClose}
      />
      <div className="fixed inset-0 z-[61] flex items-center justify-center overflow-y-auto p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-booking-title"
          className="my-8 w-full max-w-[520px] rounded-xl border border-[#ECECEC] bg-white shadow-xl"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-[#ECECEC] px-6 py-4">
            <div>
              <h2
                id="manual-booking-title"
                className="font-display text-[18px] font-medium text-[#0A1F44]"
              >
                Add Manual Booking
              </h2>
              <p
                id="manual-arrival-date"
                tabIndex={fieldErrors.arrival_date ? -1 : undefined}
                aria-invalid={fieldErrors.arrival_date ? true : undefined}
                aria-describedby={fieldErrors.arrival_date ? "manual-arrival-date-error" : undefined}
                className="mt-1 font-body text-[12px] text-[#757575]"
              >
                {dateLabel} · 2:00 PM (Fixed)
              </p>
              {fieldErrors.arrival_date && (
                <p id="manual-arrival-date-error" className="mt-1 font-body text-[11px] text-red-600">
                  {fieldErrors.arrival_date}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#757575] transition-colors hover:bg-[#f0f2f7] disabled:opacity-50"
              aria-label="Close manual booking"
            >
              <X size={16} />
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4 px-6 py-5">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-body text-[13px] text-red-600"
              >
                {error}
              </div>
            )}

            <ValidatedField
              id="villa_id"
              label="Villa"
              error={fieldErrors.villa_id}
              className={inputClass}
              labelClassName={labelClass}
            >
              {(fieldProps) => (
                <select
                  {...fieldProps}
                  value={villaId}
                  onChange={(event) => {
                    setVillaId(event.target.value);
                    setFieldErrors((previous) => {
                      const next = { ...previous };
                      delete next.villa_id;
                      return next;
                    });
                  }}
                  required
                >
                  {villas.map((villa) => (
                    <option key={villa.id} value={villa.slug}>
                      {villa.name}
                    </option>
                  ))}
                </select>
              )}
            </ValidatedField>

            <div className="grid gap-4 sm:grid-cols-2">
              <ValidatedField
                id="full_name"
                label="Guest name"
                error={fieldErrors.full_name}
                className={inputClass}
                labelClassName={labelClass}
              >
                {(fieldProps) => (
                  <input
                    {...fieldProps}
                    autoComplete="name"
                    value={fullName}
                    onChange={(event) => {
                      setFullName(event.target.value);
                      clearFixedError("full_name", event.target.value);
                    }}
                    onBlur={() => validateOnBlur("full_name", fullName)}
                    required
                  />
                )}
              </ValidatedField>
              <ValidatedField
                id="phone"
                label="Contact number"
                error={fieldErrors.phone}
                className={inputClass}
                labelClassName={labelClass}
              >
                {(fieldProps) => (
                  <input
                    {...fieldProps}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(event) => {
                      setPhone(event.target.value);
                      clearFixedError("phone", event.target.value);
                    }}
                    onBlur={() => validateOnBlur("phone", phone)}
                    required
                  />
                )}
              </ValidatedField>
            </div>

            <ValidatedField
              id="email"
              label="Guest email"
              error={fieldErrors.email}
              className={inputClass}
              labelClassName={labelClass}
            >
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearFixedError("email", event.target.value);
                  }}
                  onBlur={() => validateOnBlur("email", email)}
                  required
                />
              )}
            </ValidatedField>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {([
                { key: "adults", label: "Adults", value: adults, setter: setAdults, min: 1 },
                { key: "children", label: "Children", value: children, setter: setChildren, min: 0 },
                { key: "infants", label: "Infants", value: infants, setter: setInfants, min: 0 },
                { key: "pets", label: "Pets", value: pets, setter: setPets, min: 0 },
              ] as const).map((field) => (
                <ValidatedField
                  key={field.key}
                  id={field.key}
                  label={field.label}
                  error={fieldErrors[field.key]}
                  className={inputClass}
                  labelClassName={labelClass}
                >
                  {(fieldProps) => (
                    <input
                      {...fieldProps}
                      type="number"
                      inputMode="numeric"
                      min={field.min}
                      max={field.key === "pets" ? 2 : undefined}
                      value={field.value}
                      onChange={(event) => {
                        field.setter(event.target.value);
                        clearFixedError(
                          field.key,
                          event.target.value === ""
                            ? ""
                            : Number(event.target.value),
                        );
                      }}
                      onBlur={() =>
                        validateOnBlur(
                          field.key,
                          field.value === "" ? "" : Number(field.value),
                        )
                      }
                    />
                  )}
                </ValidatedField>
              ))}
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#ECECEC] px-3 py-3">
              <span>
                <span className="block font-body text-[13px] font-medium text-[#0A1F44]">
                  Party booking
                </span>
                <span className="block font-body text-[11px] text-[#757575]">
                  The party fee configured in Settings replaces additional guest fees.
                </span>
              </span>
              <input
                type="checkbox"
                checked={isParty}
                onChange={(event) => setIsParty(event.target.checked)}
                className="h-4 w-4 accent-[#0A1F44]"
              />
            </label>

            <ValidatedField
              id="special_requests"
              label="Notes"
              error={fieldErrors.special_requests}
              className="w-full resize-none rounded-md border border-[#ECECEC] px-3 py-2.5 font-body text-[13px] text-[#0A1F44] outline-none focus:border-[#0A1F44]"
              labelClassName={labelClass}
            >
              {(fieldProps) => (
                <textarea
                  {...fieldProps}
                  value={specialRequests}
                  maxLength={1000}
                  onChange={(event) => {
                    setSpecialRequests(event.target.value);
                    clearFixedError("special_requests", event.target.value);
                  }}
                  onBlur={() =>
                    validateOnBlur("special_requests", specialRequests)
                  }
                  rows={3}
                />
              )}
            </ValidatedField>

            <div className="flex justify-end gap-2 border-t border-[#ECECEC] pt-4">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="rounded-lg border border-[#ECECEC] px-4 py-2.5 font-body text-[13px] font-medium text-[#0A1F44] transition-colors hover:bg-[#f0f2f7] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#0A1F44] px-5 py-2.5 font-body text-[13px] font-medium text-white transition-colors hover:bg-[#142d5b] disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save Booking"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
