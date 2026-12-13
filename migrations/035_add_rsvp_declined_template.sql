-- Adds the 'rsvp_declined' template (email + sms): sent on a household's first
-- RSVP to each guest who said no, so they no longer get the "You're coming!"
-- rsvp_confirmation. In a split household each guest gets the one matching their
-- own answer (app/api/rsvp/route.ts).
--
-- Starts switched OFF with draft wording: nothing is sent to decliners until the
-- wording is approved and the template is turned on from the Templates page.
INSERT INTO public.email_templates (key, phase, subject, body, trigger_type, is_active, channel)
VALUES
  (
    'rsvp_declined',
    'invitation',
    'Thanks for letting us know',
    E'Hi {{first_name}},\n\nThanks for letting us know. We''re sad you can''t make it, but we completely understand.\n\nWe''ll miss you on the night and we''ll raise a glass to you.\n\nWith love,\nMatt & Raff',
    'event',
    FALSE,
    'email'
  ),
  (
    'rsvp_declined',
    'invitation',
    NULL,
    'Hi {{first_name}}, thanks for letting us know. We''re sad you can''t make it, but we''ll raise a glass to you! With love, Matt & Raff',
    'event',
    FALSE,
    'sms'
  )
ON CONFLICT (key, channel) DO NOTHING;
