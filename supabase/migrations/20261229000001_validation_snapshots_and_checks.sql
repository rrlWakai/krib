-- Validation constraints and per-reservation contact snapshots.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.reservations AS r
    LEFT JOIN public.guests AS g ON g.id = r.guest_id
    WHERE r.guest_id IS NULL OR g.id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Reservation-to-guest preflight failed; run supabase/diagnostics/validation_preflight.sql';
  END IF;
END;
$$;

ALTER TABLE public.reservations
  ADD COLUMN guest_full_name TEXT,
  ADD COLUMN guest_email TEXT,
  ADD COLUMN guest_phone TEXT,
  ADD COLUMN guest_contact_snapshot_source TEXT;

DO $$
BEGIN
  EXECUTE 'ALTER TABLE public.reservations DISABLE TRIGGER trg_reservations_updated_at';
  BEGIN
    UPDATE public.reservations AS r
    SET guest_full_name = CASE WHEN contact.contacts_valid THEN g.full_name END,
        guest_email = CASE WHEN contact.contacts_valid THEN g.email::text END,
        guest_phone = CASE WHEN contact.contacts_valid THEN g.phone END,
        guest_contact_snapshot_source = CASE
          WHEN contact.contacts_valid THEN 'legacy_profile_unverified'
          ELSE 'legacy_unavailable'
        END
    FROM public.guests AS g
    CROSS JOIN LATERAL (
      SELECT COALESCE(
        char_length(btrim(g.full_name)) BETWEEN 2 AND 100
        AND g.full_name = btrim(g.full_name)
        AND g.full_name ~ '^[[:alpha:] .''-]+$'
        AND char_length(btrim(g.email::text)) BETWEEN 1 AND 254
        AND g.email::text = btrim(g.email::text)
        AND g.email::text = lower(g.email::text)
        AND g.email::text ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        AND g.phone ~ '^(09[0-9]{9}|\+[0-9]{8,15})$',
        false
      ) AS contacts_valid
    ) AS contact
    WHERE g.id = r.guest_id;

    EXECUTE 'ALTER TABLE public.reservations ENABLE TRIGGER trg_reservations_updated_at';
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'ALTER TABLE public.reservations ENABLE TRIGGER trg_reservations_updated_at';
    RAISE;
  END;
END;
$$;

ALTER TABLE public.reservations
  ALTER COLUMN guest_contact_snapshot_source SET NOT NULL;

