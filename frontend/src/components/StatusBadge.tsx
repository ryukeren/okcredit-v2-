const TONE_CLASSES: Record<string, string> = {
  ACTIVE: 'border-success/30 bg-success/10 text-success',
  DELIVERED: 'border-success/30 bg-success/10 text-success',
  PAID: 'border-success/30 bg-success/10 text-success',
  STOCK_ADDITION: 'border-success/30 bg-success/10 text-success',
  INITIAL_STOCK: 'border-success/30 bg-success/10 text-success',
  ORDER_CANCEL_RESTORE: 'border-success/30 bg-success/10 text-success',

  PENDING: 'border-warning/30 bg-warning/10 text-warning',
  SCHEDULED: 'border-warning/30 bg-warning/10 text-warning',
  PARTIALLY_PAID: 'border-warning/30 bg-warning/10 text-warning',
  LOW_STOCK: 'border-warning/30 bg-warning/10 text-warning',
  MANUAL_ADJUSTMENT: 'border-warning/30 bg-warning/10 text-warning',

  PROCESSING: 'border-accent/30 bg-accent/10 text-accent',
  DISPATCHED: 'border-accent/30 bg-accent/10 text-accent',
  IN_TRANSIT: 'border-accent/30 bg-accent/10 text-accent',
  PAYMENT_CREDIT: 'border-success/30 bg-success/10 text-success',
  CREDIT_NOTE: 'border-success/30 bg-success/10 text-success',
  OPENING_BALANCE: 'border-warning/30 bg-warning/10 text-warning',
  ORDER_DEBIT: 'border-accent/30 bg-accent/10 text-accent',
  DEBIT_ADJUSTMENT: 'border-danger/30 bg-danger/10 text-danger',
  REVERSAL: 'border-border-strong bg-surface-muted text-ink-secondary',
  ALLOCATED: 'border-success/30 bg-success/10 text-success',
  UNALLOCATED: 'border-warning/30 bg-warning/10 text-warning',
  PARTIALLY_ALLOCATED: 'border-accent/30 bg-accent/10 text-accent',
  REFUNDED: 'border-danger/30 bg-danger/10 text-danger',

  INACTIVE: 'border-border bg-surface-muted text-ink-muted',
  CANCELLED: 'border-border bg-surface-muted text-ink-muted',
  UNPAID: 'border-danger/30 bg-danger/10 text-danger',
  FAILED: 'border-danger/30 bg-danger/10 text-danger',
  STOCK_REDUCTION: 'border-danger/30 bg-danger/10 text-danger',
  ORDER_DEDUCTION: 'border-danger/30 bg-danger/10 text-danger',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const key = status.toUpperCase().replace(/\s+/g, '_');
  const cls = TONE_CLASSES[key] ?? 'border-border bg-surface-muted text-ink-secondary';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}
    >
      {label ?? status.replace(/_/g, ' ')}
    </span>
  );
}
