UPDATE public.settings
SET business = jsonb_set(
  COALESCE(business, '{}'::jsonb),
  '{phone}',
  to_jsonb('+63 968-8700748'::text),
  true
)
WHERE id = 1;