CREATE OR REPLACE FUNCTION public.jsonb_strings_within_limit(value JSONB, max_chars INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
STRICT
SET search_path = pg_catalog
AS $$
DECLARE
  allowed BOOLEAN;
BEGIN
  CASE jsonb_typeof(value)
    WHEN 'string' THEN
      RETURN char_length(value #>> '{}') <= max_chars;
    WHEN 'array' THEN
      SELECT COALESCE(bool_and(public.jsonb_strings_within_limit(item, max_chars)), true)
      INTO allowed
      FROM jsonb_array_elements(value) AS items(item);
      RETURN allowed;
    WHEN 'object' THEN
      SELECT COALESCE(bool_and(public.jsonb_strings_within_limit(item, max_chars)), true)
      INTO allowed
      FROM jsonb_each(value) AS entry(key, item);
      RETURN allowed;
    ELSE
      RETURN true;
  END CASE;
END;
$$;

ALTER TABLE public.guests
  ADD CONSTRAINT guests_full_name_format
    CHECK (
      char_length(btrim(full_name)) BETWEEN 2 AND 100
      AND full_name = btrim(full_name)
      AND full_name ~ '^[[:alpha:] .''-]+$'
    ) NOT VALID,
  ADD CONSTRAINT guests_email_format
    CHECK (
      char_length(btrim(email::text)) BETWEEN 1 AND 254
      AND email::text = btrim(email::text)
      AND email::text = lower(email::text)
      AND email::text ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    ) NOT VALID,
  ADD CONSTRAINT guests_phone_format
    CHECK (phone ~ '^(09[0-9]{9}|\+[0-9]{8,15})$') NOT VALID;

ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_guest_full_name_format
    CHECK (
      (
        guest_contact_snapshot_source = 'legacy_unavailable'
        AND guest_full_name IS NULL
        AND guest_email IS NULL
        AND guest_phone IS NULL
      )
      OR (
        guest_contact_snapshot_source IN ('captured_at_booking', 'legacy_profile_unverified')
        AND guest_full_name IS NOT NULL
        AND char_length(btrim(guest_full_name)) BETWEEN 2 AND 100
        AND guest_full_name = btrim(guest_full_name)
        AND guest_full_name ~ '^[[:alpha:] .''-]+$'
      )
    ) NOT VALID,
  ADD CONSTRAINT reservations_guest_email_format
    CHECK (
      (
        guest_contact_snapshot_source = 'legacy_unavailable'
        AND guest_full_name IS NULL
        AND guest_email IS NULL
        AND guest_phone IS NULL
      )
      OR (
        guest_contact_snapshot_source IN ('captured_at_booking', 'legacy_profile_unverified')
        AND guest_email IS NOT NULL
        AND char_length(btrim(guest_email)) BETWEEN 1 AND 254
        AND guest_email = btrim(guest_email)
        AND guest_email = lower(guest_email)
        AND guest_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      )
    ) NOT VALID,
  ADD CONSTRAINT reservations_guest_phone_format
    CHECK (
      (
        guest_contact_snapshot_source = 'legacy_unavailable'
        AND guest_full_name IS NULL
        AND guest_email IS NULL
        AND guest_phone IS NULL
      )
      OR (
        guest_contact_snapshot_source IN ('captured_at_booking', 'legacy_profile_unverified')
        AND guest_phone IS NOT NULL
        AND guest_phone ~ '^(09[0-9]{9}|\+[0-9]{8,15})$'
      )
    ) NOT VALID,
  ADD CONSTRAINT reservations_special_requests_length
    CHECK (char_length(special_requests) <= 1000) NOT VALID;

ALTER TABLE public.settings
  ADD CONSTRAINT settings_business_object_valid
    CHECK (
      jsonb_typeof(business) = 'object'
      AND public.jsonb_strings_within_limit(business, 1000)
    ) NOT VALID,
  ADD CONSTRAINT settings_business_name_valid
    CHECK (
      COALESCE(
        jsonb_typeof(business->'business_name') = 'string'
        AND char_length(btrim(business->>'business_name')) BETWEEN 2 AND 100,
        false
      )
    ) NOT VALID,
  ADD CONSTRAINT settings_business_email_valid
    CHECK (
      NOT (business ? 'email')
      OR (
        jsonb_typeof(business->'email') = 'string'
        AND (
          business->>'email' = ''
          OR (
            char_length(business->>'email') <= 254
            AND business->>'email' ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
          )
        )
      )
    ) NOT VALID,
  ADD CONSTRAINT settings_business_phone_valid
    CHECK (
      NOT (business ? 'phone')
      OR (
        jsonb_typeof(business->'phone') = 'string'
        AND (
          business->>'phone' = ''
          OR regexp_replace(business->>'phone', '[[:space:]()\-]', '', 'g')
            ~ '^(09[0-9]{9}|\+[0-9]{8,15})$'
        )
      )
    ) NOT VALID,
  ADD CONSTRAINT settings_party_fee_valid
    CHECK (
      CASE
        WHEN jsonb_typeof(business->'party_fee') = 'number'
          THEN (business->>'party_fee')::numeric BETWEEN 0 AND 1.7976931348623157e308
        ELSE false
      END
    ) NOT VALID,
  ADD CONSTRAINT settings_business_urls_valid
    CHECK (
      (
        NOT (business ? 'facebook')
        OR (
          jsonb_typeof(business->'facebook') = 'string'
          AND (business->>'facebook' = '' OR business->>'facebook' ~ '^https?://[^[:space:]/?#]+([/?#][^[:space:]]*)?$')
        )
      )
      AND (
        NOT (business ? 'instagram')
        OR (
          jsonb_typeof(business->'instagram') = 'string'
          AND (business->>'instagram' = '' OR business->>'instagram' ~ '^https?://[^[:space:]/?#]+([/?#][^[:space:]]*)?$')
        )
      )
      AND (
        NOT (business ? 'website')
        OR (
          jsonb_typeof(business->'website') = 'string'
          AND (business->>'website' = '' OR business->>'website' ~ '^https?://[^[:space:]/?#]+([/?#][^[:space:]]*)?$')
        )
      )
      AND (
        NOT (business ? 'map_url')
        OR (
          jsonb_typeof(business->'map_url') = 'string'
          AND (business->>'map_url' = '' OR business->>'map_url' ~ '^https?://[^[:space:]/?#]+([/?#][^[:space:]]*)?$')
        )
      )
    ) NOT VALID,
  ADD CONSTRAINT settings_sms_object_valid
    CHECK (
      jsonb_typeof(sms) = 'object'
      AND public.jsonb_strings_within_limit(sms, 500)
    ) NOT VALID,
  ADD CONSTRAINT settings_sms_sender_name_valid
    CHECK (
      COALESCE(
        jsonb_typeof(sms->'sender_name') = 'string'
        AND char_length(btrim(sms->>'sender_name')) BETWEEN 1 AND 11,
        false
      )
    ) NOT VALID,
  ADD CONSTRAINT settings_sms_owner_mobile_valid
    CHECK (
      NOT (sms ? 'owner_mobile')
      OR (
        jsonb_typeof(sms->'owner_mobile') = 'string'
        AND (
          sms->>'owner_mobile' = ''
          OR regexp_replace(sms->>'owner_mobile', '[[:space:]()\-]', '', 'g')
            ~ '^(09[0-9]{9}|\+[0-9]{8,15})$'
        )
      )
    ) NOT VALID,
  ADD CONSTRAINT settings_sms_enabled_valid
    CHECK (NOT (sms ? 'enabled') OR jsonb_typeof(sms->'enabled') = 'boolean') NOT VALID,
  ADD CONSTRAINT settings_legal_object_valid
    CHECK (
      jsonb_typeof(legal) = 'object'
      AND public.jsonb_strings_within_limit(legal, 50000)
    ) NOT VALID;

ALTER TABLE public.website_pages
  ADD CONSTRAINT website_pages_title_length
    CHECK (char_length(title) <= 200) NOT VALID,
  ADD CONSTRAINT website_pages_content_objects_valid
    CHECK (
      jsonb_typeof(draft_content) = 'object'
      AND jsonb_typeof(published_content) = 'object'
      AND public.jsonb_strings_within_limit(draft_content, 5000)
      AND public.jsonb_strings_within_limit(published_content, 5000)
    ) NOT VALID;

ALTER TABLE public.villa_marketing
  ADD CONSTRAINT villa_marketing_content_objects_valid
    CHECK (
      jsonb_typeof(draft_content) = 'object'
      AND jsonb_typeof(published_content) = 'object'
      AND public.jsonb_strings_within_limit(draft_content, 5000)
      AND public.jsonb_strings_within_limit(published_content, 5000)
    ) NOT VALID;

ALTER TABLE public.gallery_images
  ADD CONSTRAINT gallery_image_text_lengths
    CHECK (char_length(alt_text) <= 500 AND char_length(caption) <= 500) NOT VALID,
  ADD CONSTRAINT gallery_image_sort_order_nonnegative
    CHECK (sort_order >= 0) NOT VALID;

-- Replace the service-role-only manual booking RPC so every reservation
-- stores the contact details supplied for that specific booking.
DROP FUNCTION public.create_manual_reservation(
  UUID, UUID, TIMESTAMPTZ, TEXT, BOOLEAN, UUID,
  INTEGER, INTEGER, INTEGER, INTEGER, INTEGER
);

CREATE FUNCTION public.create_manual_reservation(
  p_villa_id UUID,
  p_guest_id UUID,
  p_arrival_datetime TIMESTAMPTZ,
  p_special_requests TEXT,
  p_is_party BOOLEAN,
  p_admin_user_id UUID,
  p_guest_count INTEGER,
  p_adults INTEGER,
  p_children INTEGER,
  p_infants INTEGER,
  p_pets INTEGER,
  p_guest_full_name TEXT,
  p_guest_email TEXT,
  p_guest_phone TEXT
)
RETURNS public.reservations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  created_reservation public.reservations;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE id = p_admin_user_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Active admin authorization required';
  END IF;

  IF p_adults IS NULL OR p_adults < 1 THEN
    RAISE EXCEPTION 'Invalid adult count';
  END IF;
  IF p_children IS NULL OR p_children < 0 THEN
    RAISE EXCEPTION 'Invalid child count';
  END IF;
  IF p_infants IS NULL OR p_infants < 0 THEN
    RAISE EXCEPTION 'Invalid infant count';
  END IF;
  IF p_pets IS NULL OR p_pets < 0 OR p_pets > 2 THEN
    RAISE EXCEPTION 'Invalid pet count';
  END IF;
  IF p_guest_count IS DISTINCT FROM (p_adults + p_children) OR p_guest_count < 1 THEN
    RAISE EXCEPTION 'Invalid guest count';
  END IF;
  IF p_guest_full_name IS NULL
     OR char_length(btrim(p_guest_full_name)) NOT BETWEEN 2 AND 100
     OR p_guest_full_name !~ '^[[:alpha:] .''-]+$' THEN
    RAISE EXCEPTION 'Invalid guest name';
  END IF;
  IF p_guest_email IS NULL
     OR char_length(p_guest_email) NOT BETWEEN 1 AND 254
     OR p_guest_email <> lower(p_guest_email)
     OR p_guest_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Invalid guest email';
  END IF;
  IF p_guest_phone IS NULL
     OR p_guest_phone !~ '^(09[0-9]{9}|\+[0-9]{8,15})$' THEN
    RAISE EXCEPTION 'Invalid guest phone';
  END IF;
  IF p_special_requests IS NOT NULL AND char_length(p_special_requests) > 1000 THEN
    RAISE EXCEPTION 'Invalid special requests';
  END IF;

  INSERT INTO public.reservations (
    villa_id,
    guest_id,
    guest_full_name,
    guest_email,
    guest_phone,
    guest_contact_snapshot_source,
    guest_count,
    arrival_datetime,
    checkout_datetime,
    special_requests,
    terms_accepted,
    privacy_accepted,
    is_party,
    status
  )
  VALUES (
    p_villa_id,
    p_guest_id,
    p_guest_full_name,
    p_guest_email,
    p_guest_phone,
    'captured_at_booking',
    p_guest_count,
    p_arrival_datetime,
    p_arrival_datetime + interval '21 hours',
    COALESCE(p_special_requests, ''),
    true,
    true,
    COALESCE(p_is_party, false),
    'pending'
  )
  RETURNING * INTO created_reservation;

  UPDATE public.reservations
  SET status = 'approved',
      approved_at = now(),
      approved_by = p_admin_user_id
  WHERE id = created_reservation.id
  RETURNING * INTO created_reservation;

  RETURN created_reservation;
END;
$$;

REVOKE ALL ON FUNCTION public.create_manual_reservation(
  UUID, UUID, TIMESTAMPTZ, TEXT, BOOLEAN, UUID,
  INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_manual_reservation(
  UUID, UUID, TIMESTAMPTZ, TEXT, BOOLEAN, UUID,
  INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT, TEXT
) TO service_role;

CREATE OR REPLACE FUNCTION public.compute_reservation_fees()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  v_slug TEXT;
  v_base_price NUMERIC;
  v_standard_capacity INTEGER;
  v_additional_guests INTEGER;
  v_additional_fee NUMERIC;
  v_party_fee NUMERIC;
BEGIN
  SELECT slug, base_price INTO v_slug, v_base_price
  FROM public.villas
  WHERE id = NEW.villa_id;

  IF v_slug IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.is_party THEN
    SELECT CASE
      WHEN jsonb_typeof(business->'party_fee') = 'number'
        THEN (business->>'party_fee')::numeric
      ELSE NULL
    END
    INTO v_party_fee
    FROM public.settings
    WHERE id = 1;

    IF NOT FOUND
       OR v_party_fee IS NULL
       OR v_party_fee < 0
       OR v_party_fee > 1.7976931348623157e308 THEN
      RAISE EXCEPTION 'Configured party fee is invalid'
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_party_fee := 0;
  END IF;

  IF v_slug = 'krib-1' THEN
    v_standard_capacity := 20;
    v_additional_guests := GREATEST(NEW.guest_count - v_standard_capacity, 0);

    IF NEW.is_party THEN
      v_additional_fee := 0;
    ELSE
      v_additional_fee := v_additional_guests * 200;
    END IF;
  ELSE
    v_additional_fee := 0;
  END IF;

  NEW.additional_guest_fee := v_additional_fee;
  NEW.party_fee := v_party_fee;
  NEW.total_amount := v_base_price + v_additional_fee + v_party_fee;

  RETURN NEW;
END;
$$;
