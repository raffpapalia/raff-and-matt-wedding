// Household "A note for you" photos travel from the admin forms as a JSON array
// of public URLs in a `personal_photo_urls` form field. This parses and tidies
// that field: strings only, http(s) only, blanks (an added-but-empty slot)
// dropped, duplicates removed, order kept, capped so a bad payload can't bloat
// the row.

export const MAX_PERSONAL_PHOTOS = 20;

export function parsePersonalPhotoUrls(value: FormDataEntryValue | null): string[] {
  if (typeof value !== 'string' || !value) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const item of parsed) {
    if (typeof item !== 'string') continue;
    const url = item.trim();
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
    if (urls.length === MAX_PERSONAL_PHOTOS) break;
  }
  return urls;
}
