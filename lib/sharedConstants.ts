// Plain constants that browser (client) components need. They live here, not in
// lib/supabase.ts, because that module holds the service-role database client and
// is server-only. lib/supabase.ts re-exports these so server code can keep
// importing them from there.

export type SectionOrderItem = {
  id: string;
  label: string;
  order: number;
  visible_phases: string[];
};

export const DEFAULT_SECTION_ORDER: SectionOrderItem[] = [
  { id: 'the_day', label: 'The Day', order: 1, visible_phases: ['invitation', 'pre_wedding'] },
  { id: 'on_the_day', label: 'On the Day', order: 2, visible_phases: ['invitation'] },
  { id: 'dress_code', label: 'Dress Code', order: 3, visible_phases: ['invitation'] },
  { id: 'practicalities', label: 'The Practicalities', order: 4, visible_phases: ['invitation', 'pre_wedding'] },
  { id: 'faqs', label: 'FAQs', order: 5, visible_phases: ['invitation', 'pre_wedding'] },
];

export const REGISTRY_CATEGORIES = [
  'Eat & Drink',
  'Relax',
  'Explore',
  'Stay',
  'Experiences',
  'Home',
  'Other',
] as const;

export const BUDGET_CATEGORIES = [
  'Venue',
  'Catering',
  'Beverage',
  'Photography',
  'Videography',
  'Flowers',
  'Music',
  'Attire',
  'Beauty',
  'Ceremony',
  'Stationery',
  'Cake',
  'Decor',
  'Transport',
  'Accommodation',
  'Rings',
  'Honeymoon',
  'Other',
] as const;
