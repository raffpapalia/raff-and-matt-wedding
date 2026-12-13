'use client';

import { useMemo, useState } from 'react';
import type { BudgetItem, BudgetLineItem, BudgetLineQuantityMode, BudgetPayment, BudgetPricingMode } from '@/lib/supabase';
import { BUDGET_CATEGORIES } from '@/lib/sharedConstants';

// ── Derived-value helpers ──────────────────────────────────────────────────

// A single line's planned cost: unit price × its quantity (for per-head lines,
// `quantity` is the expected head count).
function linePlanned(line: BudgetLineItem): number {
  return line.unit_price * (line.quantity ?? 0);
}

// A line's live actual cost. Per-head lines recalculate against the confirmed
// attending count; fixed lines stay at their literal quantity.
function lineActual(line: BudgetLineItem, attendingCount: number): number {
  const qty = line.quantity_mode === 'per_head' ? attendingCount : (line.quantity ?? 0);
  return line.unit_price * qty;
}

// The un-floored cost of an item. With lines, it's the sum of the lines;
// otherwise it falls back to the item's own fixed/per-head pricing.
function baseCost(
  item: BudgetItem,
  lines: BudgetLineItem[],
  attendingCount: number,
  which: 'planned' | 'actual'
): number {
  if (lines.length > 0) {
    return lines.reduce((sum, l) => sum + (which === 'planned' ? linePlanned(l) : lineActual(l, attendingCount)), 0);
  }
  if (item.pricing_mode === 'per_head') {
    return (item.per_head_price ?? 0) * (which === 'planned' ? item.expected_heads ?? 0 : attendingCount);
  }
  return item.agreed_cost ?? item.estimated_cost ?? 0;
}

// Planned/actual apply the contractual minimum spend as a floor — if the lines
// (or per-head count) fall below it, you still pay the minimum.
function plannedCost(item: BudgetItem, lines: BudgetLineItem[]): number {
  return Math.max(baseCost(item, lines, 0, 'planned'), item.minimum_spend ?? 0);
}

function actualCost(item: BudgetItem, lines: BudgetLineItem[], attendingCount: number): number {
  return Math.max(baseCost(item, lines, attendingCount, 'actual'), item.minimum_spend ?? 0);
}

function paidTotal(payments: BudgetPayment[]): number {
  return payments.reduce((sum, p) => sum + (p.paid_date ? p.amount : 0), 0);
}

function isOverdue(p: BudgetPayment, today: string): boolean {
  return !p.paid_date && !!p.due_date && p.due_date < today;
}

