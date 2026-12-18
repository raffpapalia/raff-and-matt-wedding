import 'server-only';
import { createClient } from '@supabase/supabase-js';

// Server-only. Every database read and write goes through the service-role
// client below, from server components, route handlers and server libs. The
// browser never talks to the database directly, so no Supabase key is shipped to
// it. The 'server-only' import makes the build fail if a client component ever
// imports this file; constants the browser needs live in ./sharedConstants.

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error('Missing Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)');
}

export const supabaseServer = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

import { DEFAULT_SECTION_ORDER, type SectionOrderItem } from './sharedConstants';
export { DEFAULT_SECTION_ORDER, type SectionOrderItem };
export { REGISTRY_CATEGORIES, BUDGET_CATEGORIES } from './sharedConstants';

// Type definitions for database tables
export type Household = {
  id: string;
  name: string;
  slug: string;
  short_code: string;
  // "A note for you" photos, in display order (migration 033). Empty = none.
  personal_photo_urls: string[];
  personal_message: string | null;
  thank_you_message: string | null;
  thank_you_photo_url: string | null;
  plus_one_allowance: number;
  link_open_count: number;
  link_first_opened_at: string | null;
  link_last_opened_at: string | null;
  created_at: string;
};

export type Guest = {
  id: string;
  household_id: string;
  first_name: string;
  last_name: string;
  is_child: boolean;
  dietary_requirement: 'none' | 'vegetarian' | 'vegan' | 'gluten_free' | 'dairy_free' | 'halal' | 'kosher' | 'nut_allergy' | 'shellfish_allergy' | 'other';
  dietary_other: string | null;
  rsvp_status: 'pending' | 'attending' | 'declined';
  // True for guests a household added themselves through the RSVP form
  // (migration 037). Only these can be removed by an RSVP.
  is_plus_one: boolean;
  email: string | null;
  mobile: string | null;
  comms_email: boolean;
  comms_sms: boolean;
  created_at: string;
};

export type PhaseName = 'save_the_date' | 'invitation' | 'pre_wedding' | 'thank_you';

export type Phase = {
  id: string;
  current_phase: PhaseName;
  activated_at: string;
};

export type QuestionType = 'text' | 'textarea' | 'yes_no' | 'dropdown' | 'song';

export type CustomQuestion = {
  id: string;
  question_text: string;
  question_type: QuestionType;
  options: string[] | null;
  target_tags: string[];
  display_order: number;
  is_active: boolean;
};

export type CustomAnswer = {
  id: string;
  guest_id: string;
  question_id: string;
  answer_text: string;
  created_at: string;
};

export type Communication = {
  id: string;
  household_id: string;
  guest_id: string | null;
  type: 'sms' | 'email';
  message: string;
  recipient_email: string | null;
  recipient_number: string | null;
  provider_message_id: string | null;
  error_message: string | null;
  sent_at: string;
  status: string;
  phase: PhaseName | null;
  created_at: string;
};

export type GuestTag = {
  id: string;
  household_id: string;
  tag: string;
};

