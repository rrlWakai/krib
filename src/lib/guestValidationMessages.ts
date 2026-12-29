import {
  validateGuestFields,
  type GuestValidationOptions,
} from "../../supabase/functions/_shared/guestRules";

export function presentGuestFieldErrors(
  errors: Record<string, string | undefined>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(errors)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([field, message]) => [field, message]),
  );
}

export function validateGuestFieldsForDisplay(
  values: Record<string, unknown>,
  options?: GuestValidationOptions,
): Record<string, string> {
  return presentGuestFieldErrors(validateGuestFields(values, options));
}

export function presentReservationCodeError(message: string | null): string | null {
  return message ? "Please enter a valid reservation code." : null;
}