function fmt(amount: number): string {
  const hasCents = Math.round(amount * 100) % 100 !== 0;
  return amount.toLocaleString('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  });
}

function fmtDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

type ItemStatus = 'estimate' | 'not_started' | 'partial' | 'overdue' | 'paid';

function itemStatus(item: BudgetItem, lines: BudgetLineItem[], payments: BudgetPayment[], attendingCount: number, today: string): ItemStatus {
  if (!item.is_booked) return 'estimate';
  const target = actualCost(item, lines, attendingCount);
  const paid = paidTotal(payments);
  if (payments.some(p => isOverdue(p, today))) return 'overdue';
  if (target > 0 && paid >= target) return 'paid';
  if (paid > 0) return 'partial';
  return 'not_started';
}

const STATUS_META: Record<ItemStatus, { label: string; className: string }> = {
  estimate: { label: 'Estimate', className: 'bg-admin-ink/5 text-admin-ink/50 border-admin-ink/10' },
  not_started: { label: 'Booked', className: 'bg-admin-violet/10 text-admin-violet border-admin-violet/20' },
  partial: { label: 'Deposit paid', className: 'bg-admin-warning-bg text-admin-warning border-admin-warning/20' },
  overdue: { label: 'Payment overdue', className: 'bg-admin-persimmon/10 text-admin-persimmon border-admin-persimmon/20' },
  paid: { label: 'Paid in full', className: 'bg-admin-green/10 text-admin-green border-admin-green/20' },
};

// ── Item form state ────────────────────────────────────────────────────────

interface ItemForm {
  supplier_name: string;
  category: string;
  description: string;
  pricing_mode: BudgetPricingMode;
  estimated_cost: string;
  agreed_cost: string;
  per_head_price: string;
  expected_heads: string;
  minimum_spend: string;
  contact_name: string;
  contact_phone: string;
  is_booked: boolean;
  notes: string;
}

const EMPTY_ITEM_FORM: ItemForm = {
  supplier_name: '',
  category: '',
  description: '',
  pricing_mode: 'fixed',
  estimated_cost: '',
  agreed_cost: '',
  per_head_price: '',
  expected_heads: '',
  minimum_spend: '',
  contact_name: '',
  contact_phone: '',
  is_booked: false,
  notes: '',
};

interface LineForm {
  label: string;
  quantity_mode: BudgetLineQuantityMode;
  unit_price: string;
  quantity: string;
}

const EMPTY_LINE_FORM: LineForm = { label: '', quantity_mode: 'fixed', unit_price: '', quantity: '' };

interface PaymentForm {
  label: string;
  amount: string;
  due_date: string;
  already_paid: boolean;
}

const EMPTY_PAYMENT_FORM: PaymentForm = { label: '', amount: '', due_date: '', already_paid: false };

type SortKey = 'supplier' | 'category' | 'planned' | 'actual' | 'paid' | 'remaining' | 'next_due' | 'status';

interface Props {
  initialItems: BudgetItem[];
  initialLines: BudgetLineItem[];
  initialPayments: BudgetPayment[];
  attendingCount: number;
  invitedCount: number;
}

export default function BudgetClient({
  initialItems,
  initialLines,
  initialPayments,
  attendingCount,
  invitedCount,
}: Props) {
  const [items, setItems] = useState<BudgetItem[]>(initialItems);
  const [lines, setLines] = useState<BudgetLineItem[]>(initialLines);
  const [payments, setPayments] = useState<BudgetPayment[]>(initialPayments);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemForm, setItemForm] = useState<ItemForm>(EMPTY_ITEM_FORM);
  const [paymentForm, setPaymentForm] = useState<PaymentForm>(EMPTY_PAYMENT_FORM);
  const [paymentFormItemId, setPaymentFormItemId] = useState<string | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  // Inline line-item editor: which item's "add line" form is open, and which
  // existing line (if any) is being edited.
  const [lineFormItemId, setLineFormItemId] = useState<string | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [lineForm, setLineForm] = useState<LineForm>(EMPTY_LINE_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const today = todayIso();

  const paymentsByItem = useMemo(() => {
    const map = new Map<string, BudgetPayment[]>();
    for (const p of payments) {
      const list = map.get(p.item_id) ?? [];
      list.push(p);
      map.set(p.item_id, list);
    }
    return map;
  }, [payments]);

  const linesByItem = useMemo(() => {
    const map = new Map<string, BudgetLineItem[]>();
    for (const l of lines) {
      const list = map.get(l.item_id) ?? [];
      list.push(l);
      map.set(l.item_id, list);
    }
    return map;
  }, [lines]);

  const linesFor = (itemId: string) => linesByItem.get(itemId) ?? [];

  // ── Totals ──
  const committed = items.reduce((sum, i) => sum + plannedCost(i, linesFor(i.id)), 0);
  const projected = items.reduce((sum, i) => sum + actualCost(i, linesFor(i.id), attendingCount), 0);
  const paid = paidTotal(payments);
  const leftToPay = Math.max(committed - paid, 0);
  const hasPerHead =
    items.some(i => i.pricing_mode === 'per_head' && linesFor(i.id).length === 0) ||
    lines.some(l => l.quantity_mode === 'per_head');

  const barBase = Math.max(committed, paid, 1);
  const paidPct = Math.min((paid / barBase) * 100, 100);
  const committedUnpaidPct = Math.min((leftToPay / barBase) * 100, 100 - paidPct);

  const upcoming = useMemo(
    () =>
      payments
        .filter(p => !p.paid_date && p.due_date)
        .sort((a, b) => (a.due_date! < b.due_date! ? -1 : 1))
        .slice(0, 5),
    [payments]
  );

  const nextDue = upcoming.find(p => !isOverdue(p, today));

  // Per-supplier derived values, computed once for the table + sorting.
  const STATUS_ORDER: Record<ItemStatus, number> = { overdue: 0, partial: 1, not_started: 2, estimate: 3, paid: 4 };

  const rows = useMemo(() => {
    const derived = items.map(item => {
      const itemLines = linesByItem.get(item.id) ?? [];
      const itemPayments = paymentsByItem.get(item.id) ?? [];
      const planned = plannedCost(item, itemLines);
      const actual = actualCost(item, itemLines, attendingCount);
      const itemPaid = paidTotal(itemPayments);
      const nextDueDate = itemPayments
        .filter(p => !p.paid_date && p.due_date)
        .reduce<string | null>((min, p) => (min === null || p.due_date! < min ? p.due_date : min), null);
      return {
        item,
        itemLines,
        itemPayments,
        planned,
        actual,
        itemPaid,
        remaining: Math.max(actual - itemPaid, 0),
        nextDueDate,
        status: itemStatus(item, itemLines, itemPayments, attendingCount, today),
      };
    });

    if (!sortKey) return derived;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...derived].sort((a, b) => {
      switch (sortKey) {
        case 'supplier':
          return dir * a.item.supplier_name.localeCompare(b.item.supplier_name);
        case 'category':
          return dir * a.item.category.localeCompare(b.item.category);
        case 'planned':
          return dir * (a.planned - b.planned);
        case 'actual':
          return dir * (a.actual - b.actual);
        case 'paid':
          return dir * (a.itemPaid - b.itemPaid);
        case 'remaining':
          return dir * (a.remaining - b.remaining);
        case 'next_due':
          // Undated always sinks, regardless of direction.
          if (a.nextDueDate === b.nextDueDate) return 0;
          if (a.nextDueDate === null) return 1;
          if (b.nextDueDate === null) return -1;
          return dir * a.nextDueDate.localeCompare(b.nextDueDate);
        case 'status':
          return dir * (STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
      }
    });
  }, [items, linesByItem, paymentsByItem, attendingCount, today, sortKey, sortDir]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      if (sortDir === 'asc') setSortDir('desc');
      else {
        // Third click returns to the natural (added) order.
        setSortKey(null);
        setSortDir('asc');
      }
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      map.set(item.category, (map.get(item.category) ?? 0) + plannedCost(item, linesFor(item.id)));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [items, lines]); // eslint-disable-line react-hooks/exhaustive-deps

  const itemName = (id: string) => items.find(i => i.id === id)?.supplier_name ?? '';

  // ── Item form handlers ──

  function setField<K extends keyof ItemForm>(key: K, value: ItemForm[K]) {
    setItemForm(prev => ({ ...prev, [key]: value }));
  }

  function openAddItem() {
    setEditingItemId(null);
    setItemForm({ ...EMPTY_ITEM_FORM, expected_heads: String(invitedCount || '') });
    setFormError(null);
    setItemFormOpen(true);
  }

  function openEditItem(item: BudgetItem) {
    setEditingItemId(item.id);
    setItemForm({
      supplier_name: item.supplier_name,
      category: item.category,
      description: item.description ?? '',
      pricing_mode: item.pricing_mode,
      estimated_cost: item.estimated_cost?.toString() ?? '',
      agreed_cost: item.agreed_cost?.toString() ?? '',
      per_head_price: item.per_head_price?.toString() ?? '',
      expected_heads: item.expected_heads?.toString() ?? '',
      minimum_spend: item.minimum_spend?.toString() ?? '',
      contact_name: item.contact_name ?? '',
      contact_phone: item.contact_phone ?? '',
      is_booked: item.is_booked,
      notes: item.notes ?? '',
    });
    setFormError(null);
    setItemFormOpen(true);
  }

  async function submitItem(e: React.FormEvent) {
    e.preventDefault();
    if (!itemForm.supplier_name.trim() || !itemForm.category.trim()) {
      setFormError('Supplier name and category are required.');
      return;
    }
    if (itemForm.pricing_mode === 'per_head' && !itemForm.per_head_price) {
      setFormError('Per-head pricing needs a price per head.');
      return;
    }

    setSaving(true);
    setFormError(null);

    const body = {
      supplier_name: itemForm.supplier_name.trim(),
      category: itemForm.category.trim(),
      description: itemForm.description.trim() || null,
      notes: itemForm.notes.trim() || null,
      pricing_mode: itemForm.pricing_mode,
      estimated_cost: itemForm.estimated_cost || null,
      agreed_cost: itemForm.agreed_cost || null,
      per_head_price: itemForm.per_head_price || null,
      expected_heads: itemForm.expected_heads || null,
      minimum_spend: itemForm.minimum_spend || null,
      contact_name: itemForm.contact_name.trim() || null,
      contact_phone: itemForm.contact_phone.trim() || null,
      is_booked: itemForm.is_booked,
    };

    const url = editingItemId ? `/admin/api/budget/items/${editingItemId}` : '/admin/api/budget/items';
    const res = await fetch(url, {
      method: editingItemId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setFormError(data.message || 'Failed to save. Please try again.');
      setSaving(false);
      return;
    }

    const saved: BudgetItem = await res.json();
    setItems(prev => (editingItemId ? prev.map(i => (i.id === editingItemId ? saved : i)) : [...prev, saved]));
    setSaving(false);
    setItemFormOpen(false);
  }

  async function deleteItem(id: string) {
    if (!confirm('Delete this supplier and its payment history? This cannot be undone.')) return;
    const res = await fetch(`/admin/api/budget/items/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setItems(prev => prev.filter(i => i.id !== id));
      setPayments(prev => prev.filter(p => p.item_id !== id));
      setLines(prev => prev.filter(l => l.item_id !== id));
      if (expandedId === id) setExpandedId(null);
    }
  }

  // ── Line-item handlers ──

  function openAddLine(itemId: string) {
    setEditingLineId(null);
    setLineForm(EMPTY_LINE_FORM);
    setLineFormItemId(itemId);
    setFormError(null);
  }

  function openEditLine(line: BudgetLineItem) {
    setEditingLineId(line.id);
    setLineForm({
      label: line.label,
      quantity_mode: line.quantity_mode,
      unit_price: line.unit_price?.toString() ?? '',
      quantity: line.quantity?.toString() ?? '',
    });
    setLineFormItemId(line.item_id);
    setFormError(null);
  }

  function closeLineForm() {
    setLineFormItemId(null);
    setEditingLineId(null);
    setFormError(null);
  }

  async function submitLine(e: React.FormEvent, itemId: string) {
    e.preventDefault();
    if (!lineForm.label.trim()) {
      setFormError('Line needs a label.');
      return;
    }

    setSaving(true);
    setFormError(null);

    const body = {
      item_id: itemId,
      label: lineForm.label.trim(),
      quantity_mode: lineForm.quantity_mode,
      unit_price: lineForm.unit_price || 0,
      quantity: lineForm.quantity || null,
    };

    const url = editingLineId ? `/admin/api/budget/lines/${editingLineId}` : '/admin/api/budget/lines';
    const res = await fetch(url, {
      method: editingLineId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    setSaving(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setFormError(data.message || 'Failed to save line. Please try again.');
      return;
    }

    const saved: BudgetLineItem = await res.json();
    setLines(prev => (editingLineId ? prev.map(l => (l.id === editingLineId ? saved : l)) : [...prev, saved]));
    closeLineForm();
  }

  async function deleteLine(id: string) {
    const res = await fetch(`/admin/api/budget/lines/${id}`, { method: 'DELETE' });
    if (res.ok) setLines(prev => prev.filter(l => l.id !== id));
  }

  // ── Payment handlers ──

  function openPaymentForm(itemId: string) {
    setPaymentFormItemId(itemId);
    setEditingPaymentId(null);
    setPaymentForm(EMPTY_PAYMENT_FORM);
  }

  function openEditPayment(payment: BudgetPayment) {
    setPaymentFormItemId(payment.item_id);
    setEditingPaymentId(payment.id);
    setPaymentForm({
      label: payment.label,
      amount: String(payment.amount),
      due_date: payment.due_date ?? '',
      already_paid: !!payment.paid_date,
    });
  }

  function closePaymentForm() {
    setPaymentFormItemId(null);
    setEditingPaymentId(null);
  }

  async function submitPayment(e: React.FormEvent, itemId: string) {
    e.preventDefault();
    if (!paymentForm.amount) return;

    setSaving(true);
    const editing = editingPaymentId ? payments.find(p => p.id === editingPaymentId) : null;
    const body = {
      ...(editing ? {} : { item_id: itemId }),
      label: paymentForm.label.trim(),
      amount: paymentForm.amount,
      due_date: paymentForm.due_date || null,
      // Keep an existing paid date when still ticked; stamp today when newly ticked.
      paid_date: paymentForm.already_paid ? (editing?.paid_date ?? todayIso()) : null,
    };
    const url = editingPaymentId ? `/admin/api/budget/payments/${editingPaymentId}` : '/admin/api/budget/payments';
    const res = await fetch(url, {
      method: editingPaymentId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    setSaving(false);

    if (res.ok) {
      const saved: BudgetPayment = await res.json();
      setPayments(prev =>
        editingPaymentId ? prev.map(p => (p.id === editingPaymentId ? saved : p)) : [...prev, saved]
      );
      closePaymentForm();
    }
  }

  async function setPaymentPaid(payment: BudgetPayment, paidDate: string | null) {
    setPayments(prev => prev.map(p => (p.id === payment.id ? { ...p, paid_date: paidDate } : p)));
    const res = await fetch(`/admin/api/budget/payments/${payment.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paid_date: paidDate }),
    });
    if (!res.ok) {
      setPayments(prev => prev.map(p => (p.id === payment.id ? { ...p, paid_date: payment.paid_date } : p)));
    }
  }

  async function deletePayment(id: string) {
    if (!confirm('Delete this payment?')) return;
    const res = await fetch(`/admin/api/budget/payments/${id}`, { method: 'DELETE' });
    if (res.ok) setPayments(prev => prev.filter(p => p.id !== id));
  }

  // Live preview numbers inside the item form
  const formPerHeadPlanned = (Number(itemForm.per_head_price) || 0) * (Number(itemForm.expected_heads) || 0);
  const formPerHeadActual = (Number(itemForm.per_head_price) || 0) * attendingCount;

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="rounded-3xl border border-admin-sand/20 bg-white p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Money</p>
            <h1 className="mt-2 text-3xl font-semibold text-admin-ink">Budget</h1>
            <p className="mt-2 text-sm text-admin-ink/60">
              Suppliers, payment schedules, and where the money is going.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a
              href="/admin/api/budget/export"
              className="rounded-full border border-admin-sand/40 bg-white px-4 py-2.5 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
            >
              Export CSV
            </a>
            <button
              type="button"
              onClick={openAddItem}
              className="rounded-full bg-admin-green px-5 py-2.5 text-sm font-semibold text-admin-bone transition hover:bg-admin-green/90"
            >
              + Add supplier
            </button>
          </div>
        </div>
      </div>

      {/* ── Summary cards ── */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Committed</p>
          <p className="mt-4 text-4xl font-semibold text-admin-ink">{fmt(committed)}</p>
          <p className="mt-2 text-sm text-admin-ink/70">
            {items.length} supplier{items.length === 1 ? '' : 's'} planned
          </p>
        </div>
        <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Projected</p>
          <p className="mt-4 text-4xl font-semibold text-admin-ink">{fmt(projected)}</p>
          <p className="mt-2 text-sm text-admin-ink/70">
            {hasPerHead
              ? `At ${attendingCount} confirmed RSVP${attendingCount === 1 ? '' : 's'} — updates live`
              : 'No per-head pricing yet'}
          </p>
        </div>
        <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Paid so far</p>
          <p className="mt-4 text-4xl font-semibold text-admin-ink">{fmt(paid)}</p>
          <p className="mt-2 text-sm text-admin-ink/70">
            {payments.filter(p => p.paid_date).length} payment{payments.filter(p => p.paid_date).length === 1 ? '' : 's'} logged
          </p>
        </div>
        <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Left to pay</p>
          <p className="mt-4 text-4xl font-semibold text-admin-ink">{fmt(leftToPay)}</p>
          <p className="mt-2 text-sm">
            {upcoming.some(p => isOverdue(p, today)) ? (
              <span className="text-admin-persimmon">Overdue payment needs attention</span>
            ) : nextDue ? (
              <span className="text-admin-warning">Next due {fmtDate(nextDue.due_date!)}</span>
            ) : (
              <span className="text-admin-ink/70">Nothing scheduled</span>
            )}
          </p>
        </div>
      </div>

      {/* ── Progress bar ── */}
      <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
        <div className="flex items-center justify-between text-sm text-admin-ink/70">
          <p>Payment progress</p>
          <p>
            {fmt(paid)} paid · {fmt(leftToPay)} committed &amp; unpaid
          </p>
        </div>
        <div className="mt-3 flex h-4 overflow-hidden rounded-full bg-admin-ink/10">
          <div className="h-full bg-admin-green transition-all" style={{ width: `${paidPct}%` }} />
          <div className="h-full bg-admin-warning/75 transition-all" style={{ width: `${committedUnpaidPct}%` }} />
        </div>
        <div className="mt-3 flex flex-wrap gap-5 text-xs text-admin-ink/70">
          <span><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-admin-green align-[-1px]" />Paid</span>
          <span><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-admin-warning/75 align-[-1px]" />Committed, not yet paid</span>
        </div>
      </div>

      {/* ── Suppliers table (full width) ── */}
      <div className="rounded-3xl border border-admin-sand/20 bg-white overflow-hidden">
          <div className="px-6 pt-6">
            <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Suppliers</p>
          </div>
          {items.length === 0 ? (
            <div className="px-8 py-16 text-center">
              <p className="text-admin-ink/60">No suppliers yet.</p>
              <p className="mt-1 text-sm text-admin-ink/50">Add your venue, caterer, photographer — anyone you&apos;re paying.</p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto px-4 pb-4 md:px-0 md:pb-0">
              {/* Mobile sort control — the table headers do this from md up */}
              <div className="mb-3 flex items-center gap-2 md:hidden">
                <label className="text-xs uppercase tracking-[0.15em] text-admin-ink/50">Sort</label>
                <select
                  value={sortKey ?? ''}
                  onChange={e => {
                    setSortKey((e.target.value || null) as SortKey | null);
                    setSortDir('asc');
                  }}
                  className="flex-1 rounded-xl border border-admin-sand/40 bg-white px-3 py-2 text-sm text-admin-ink outline-none"
                >
                  <option value="">Added order</option>
                  <option value="supplier">Supplier</option>
                  <option value="category">Category</option>
                  <option value="planned">Planned</option>
                  <option value="actual">Actual</option>
                  <option value="paid">Paid</option>
                  <option value="remaining">Remaining</option>
                  <option value="next_due">Next due</option>
                  <option value="status">Status</option>
                </select>
                {sortKey && (
                  <button
                    type="button"
                    onClick={() => setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))}
                    className="rounded-xl border border-admin-sand/40 bg-white px-3 py-2 text-sm text-admin-ink/70"
                    aria-label="Toggle sort direction"
                  >
                    {sortDir === 'asc' ? '▲' : '▼'}
                  </button>
                )}
              </div>
              {/* block on phones renders each row as a card; md:table restores the desktop table */}
              <table className="block w-full text-sm md:table">
                <thead className="hidden md:table-header-group">
                  <tr className="border-b border-admin-sand/25 text-left text-[11px] uppercase tracking-[0.18em] text-admin-ink/50">
                    <SortableTh label="Supplier" k="supplier" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} className="px-6" />
                    <SortableTh label="Category" k="category" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <SortableTh label="Planned" k="planned" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="right" />
                    <SortableTh label="Actual" k="actual" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="right" />
                    <SortableTh label="Paid" k="paid" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="right" />
                    <SortableTh label="Remaining" k="remaining" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} align="right" />
                    <SortableTh label="Next due" k="next_due" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <SortableTh label="Status" k="status" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                    <th className="px-3 py-3" />
                  </tr>
                </thead>
                <tbody className="block md:table-row-group">
                  {rows.map(({ item, itemLines, itemPayments, planned, actual, itemPaid, remaining, nextDueDate, status: rowStatus }) => {
                    const hasLines = itemLines.length > 0;
                    const status = STATUS_META[rowStatus];
                    const expanded = expandedId === item.id;
                    // "actual differs from planned" — true for per-head suppliers and any
                    // quote that contains per-head lines.
                    const scalesWithRsvp = hasLines
                      ? itemLines.some(l => l.quantity_mode === 'per_head')
                      : item.pricing_mode === 'per_head';
                    const belowMin =
                      item.minimum_spend != null && baseCost(item, itemLines, attendingCount, 'actual') < item.minimum_spend;

                    return (
                      <FragmentRow key={item.id}>
                        <tr
                          onClick={() => setExpandedId(expanded ? null : item.id)}
                          className={`block cursor-pointer border border-admin-sand/25 px-4 py-3 transition hover:bg-admin-bone/40 md:table-row md:border-x-0 md:border-t-0 md:border-b md:border-admin-sand/15 md:p-0 ${
                            expanded ? 'rounded-t-2xl border-b-0 md:border-b' : 'mb-3 rounded-2xl'
                          } md:mb-0 md:rounded-none`}
                        >
                          <td className="block p-0 md:table-cell md:px-6 md:py-4">
                            <div className="flex items-start justify-between gap-3 md:block">
                              <div className="min-w-0">
                                <p className="font-medium text-admin-ink">{item.supplier_name}</p>
                                {item.description && <p className="mt-0.5 text-xs text-admin-ink/55">{item.description}</p>}
                                <span className="mt-1.5 inline-block rounded-full bg-admin-ink/5 px-2.5 py-0.5 text-[10px] font-medium text-admin-ink/70 md:hidden">
                                  {item.category}
                                </span>
                              </div>
                              <span
                                className={`inline-block shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-medium md:hidden ${status.className}`}
                              >
                                {status.label}
                              </span>
                            </div>
                          </td>
                          <td className="hidden md:table-cell md:px-3 md:py-4">
                            <span className="inline-block rounded-full bg-admin-ink/5 px-3 py-1 text-xs font-medium text-admin-ink/70">
                              {item.category}
                            </span>
                          </td>
                          <td className="mt-3 inline-block w-1/2 pr-2 align-top tabular-nums md:mt-0 md:table-cell md:w-auto md:px-3 md:py-4 md:text-right">
                            <span className="block text-[10px] uppercase tracking-[0.12em] text-admin-ink/45 md:hidden">Planned</span>
                            <p className="text-admin-ink">{planned > 0 ? fmt(planned) : '—'}</p>
                            {hasLines ? (
                              <p className="mt-0.5 text-xs text-admin-ink/55">
                                {itemLines.length} line{itemLines.length === 1 ? '' : 's'}
                              </p>
                            ) : scalesWithRsvp && (
                              <p className="mt-0.5 text-xs text-admin-ink/55">
                                {fmt(item.per_head_price ?? 0)}/head × {item.expected_heads ?? 0} expected
                              </p>
                            )}
                            {belowMin && (
                              <p className="mt-0.5 text-xs text-admin-warning">min spend {fmt(item.minimum_spend ?? 0)}</p>
                            )}
                            {!item.is_booked && planned > 0 && <p className="mt-0.5 text-xs text-admin-ink/55">estimate</p>}
                          </td>
                          <td className="mt-3 inline-block w-1/2 align-top tabular-nums md:mt-0 md:table-cell md:w-auto md:px-3 md:py-4 md:text-right">
                            <span className="block text-[10px] uppercase tracking-[0.12em] text-admin-ink/45 md:hidden">Actual</span>
                            {scalesWithRsvp ? (
                              <>
                                <p className="text-admin-ink">{fmt(actual)}</p>
                                <p className="mt-0.5 text-xs text-admin-ink/55">× {attendingCount} confirmed</p>
                              </>
                            ) : (
                              <p className="text-admin-ink/45">{planned > 0 ? fmt(actual) : '—'}</p>
                            )}
                          </td>
                          <td className="mt-2 inline-block w-1/2 pr-2 align-top tabular-nums text-admin-ink md:mt-0 md:table-cell md:w-auto md:px-3 md:py-4 md:text-right">
                            <span className="block text-[10px] uppercase tracking-[0.12em] text-admin-ink/45 md:hidden">Paid</span>
                            {itemPaid > 0 ? fmt(itemPaid) : '—'}
                          </td>
                          <td className="mt-2 inline-block w-1/2 align-top tabular-nums md:mt-0 md:table-cell md:w-auto md:px-3 md:py-4 md:text-right">
                            <span className="block text-[10px] uppercase tracking-[0.12em] text-admin-ink/45 md:hidden">Remaining</span>
                            {remaining > 0 ? (
                              <span className={itemPaid > 0 ? 'text-admin-warning' : 'text-admin-ink/70'}>{fmt(remaining)}</span>
                            ) : (
                              <span className="text-admin-ink/40">—</span>
                            )}
                          </td>
                          <td className={`${nextDueDate ? 'mt-2 block' : 'hidden'} whitespace-nowrap p-0 md:mt-0 md:table-cell md:px-3 md:py-4`}>
                            {nextDueDate ? (
                              <>
                                <span className="mr-1.5 text-[10px] uppercase tracking-[0.12em] text-admin-ink/45 md:hidden">Next due</span>
                                <span className={nextDueDate < today ? 'font-medium text-admin-persimmon' : 'text-admin-ink/70'}>
                                  {fmtDate(nextDueDate)}
                                </span>
                              </>
                            ) : (
                              <span className="text-admin-ink/40">—</span>
                            )}
                          </td>
                          <td className="hidden md:table-cell md:px-3 md:py-4">
                            <span className={`inline-block whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium ${status.className}`}>
                              {status.label}
                            </span>
                          </td>
                          <td className="hidden text-right text-admin-ink/40 md:table-cell md:px-3 md:py-4">{expanded ? '▾' : '▸'}</td>
                        </tr>

                        {expanded && (
                          <tr className="mb-3 block rounded-b-2xl border border-t-0 border-admin-sand/25 bg-admin-bone/40 md:mb-0 md:table-row md:rounded-none md:border-x-0 md:border-b md:border-admin-sand/15">
                            <td colSpan={9} className="block px-4 py-4 md:table-cell md:px-6 md:py-5">
                              {/* Line items (quote breakdown) */}
                              {(hasLines || lineFormItemId === item.id) && (
                                <div className="mb-5">
                                  <div className="flex items-center justify-between">
                                    <p className="text-[11px] uppercase tracking-[0.18em] text-admin-ink/50">Quote breakdown</p>
                                    {scalesWithRsvp && (
                                      <p className="text-[11px] text-admin-ink/45">per-head lines × {attendingCount} confirmed</p>
                                    )}
                                  </div>
                                  <div className="mt-2 space-y-1.5">
                                    {itemLines.map(line => {
                                      const lp = linePlanned(line);
                                      const la = lineActual(line, attendingCount);
                                      const ph = line.quantity_mode === 'per_head';
                                      return (
                                        <div key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                                          <span className="min-w-0 flex-1 text-admin-ink/80">{line.label}</span>
                                          <span className="text-xs text-admin-ink/50">
                                            {fmt(line.unit_price)}{' '}
                                            {ph ? `/head × ${line.quantity ?? 0} exp` : `× ${line.quantity ?? 0}`}
                                          </span>
                                          <span className="w-24 text-right font-medium tabular-nums text-admin-ink">
                                            {ph && la !== lp ? (
                                              <>
                                                {fmt(la)}
                                                <span className="ml-1 text-xs font-normal text-admin-ink/45 line-through">{fmt(lp)}</span>
                                              </>
                                            ) : (
                                              fmt(lp)
                                            )}
                                          </span>
                                          <span className="flex gap-2">
                                            <button
                                              type="button"
                                              onClick={() => openEditLine(line)}
                                              className="rounded-full border border-admin-ink/10 px-2.5 py-0.5 text-xs text-admin-ink/55 transition hover:bg-admin-ink/5"
                                            >
                                              Edit
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => deleteLine(line.id)}
                                              className="rounded-full border border-admin-persimmon/20 px-2.5 py-0.5 text-xs text-admin-persimmon transition hover:bg-admin-persimmon/10"
                                            >
                                              Delete
                                            </button>
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>

                                  {hasLines && (
                                    <div className="mt-2 flex items-center justify-between border-t border-admin-sand/25 pt-2 text-sm">
                                      <span className="font-medium text-admin-ink/70">Quote subtotal</span>
                                      <span className="font-semibold tabular-nums text-admin-ink">
                                        {fmt(itemLines.reduce((s, l) => s + lineActual(l, attendingCount), 0))}
                                      </span>
                                    </div>
                                  )}

                                  {belowMin && (
                                    <p className="mt-2 rounded-xl bg-admin-warning-bg px-3 py-2 text-xs text-admin-warning">
                                      Below the {fmt(item.minimum_spend ?? 0)} minimum spend — you&apos;ll be charged the minimum.
                                    </p>
                                  )}

                                  {/* Add / edit line form */}
                                  {lineFormItemId === item.id ? (
                                    <form onSubmit={e => submitLine(e, item.id)} className="mt-3 flex flex-wrap items-end gap-3 rounded-2xl border border-admin-sand/30 bg-white p-3">
                                      <label className="block w-full sm:w-auto">
                                        <span className="mb-1 block text-[11px] uppercase tracking-[0.18em] text-admin-ink/50">Line</span>
                                        <input
                                          value={lineForm.label}
                                          onChange={e => setLineForm(prev => ({ ...prev, label: e.target.value }))}
                                          placeholder="e.g. 5-hour canapé package"
                                          className="w-full rounded-xl border border-admin-sand/40 bg-white px-3 py-2 text-sm text-admin-ink outline-none transition focus:border-admin-green sm:w-52"
                                        />
                                      </label>
                                      <div className="flex gap-1.5 pb-0.5">
                                        {(['fixed', 'per_head'] as const).map(mode => (
                                          <button
                                            key={mode}
                                            type="button"
                                            onClick={() => setLineForm(prev => ({ ...prev, quantity_mode: mode }))}
                                            className={`rounded-full px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] transition ${
                                              lineForm.quantity_mode === mode
                                                ? 'bg-admin-green text-admin-bone'
                                                : 'bg-admin-ink/5 text-admin-ink/50 hover:text-admin-ink'
                                            }`}
                                          >
                                            {mode === 'fixed' ? 'Fixed qty' : 'Per head'}
                                          </button>
                                        ))}
                                      </div>
                                      <label className="block">
                                        <span className="mb-1 block text-[11px] uppercase tracking-[0.18em] text-admin-ink/50">Unit price</span>
                                        <input
                                          value={lineForm.unit_price}
                                          onChange={e => setLineForm(prev => ({ ...prev, unit_price: e.target.value }))}
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          placeholder="0.00"
                                          className="w-24 rounded-xl border border-admin-sand/40 bg-white px-3 py-2 text-sm text-admin-ink outline-none transition focus:border-admin-green"
                                        />
                                      </label>
                                      <label className="block">
                                        <span className="mb-1 block text-[11px] uppercase tracking-[0.18em] text-admin-ink/50">
                                          {lineForm.quantity_mode === 'per_head' ? 'Exp. heads' : 'Quantity'}
                                        </span>
                                        <input
                                          value={lineForm.quantity}
                                          onChange={e => setLineForm(prev => ({ ...prev, quantity: e.target.value }))}
                                          type="number"
                                          min="0"
                                          step="1"
                                          placeholder={lineForm.quantity_mode === 'per_head' ? String(invitedCount) : '1'}
                                          className="w-24 rounded-xl border border-admin-sand/40 bg-white px-3 py-2 text-sm text-admin-ink outline-none transition focus:border-admin-green"
                                        />
                                      </label>
                                      <span className="pb-2 text-sm tabular-nums text-admin-ink/70">
                                        = <span className="font-semibold text-admin-ink">{fmt((Number(lineForm.unit_price) || 0) * (Number(lineForm.quantity) || 0))}</span>
                                      </span>
                                      <button
                                        type="submit"
                                        disabled={saving}
                                        className="rounded-full bg-admin-green px-4 py-2 text-xs font-semibold text-admin-bone transition hover:bg-admin-green/90 disabled:opacity-60"
                                      >
                                        {editingLineId ? 'Save' : 'Add'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={closeLineForm}
                                        className="rounded-full border border-admin-ink/10 px-4 py-2 text-xs text-admin-ink/60 transition hover:bg-admin-ink/5"
                                      >
                                        Cancel
                                      </button>
                                    </form>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openAddLine(item.id)}
                                      className="mt-3 text-sm font-semibold text-admin-green transition hover:text-admin-green/75"
                                    >
                                      + Add line
                                    </button>
                                  )}
                                  <div className="mt-5 border-t border-admin-sand/25" />
                                </div>
                              )}

                              {/* Payment schedule */}
                              {itemPayments.length === 0 && paymentFormItemId !== item.id && (
                                <p className="text-sm text-admin-ink/55">No payments logged yet.</p>
                              )}
                              <div className="space-y-2">
                                {itemPayments.map((p, i) => {
                                  const overdue = isOverdue(p, today);
                                  return (
                                    <div key={p.id} className="flex flex-wrap items-center gap-3 text-sm">
                                      <span
                                        className={`h-2 w-2 shrink-0 rounded-full ${
                                          p.paid_date ? 'bg-admin-green' : overdue ? 'bg-admin-persimmon' : 'bg-admin-ink/25'
                                        }`}
                                      />
                                      <span className="w-24 font-medium tabular-nums text-admin-ink">{fmt(p.amount)}</span>
                                      <span className="text-admin-ink/65">
                                        {p.label || `Payment ${i + 1}`}
                                        {p.paid_date
                                          ? ` — paid ${fmtDate(p.paid_date)}`
                                          : p.due_date
                                            ? ` — due ${fmtDate(p.due_date)}`
                                            : ''}
                                        {overdue && <span className="ml-2 font-medium text-admin-persimmon">overdue</span>}
                                      </span>
                                      <span className="ml-auto flex gap-2">
                                        {p.paid_date ? (
                                          <button
                                            type="button"
                                            onClick={() => setPaymentPaid(p, null)}
                                            className="rounded-full border border-admin-ink/10 px-3 py-1 text-xs text-admin-ink/60 transition hover:bg-admin-ink/5"
                                          >
                                            Undo paid
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => setPaymentPaid(p, todayIso())}
                                            className="rounded-full border border-admin-green/25 bg-admin-green/10 px-3 py-1 text-xs font-medium text-admin-green transition hover:bg-admin-green/20"
                                          >
                                            Mark paid
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => openEditPayment(p)}
                                          className="rounded-full border border-admin-ink/10 px-3 py-1 text-xs text-admin-ink/60 transition hover:bg-admin-ink/5"
                                        >
                                          Edit
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => deletePayment(p.id)}
                                          className="rounded-full border border-admin-persimmon/20 px-3 py-1 text-xs text-admin-persimmon transition hover:bg-admin-persimmon/10"
                                        >
                                          Delete
                                        </button>
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Add payment */}
                              {paymentFormItemId === item.id ? (
                                <form onSubmit={e => submitPayment(e, item.id)} className="mt-4 flex flex-wrap items-end gap-3">
                                  <label className="block w-full sm:w-auto">
                                    <span className="mb-1 block text-[11px] uppercase tracking-[0.18em] text-admin-ink/50">Label</span>
                                    <input
                                      value={paymentForm.label}
                                      onChange={e => setPaymentForm(prev => ({ ...prev, label: e.target.value }))}
                                      placeholder="e.g. Booking deposit"
                                      className="w-full rounded-xl border border-admin-sand/40 bg-white px-3 py-2 text-sm text-admin-ink outline-none transition focus:border-admin-green sm:w-44"
                                    />
                                  </label>
                                  <label className="block">
                                    <span className="mb-1 block text-[11px] uppercase tracking-[0.18em] text-admin-ink/50">Amount</span>
                                    <input
                                      value={paymentForm.amount}
                                      onChange={e => setPaymentForm(prev => ({ ...prev, amount: e.target.value }))}
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      required
                                      placeholder="0.00"
                                      className="w-28 rounded-xl border border-admin-sand/40 bg-white px-3 py-2 text-sm text-admin-ink outline-none transition focus:border-admin-green"
                                    />
                                  </label>
                                  <label className="block">
                                    <span className="mb-1 block text-[11px] uppercase tracking-[0.18em] text-admin-ink/50">Due date</span>
                                    <input
                                      value={paymentForm.due_date}
                                      onChange={e => setPaymentForm(prev => ({ ...prev, due_date: e.target.value }))}
                                      type="date"
                                      className="rounded-xl border border-admin-sand/40 bg-white px-3 py-2 text-sm text-admin-ink outline-none transition focus:border-admin-green"
                                    />
                                  </label>
                                  <label className="flex items-center gap-2 pb-2 text-sm text-admin-ink/70">
                                    <input
                                      type="checkbox"
                                      checked={paymentForm.already_paid}
                                      onChange={e => setPaymentForm(prev => ({ ...prev, already_paid: e.target.checked }))}
                                      className="h-4 w-4 accent-[#0F7A52]"
                                    />
                                    Already paid
                                  </label>
                                  <button
                                    type="submit"
                                    disabled={saving}
                                    className="rounded-full bg-admin-green px-4 py-2 text-xs font-semibold text-admin-bone transition hover:bg-admin-green/90 disabled:opacity-60"
                                  >
                                    {editingPaymentId ? 'Save' : 'Add'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={closePaymentForm}
                                    className="rounded-full border border-admin-ink/10 px-4 py-2 text-xs text-admin-ink/60 transition hover:bg-admin-ink/5"
                                  >
                                    Cancel
                                  </button>
                                </form>
                              ) : (
                                <div className="mt-4 flex flex-wrap gap-3">
                                  <button
                                    type="button"
                                    onClick={() => openPaymentForm(item.id)}
                                    className="text-sm font-semibold text-admin-green transition hover:text-admin-green/75"
                                  >
                                    + Add payment
                                  </button>
                                  {!hasLines && lineFormItemId !== item.id && (
                                    <button
                                      type="button"
                                      onClick={() => openAddLine(item.id)}
                                      className="text-sm font-semibold text-admin-green transition hover:text-admin-green/75"
                                    >
                                      + Break into line items
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEditItem(item)}
                                    className="text-sm text-admin-ink/60 transition hover:text-admin-ink"
                                  >
                                    Edit supplier
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteItem(item.id)}
                                    className="text-sm text-admin-persimmon/80 transition hover:text-admin-persimmon"
                                  >
                                    Delete supplier
                                  </button>
                                </div>
                              )}

                              {item.notes && (
                                <p className="mt-4 border-t border-admin-sand/20 pt-3 text-xs text-admin-ink/55">{item.notes}</p>
                              )}
                            </td>
                          </tr>
                        )}
                      </FragmentRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      {/* ── Insight panels ── */}
      <div className="grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Upcoming payments</p>
          {upcoming.length === 0 ? (
            <p className="mt-4 text-sm text-admin-ink/55">Nothing scheduled. Add due dates to payments to see them here.</p>
          ) : (
            <div className="mt-2 divide-y divide-admin-sand/15">
              {upcoming.map(p => {
                const overdue = isOverdue(p, today);
                return (
                  <div key={p.id} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <p className="text-sm font-medium text-admin-ink">{itemName(p.item_id)}</p>
                      {p.label && <p className="mt-0.5 text-xs text-admin-ink/55">{p.label}</p>}
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums text-admin-ink">{fmt(p.amount)}</p>
                      <p className={`mt-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] ${overdue ? 'text-admin-persimmon' : 'text-admin-warning'}`}>
                        {overdue ? 'Overdue' : `Due ${fmtDate(p.due_date!)}`}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
          <p className="text-sm uppercase tracking-[0.3em] text-admin-green">By category</p>
          {byCategory.length === 0 ? (
            <p className="mt-4 text-sm text-admin-ink/55">Totals appear as you add suppliers.</p>
          ) : (
            <div className="mt-2 divide-y divide-admin-sand/15">
              {byCategory.map(([category, total]) => {
                const share = committed > 0 ? (total / committed) * 100 : 0;
                return (
                  <div key={category} className="py-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium text-admin-ink">{category}</p>
                      <p className="text-sm font-semibold tabular-nums text-admin-ink">
                        {fmt(total)}
                        <span className="ml-2 text-xs font-normal text-admin-ink/45">{Math.round(share)}%</span>
                      </p>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-admin-ink/8">
                      <div className="h-full rounded-full bg-admin-green/70" style={{ width: `${share}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {hasPerHead && (
          <div className="rounded-3xl border border-admin-sand/20 bg-white p-6">
            <p className="text-sm uppercase tracking-[0.3em] text-admin-green">Per-head basis</p>
            <p className="mt-3 text-sm leading-relaxed text-admin-ink/70">
              <span className="font-semibold text-admin-ink">{attendingCount}</span> guest{attendingCount === 1 ? '' : 's'} confirmed attending ·{' '}
              <span className="font-semibold text-admin-ink">{invitedCount}</span> invited &amp; not declined.
              Per-head “Actual” updates automatically as RSVPs come in.
            </p>
            {projected !== committed && (
              <p className="mt-3 border-t border-admin-sand/20 pt-3 text-sm text-admin-ink/70">
                If every non-declined guest attends, per-head costs move the total from{' '}
                <span className="font-semibold text-admin-ink">{fmt(projected)}</span> towards{' '}
                <span className="font-semibold text-admin-ink">{fmt(committed)}</span>.
              </p>
            )}
          </div>
        )}
      </div>

      {/* ── Supplier modal ── */}
      {itemFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setItemFormOpen(false)} />
          <div className="relative w-full max-w-xl rounded-[2rem] border border-white/10 bg-admin-ink p-8 shadow-2xl shadow-black/60 max-h-[90vh] overflow-y-auto">
            <p className="text-sm uppercase tracking-[0.3em] text-admin-sand">
              {editingItemId ? 'Edit supplier' : 'New supplier'}
            </p>
            <h2 className="mt-2 mb-7 text-2xl font-semibold text-admin-bone">
              {editingItemId ? 'Update this supplier' : 'Add a supplier'}
            </h2>

            <form onSubmit={submitItem} className="space-y-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Supplier</span>
                  <input
                    value={itemForm.supplier_name}
                    onChange={e => setField('supplier_name', e.target.value)}
                    required
                    placeholder="e.g. QT Hotel Melbourne"
                    className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Category</span>
                  <input
                    value={itemForm.category}
                    onChange={e => setField('category', e.target.value)}
                    required
                    list="budget-categories"
                    placeholder="e.g. Catering"
                    className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                  />
                  <datalist id="budget-categories">
                    {BUDGET_CATEGORIES.map(c => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>
              </div>

              <label className="block">
                <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Description</span>
                <input
                  value={itemForm.description}
                  onChange={e => setField('description', e.target.value)}
                  placeholder="e.g. Venue, catering & beverage package"
                  className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                />
              </label>

              {/* Pricing mode */}
              <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <div className="flex gap-2">
                  {(['fixed', 'per_head'] as const).map(mode => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setField('pricing_mode', mode)}
                      className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.15em] transition ${
                        itemForm.pricing_mode === mode
                          ? 'bg-admin-green text-admin-bone'
                          : 'bg-white/5 text-admin-bone/50 hover:text-admin-bone'
                      }`}
                    >
                      {mode === 'fixed' ? 'Fixed price' : 'Per head'}
                    </button>
                  ))}
                </div>

                {itemForm.pricing_mode === 'fixed' ? (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Estimated cost</span>
                      <input
                        value={itemForm.estimated_cost}
                        onChange={e => setField('estimated_cost', e.target.value)}
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="If still quoting"
                        className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Agreed cost</span>
                      <input
                        value={itemForm.agreed_cost}
                        onChange={e => setField('agreed_cost', e.target.value)}
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Contracted amount"
                        className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                      />
                    </label>
                  </div>
                ) : (
                  <>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Price per head</span>
                        <input
                          value={itemForm.per_head_price}
                          onChange={e => setField('per_head_price', e.target.value)}
                          type="number"
                          min="0"
                          step="0.01"
                          required
                          placeholder="e.g. 135"
                          className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Expected guests</span>
                        <input
                          value={itemForm.expected_heads}
                          onChange={e => setField('expected_heads', e.target.value)}
                          type="number"
                          min="0"
                          step="1"
                          placeholder={String(invitedCount)}
                          className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                        />
                      </label>
                    </div>
                    <div className="mt-4 rounded-xl bg-black/20 px-4 py-3 text-sm text-admin-bone/70">
                      <p>
                        Planned: <span className="font-semibold text-admin-bone">{fmt(formPerHeadPlanned)}</span>
                        <span className="text-admin-bone/45"> ({itemForm.expected_heads || 0} expected)</span>
                      </p>
                      <p className="mt-1">
                        Actual today: <span className="font-semibold text-admin-bone">{fmt(formPerHeadActual)}</span>
                        <span className="text-admin-bone/45"> ({attendingCount} confirmed — updates with RSVPs)</span>
                      </p>
                    </div>
                  </>
                )}
                {editingItemId && linesFor(editingItemId).length > 0 && (
                  <p className="mt-4 text-xs text-admin-bone/45">
                    This supplier has line items — its total comes from those, so the pricing above is ignored.
                  </p>
                )}
              </div>

              <label className="block">
                <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Minimum spend (optional)</span>
                <input
                  value={itemForm.minimum_spend}
                  onChange={e => setField('minimum_spend', e.target.value)}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 20000 — venue package floor"
                  className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                />
                <span className="mt-1.5 block text-xs text-admin-bone/45">
                  If the total falls below this, the minimum is charged instead.
                </span>
              </label>

              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Contact name</span>
                  <input
                    value={itemForm.contact_name}
                    onChange={e => setField('contact_name', e.target.value)}
                    placeholder="e.g. Sarah — events manager"
                    className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Contact phone</span>
                  <input
                    value={itemForm.contact_phone}
                    onChange={e => setField('contact_phone', e.target.value)}
                    type="tel"
                    placeholder="e.g. 0412 345 678"
                    className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-5 py-4">
                <div>
                  <p className="text-sm text-admin-bone">Booked</p>
                  <p className="text-xs text-admin-bone/50">Unbooked suppliers count as estimates</p>
                </div>
                <button
                  type="button"
                  onClick={() => setField('is_booked', !itemForm.is_booked)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${itemForm.is_booked ? 'bg-admin-green' : 'bg-admin-bone/20'}`}
                  aria-label="Toggle booked"
                >
                  <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${itemForm.is_booked ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              <label className="block">
                <span className="mb-2 block text-xs uppercase tracking-[0.25em] text-admin-bone/60">Notes</span>
                <textarea
                  value={itemForm.notes}
                  onChange={e => setField('notes', e.target.value)}
                  rows={2}
                  placeholder="Contract details, contacts, reminders…"
                  className="w-full resize-none rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-admin-bone placeholder-admin-bone/30 outline-none transition focus:border-admin-green"
                />
              </label>

              {formError && (
                <div className="rounded-2xl bg-admin-persimmon/10 px-4 py-3 text-sm text-admin-persimmon">{formError}</div>
              )}

              <div className="flex gap-3 pt-1">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 rounded-3xl bg-admin-green px-5 py-3 text-sm font-semibold text-admin-bone transition hover:bg-admin-green/90 disabled:opacity-60"
                >
                  {saving ? 'Saving…' : editingItemId ? 'Update supplier' : 'Add supplier'}
                </button>
                <button
                  type="button"
                  onClick={() => setItemFormOpen(false)}
                  className="rounded-3xl border border-white/10 bg-white/5 px-5 py-3 text-sm text-admin-bone transition hover:bg-white/10"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

// React requires a single element per map iteration; a keyed fragment wrapper
// lets each supplier render its main row plus an optional expanded row.
function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

// Clickable column header: asc → desc → back to natural order.
function SortableTh({
  label,
  k,
  sortKey,
  sortDir,
  onSort,
  align = 'left',
  className = 'px-3',
}: {
  label: string;
  k: SortKey;
  sortKey: SortKey | null;
  sortDir: 'asc' | 'desc';
  onSort: (key: SortKey) => void;
  align?: 'left' | 'right';
  className?: string;
}) {
  const active = sortKey === k;
  return (
    <th className={`${className} py-3 font-medium ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 uppercase tracking-[0.18em] transition hover:text-admin-green ${
          active ? 'text-admin-green' : ''
        }`}
      >
        {label}
        <span className={`text-[9px] ${active ? '' : 'opacity-30'}`}>{active ? (sortDir === 'asc' ? '▲' : '▼') : '▲▼'}</span>
      </button>
    </th>
  );
}
