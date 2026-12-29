-- Read-only preflight for 20261229000001_validation_snapshots_and_checks.sql.
-- Run against the existing database before applying the migration.
-- Output is limited to rule identifiers and row IDs; it contains no contact PII.

WITH RECURSIVE
json_documents(rule, row_id, max_chars, document) AS (
  SELECT 'settings.business_object', id::text, 1000, business
  FROM public.settings
  UNION ALL
  SELECT 'settings.sms_object', id::text, 500, sms
  FROM public.settings
  UNION ALL
  SELECT 'settings.legal_object', id::text, 50000, legal
  FROM public.settings
  UNION ALL
  SELECT 'website_pages.content_objects', id::text, 5000, draft_content
  FROM public.website_pages
  UNION ALL
  SELECT 'website_pages.content_objects', id::text, 5000, published_content
  FROM public.website_pages
  UNION ALL
  SELECT 'villa_marketing.content_objects', id::text, 5000, draft_content
  FROM public.villa_marketing
  UNION ALL
  SELECT 'villa_marketing.content_objects', id::text, 5000, published_content
  FROM public.villa_marketing
),
json_values(rule, row_id, max_chars, value) AS (
  SELECT rule, row_id, max_chars, document
  FROM json_documents
  UNION ALL
  SELECT parent.rule, parent.row_id, parent.max_chars, child.value
  FROM json_values AS parent
  CROSS JOIN LATERAL (
    SELECT value
    FROM jsonb_each(
      CASE WHEN jsonb_typeof(parent.value) = 'object'
        THEN parent.value ELSE '{}'::jsonb END
    )
    UNION ALL
    SELECT value
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(parent.value) = 'array'
        THEN parent.value ELSE '[]'::jsonb END
    )
  ) AS child
  WHERE jsonb_typeof(parent.value) IN ('object', 'array')
),
violations(rule, row_id) AS (
  SELECT 'guests.full_name_format', id::text
  FROM public.guests
  WHERE (
    char_length(btrim(full_name)) BETWEEN 2 AND 100
    AND full_name = btrim(full_name)
    AND full_name ~ '^[[:alpha:] .''-]+$'
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'guests.email_format', id::text
  FROM public.guests
  WHERE (
    char_length(btrim(email::text)) BETWEEN 1 AND 254
    AND email::text = btrim(email::text)
    AND email::text = lower(email::text)
    AND email::text ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'guests.phone_format', id::text
  FROM public.guests
  WHERE (phone ~ '^(09[0-9]{9}|\+[0-9]{8,15})$') IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'reservations.guest_relationship_missing', r.id::text
  FROM public.reservations AS r
  LEFT JOIN public.guests AS g ON g.id = r.guest_id
  WHERE r.guest_id IS NULL OR g.id IS NULL
  UNION ALL
  SELECT 'reservations.legacy_snapshot_unavailable', r.id::text
  FROM public.reservations AS r
  JOIN public.guests AS g ON g.id = r.guest_id
  WHERE (
    char_length(btrim(g.full_name)) BETWEEN 2 AND 100
    AND g.full_name = btrim(g.full_name)
    AND g.full_name ~ '^[[:alpha:] .''-]+$'
    AND char_length(btrim(g.email::text)) BETWEEN 1 AND 254
    AND g.email::text = btrim(g.email::text)
    AND g.email::text = lower(g.email::text)
    AND g.email::text ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    AND g.phone ~ '^(09[0-9]{9}|\+[0-9]{8,15})$'
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'reservations.special_requests_length', id::text
  FROM public.reservations
  WHERE char_length(special_requests) > 1000
  UNION ALL
  SELECT 'settings.party_fee_config_missing', '1'
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.settings
    WHERE id = 1
      AND jsonb_typeof(business->'party_fee') = 'number'
      AND CASE
        WHEN jsonb_typeof(business->'party_fee') = 'number'
          THEN (business->>'party_fee')::numeric BETWEEN 0 AND 1.7976931348623157e308
        ELSE false
      END
  )
  UNION ALL
  SELECT 'settings.business_object', id::text
  FROM public.settings
  WHERE jsonb_typeof(business) IS DISTINCT FROM 'object'
  UNION ALL
  SELECT 'settings.business_name', id::text
  FROM public.settings
  WHERE COALESCE(
    jsonb_typeof(business->'business_name') = 'string'
    AND char_length(btrim(business->>'business_name')) BETWEEN 2 AND 100,
    false
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'settings.business_email', id::text
  FROM public.settings
  WHERE (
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
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'settings.business_phone', id::text
  FROM public.settings
  WHERE (
    NOT (business ? 'phone')
    OR (
      jsonb_typeof(business->'phone') = 'string'
      AND (
        business->>'phone' = ''
        OR regexp_replace(business->>'phone', '[[:space:]()\-]', '', 'g')
          ~ '^(09[0-9]{9}|\+[0-9]{8,15})$'
      )
    )
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'settings.party_fee', id::text
  FROM public.settings
  WHERE (
    CASE
      WHEN jsonb_typeof(business->'party_fee') = 'number'
        THEN (business->>'party_fee')::numeric BETWEEN 0 AND 1.7976931348623157e308
      ELSE false
    END
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'settings.business_urls', id::text
  FROM public.settings
  WHERE (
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
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'settings.sms_object', id::text
  FROM public.settings
  WHERE jsonb_typeof(sms) IS DISTINCT FROM 'object'
  UNION ALL
  SELECT 'settings.sms_sender_name', id::text
  FROM public.settings
  WHERE COALESCE(
    jsonb_typeof(sms->'sender_name') = 'string'
    AND char_length(btrim(sms->>'sender_name')) BETWEEN 1 AND 11,
    false
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'settings.sms_owner_mobile', id::text
  FROM public.settings
  WHERE (
    NOT (sms ? 'owner_mobile')
    OR (
      jsonb_typeof(sms->'owner_mobile') = 'string'
      AND (
        sms->>'owner_mobile' = ''
        OR regexp_replace(sms->>'owner_mobile', '[[:space:]()\-]', '', 'g')
          ~ '^(09[0-9]{9}|\+[0-9]{8,15})$'
      )
    )
  ) IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'settings.sms_enabled', id::text
  FROM public.settings
  WHERE (NOT (sms ? 'enabled') OR jsonb_typeof(sms->'enabled') = 'boolean')
    IS DISTINCT FROM TRUE
  UNION ALL
  SELECT 'settings.legal_object', id::text
  FROM public.settings
  WHERE jsonb_typeof(legal) IS DISTINCT FROM 'object'
  UNION ALL
  SELECT 'website_pages.title_length', id::text
  FROM public.website_pages
  WHERE char_length(title) > 200
  UNION ALL
  SELECT 'website_pages.content_objects', id::text
  FROM public.website_pages
  WHERE jsonb_typeof(draft_content) IS DISTINCT FROM 'object'
     OR jsonb_typeof(published_content) IS DISTINCT FROM 'object'
  UNION ALL
  SELECT 'villa_marketing.content_objects', id::text
  FROM public.villa_marketing
  WHERE jsonb_typeof(draft_content) IS DISTINCT FROM 'object'
     OR jsonb_typeof(published_content) IS DISTINCT FROM 'object'
  UNION ALL
  SELECT 'gallery_images.text_lengths', id::text
  FROM public.gallery_images
  WHERE char_length(alt_text) > 500 OR char_length(caption) > 500
  UNION ALL
  SELECT 'gallery_images.sort_order_nonnegative', id::text
  FROM public.gallery_images
  WHERE sort_order < 0
  UNION ALL
  SELECT DISTINCT rule || '.nested_string_length', row_id
  FROM json_values
  WHERE jsonb_typeof(value) = 'string'
    AND char_length(value #>> '{}') > max_chars
)
SELECT rule, row_id
FROM violations
ORDER BY rule, row_id;
