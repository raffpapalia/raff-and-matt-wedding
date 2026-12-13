-- Households can have several personal photos (shown as a carousel in "A note
-- for you" on the invitation), in display order. Replaces the single
-- personal_photo_url, which is copied across here and no longer read or
-- written by the app. It's left in place so the change is additive (safe while
-- the old code is still deployed); drop it in a later migration.

alter table households
  add column if not exists personal_photo_urls text[] not null default '{}';

update households
set personal_photo_urls = array[personal_photo_url]
where personal_photo_url is not null
  and personal_photo_url <> ''
  and personal_photo_urls = '{}';
