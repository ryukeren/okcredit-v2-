import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PaginationMeta } from '../types/wholesale';

export function PaginationControls({
  pagination,
  onPageChange,
}: {
  pagination: PaginationMeta;
  onPageChange: (page: number) => void;
}) {
  if (pagination.total <= pagination.limit && pagination.page === 1) {
    return null;
  }

  return (
    <div className="flex items-center justify-between gap-3 border-t border-border pt-4 mt-4 text-xs text-ink-secondary">
      <span>
        Page <strong className="text-ink">{pagination.page}</strong> of{' '}
        <strong className="text-ink">{pagination.totalPages}</strong> · {pagination.total} total
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
          className="saas-btn-secondary px-2.5 py-1.5 text-xs"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        <button
          type="button"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
          className="saas-btn-secondary px-2.5 py-1.5 text-xs"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
