import {
  guestFieldMessage,
  validateGuestFields,
  type GuestField,
  type GuestValidationOptions,
} from "../../supabase/functions/_shared/guestRules";

const GUEST_FIELD_ALIASES: Record<string, GuestField> = {
  full_name: "full_name",
  email: "email",
  phone: "phone",
  adults: "adults",
  children: "children",
  infants: "infants",
  pets: "pets",
  special_requests: "special_requests",
  arrival_datetime: "arrival_datetime",
  arrival_date: "arrival_date",
};

const FIELD_MESSAGES: Record<string, string> = {
  villa_id: "Please select a villa.",
  is_party: "Please choose a party booking option.",
  consent: "Please review and accept the required terms.",
  terms_accepted: "Please review and accept the required terms.",
  privacy_accepted: "Please review and accept the required terms.",
  reference_code: "Enter a valid reservation code.",
  id: "Enter a valid reservation.",
  reservation_id: "Enter a valid reservation.",
  checkout_datetime: "Please select a valid checkout time.",
};

const SERVER_ERROR_MESSAGES: Record<string, string> = {
  VALIDATION_ERROR: "Please check the highlighted fields.",
  DATE_UNAVAILABLE: "That date is no longer available. Please choose another.",
  NOT_FOUND: "We couldn't find a matching reservation. Check your details and try again.",
  UNAUTHORIZED: "Those details don't match a reservation. Please check and try again.",
  GUEST_CANCEL_NOT_ALLOWED: "This reservation can't be cancelled online. Please contact KRiB for help.",
};

export function guestValidationMessage(field: string): string {
  const guestField = GUEST_FIELD_ALIASES[field];
  if (guestField) return guestFieldMessage(guestField);
  return FIELD_MESSAGES[field] ?? "Please check this information and try again.";
}

export function presentGuestFieldErrors(
  errors: Record<string, string | undefined>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(errors)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([field]) => [field, guestValidationMessage(field)]),
  );
}

export function presentServerErrorMessage(
  code: string | undefined,
  fallback = "We couldn't complete your request. Please try again.",
): string {
  return (code && SERVER_ERROR_MESSAGES[code]) || fallback;
}

export function validateGuestFieldsForDisplay(
  values: Record<string, unknown>,
  options?: GuestValidationOptions,
): Record<string, string> {
  return presentGuestFieldErrors(validateGuestFields(values, options));
}

export function presentReservationCodeError(message: string | null): string | null {
  return message ? guestValidationMessage("reference_code") : null;
}