export type Faq = {
  id: string;
  question: string;
  answer: string;
  display_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

// "Where to stay" page (see migration 031). map_x / map_y are in the stay map's
// own units: SVG viewBox "380 -40 560 480", QT at (600, 258).
export type NearbyHotel = {
  id: string;
  name: string;
  street: string;
  walk_minutes: number;
  price_tier: number;
  blurb: string;
  website_url: string | null;
  map_x: number;
  map_y: number;
  display_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

// Helper functions
export async function getHousehold(slug: string) {
  return supabaseServer
    .from('households')
    .select('*')
    .eq('slug', slug)
    .single();
}

export async function getHouseholdGuests(householdId: string) {
  return supabaseServer
    .from('guests')
    .select('*')
    .eq('household_id', householdId)
    .order('is_child', { ascending: true })
    .order('first_name', { ascending: true });
}

export async function getCurrentPhase() {
  return supabaseServer
    .from('phases')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(1)
    .single();
}

export async function getActiveCustomQuestions() {
  return supabaseServer
    .from('custom_questions')
    .select('*')
    .eq('is_active', true)
    .order('display_order', { ascending: true });
}

export async function getGuestAnswers(guestId: string) {
  return supabaseServer
    .from('custom_answers')
    .select('*')
    .eq('guest_id', guestId);
}

export async function getHouseholdTags(householdId: string) {
  return supabaseServer
    .from('guest_tags')
    .select('*')
    .eq('household_id', householdId);
}

export type ScheduleItem = {
  time: string;
  label: string;
  location?: string;
  description?: string;
};

export type Settings = {
  wedding_date: string;
  wedding_time: string;
  venue_name: string;
  location: string;
  couple_names: string;
  tagline: string;
  dress_code_heading: string;
  dress_code_description: string;
  rsvp_cutoff_date: string;
  dietary_options: string[];
  default_plus_one_allowance: number;
  accommodation_url: string;
  photos_upload_url: string;
  hashtag: string;
  wedding_photo_url: string;
  couple_photo_url: string;
  story_photo_url: string;
  band_photo_url: string;
  story_heading: string;
  story_body: string;
  band_quote: string;
  contact_email: string;
  ai_message_style_prompt: string;
  google_photos_url: string;
  wedding_schedule: ScheduleItem[];
  section_order: SectionOrderItem[];
  thank_you_attended_message: string;
  thank_you_not_attended_message: string;
  // ── Gift registry (see migration 021) ──
  // registry_enabled gates both /invite/[slug]/registry and the "Good to know"
  // Gifts tile; the rest drive the registry page's own copy and the manual PayID path.
  registry_enabled: boolean;
  registry_hero_eyebrow: string;
  registry_hero_heading: string;
  registry_hero_body: string;
  registry_closing_message: string;
  registry_payid: string;
  registry_payid_name: string;
  registry_payid_instructions: string;
  registry_bank_bsb: string;
  registry_bank_account_number: string;
  registry_bank_account_name: string;
  registry_hero_photo_url: string;
  registry_story_heading: string;
  registry_story_body: string;
  registry_travel_photos: string[];
  // ── "Where to stay" page (see migration 031) ──
  // stay_page_enabled turns /invite/[slug]/stay on for guests; accommodation_url
  // above stays as the fallback link on the "Where to sleep" card while it's off.
  stay_page_enabled: boolean;
  qt_booking_code: string;
  qt_booking_url: string;
  hotel_checkin: string;
  hotel_checkout: string;
  venue_street: string;
};

export const DEFAULT_SETTINGS: Settings = {
  wedding_date: '2027-07-10',
  wedding_time: '15:00',
  venue_name: 'QT Hotel Melbourne',
  location: '133 Russell St, Melbourne, Victoria, 3000',
  couple_names: 'Matt & Raff',
  tagline: "Cancel your plans. We've made better ones.",
  dress_code_heading: 'Elevated Cocktail',
  dress_code_description:
    "We'll be dressed up and we'd love you to be too. Think glamorous cocktail — dresses and suits. Black tie welcome if that's your vibe.",
  rsvp_cutoff_date: '2027-06-01',
  dietary_options: ['Vegetarian', 'Vegan', 'Gluten free', 'Dairy free', 'Other'],
  default_plus_one_allowance: 0,
  accommodation_url: '',
  photos_upload_url: '',
  hashtag: '#mattraff2027',
  wedding_photo_url: '',
  couple_photo_url: '',
  story_photo_url: '',
  band_photo_url: '',
  story_heading: 'Boy meets boy. Boy makes questionable dinner.',
  story_body: "A line or two in your own voice goes here — where you met, the date that shouldn't have worked but did.",
  band_quote: 'One afternoon that turns into a very good night.',
  contact_email: '',
  ai_message_style_prompt: '',
  google_photos_url: '',
  wedding_schedule: [
    { time: '3:00 PM', label: 'Arrive', location: 'QT Melbourne', description: 'Doors open — come say hello.' },
    { time: '3:30 PM', label: 'Ceremony', location: 'QT Melbourne', description: '' },
    { time: '4:00 PM', label: 'Cocktails & Canapés', location: 'QT Melbourne', description: '' },
    { time: '5:00 PM', label: 'Reception', location: 'QT Melbourne', description: '' },
  ],
  section_order: DEFAULT_SECTION_ORDER,
  thank_you_attended_message:
    'Thank you so much for celebrating with us. Your presence made our day truly special.',
  thank_you_not_attended_message:
    'We missed you on our special day. Thank you for your kind wishes — it meant the world to us.',
  registry_enabled: false,
  registry_hero_eyebrow: 'Our registry',
  registry_hero_heading: 'Give the gift of unforgettable memories',
  registry_hero_body:
    "Your presence is the gift — truly. But if you'd like to give something more, we've put together a few things that would mean a lot to us.",
  registry_closing_message:
    "Thank you. Your love and support mean the world to us, and we can't wait to celebrate with you.",
  registry_payid: '',
  registry_payid_name: '',
  registry_payid_instructions:
    'Please include the reference code above so we can match your gift to you.',
  registry_bank_bsb: '',
  registry_bank_account_number: '',
  registry_bank_account_name: '',
  registry_hero_photo_url: '',
  registry_story_heading: '',
  registry_story_body: '',
  registry_travel_photos: [],
  stay_page_enabled: false,
  qt_booking_code: 'EVENTQTME',
  qt_booking_url: '',
  hotel_checkin: 'From 3 PM',
  hotel_checkout: 'By 11 AM',
  venue_street: '133 Russell St',
};

// ── Budget tracking (admin-only; tables have no anon RLS policies) ──

export type BudgetPricingMode = 'fixed' | 'per_head';

export type BudgetItem = {
  id: string;
  supplier_name: string;
  category: string;
  description: string | null;
  notes: string | null;
  pricing_mode: BudgetPricingMode;
  estimated_cost: number | null;
  agreed_cost: number | null;
  per_head_price: number | null;
  expected_heads: number | null;
  minimum_spend: number | null;
  contact_name: string | null;
  contact_phone: string | null;
  is_booked: boolean;
  created_at: string;
  updated_at: string;
};

// A priced component of a quote. 'fixed' quantity is a literal count; 'per_head'
// quantity is the expected head count for planning, while the live actual
// recalculates from the confirmed-attending guest count.
export type BudgetLineQuantityMode = 'fixed' | 'per_head';

export type BudgetLineItem = {
  id: string;
  item_id: string;
  label: string;
  quantity_mode: BudgetLineQuantityMode;
  unit_price: number;
  quantity: number | null;
  sort_order: number;
  created_at: string;
};

export type BudgetPayment = {
  id: string;
  item_id: string;
  label: string;
  amount: number;
  due_date: string | null;
  paid_date: string | null;
  created_at: string;
};

// ── Day-of run sheet (admin-only tables; share page validates its token server-side) ──

export type RunsheetSection = {
  id: string;
  title: string;
  day_date: string | null;
  display_order: number;
  created_at: string;
};

export type RunsheetItem = {
  id: string;
  section_id: string;
  title: string;
  description: string | null;
  location: string | null;
  owner: string | null;
  start_time: string | null; // 'HH:MM:SS'
  end_time: string | null;
  vendor_ids: string[]; // budget_items ids, resolved app-side
  display_order: number;
  created_at: string;
  updated_at: string;
};

export type RunsheetSettings = {
  id: number;
  share_token: string | null;
  share_enabled: boolean;
  updated_at: string;
};

// ── Gift registry (admin-only tables; guest routes read via supabaseServer) ──

export type RegistryFund = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  image_url: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type RegistryItem = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  category: string;
  image_url: string | null;
  // null = unlimited. Any non-null value is a hard cap the webhook enforces
  // before incrementing quantity_claimed.
  quantity_available: number | null;
  quantity_claimed: number;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type RegistryPaymentMethod = 'stripe' | 'payid_manual';

// 'pending'        — Stripe session created, guest hasn't paid (or hasn't finished)
// 'confirmed'      — Stripe payment succeeded (sync or async)
// 'manual_pending' — guest chose PayID, transfer not yet seen
// 'manual_received'— admin ticked "Mark as received"
// 'expired'        — Stripe async payment failed
// 'abandoned'      — card checkout never paid: Stripe's page expired or the
//                    guest moved on ("Not completed" in admin). See
//                    lib/registry/unfinished.ts and migration 040.
export type RegistryOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'manual_pending'
  | 'manual_received'
  | 'expired'
  | 'abandoned';

export type RegistryOrder = {
  id: string;
  submitting_household_id: string | null;
  payment_method: RegistryPaymentMethod;
  stripe_checkout_session_id: string | null;
  reference_code: string | null;
  status: RegistryOrderStatus;
  total_amount: number;
  message: string | null;
  created_at: string;
  confirmed_at: string | null;
  superseded_at: string | null;
};

export type RegistryOrderItem = {
  id: string;
  order_id: string;
  fund_id: string | null;
  item_id: string | null;
  amount: number;
};

export type RegistryOrderBeneficiary = {
  id: string;
  order_id: string;
  household_id: string | null;
  guest_name_freetext: string | null;
};

export async function getSettings(): Promise<Settings> {
  // settings has no anon-SELECT RLS policy — the anon client silently returns
  // zero rows (no error), so this must use the service-role client.
  const { data, error } = await supabaseServer.from('settings').select('key, value');
  if (error) {
    console.error('[getSettings] Failed to fetch settings, falling back to DEFAULT_SETTINGS:', error.message);
    return DEFAULT_SETTINGS;
  }
  if (!data || data.length === 0) {
    console.warn('[getSettings] Settings table returned no rows, falling back to DEFAULT_SETTINGS');
    return DEFAULT_SETTINGS;
  }
  const map = Object.fromEntries(data.map((row: { key: string; value: unknown }) => [row.key, row.value]));
  return { ...DEFAULT_SETTINGS, ...map } as Settings;
}
