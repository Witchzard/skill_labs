import React, { useState } from 'react';
import { TertiaryLink } from './Button.tsx';

interface DirectoryListProps<T> {
  categoryLabel: string;
  items: T[];
  initialVisibleCount?: number;
  renderRow: (item: T, index: number) => React.ReactNode;
  emptyMessage?: string;
  headerAction?: React.ReactNode;
}

export function DirectoryList<T>({
  categoryLabel,
  items,
  initialVisibleCount = 5,
  renderRow,
  emptyMessage = 'No records available.',
  headerAction,
}: DirectoryListProps<T>) {
  const [expanded, setExpanded] = useState(false);
  const canExpand = items.length > initialVisibleCount;
  const visibleItems = expanded ? items : items.slice(0, initialVisibleCount);

  return (
    <div>
      <div className="flex items-center justify-between pb-3 border-b border-border-light">
        <h3 className="type-label text-ink-secondary">{categoryLabel}</h3>
        {headerAction}
      </div>

      {items.length === 0 ? (
        <p className="py-8 type-body-small text-ink-tertiary">{emptyMessage}</p>
      ) : (
        <div className="divide-y divide-border-light">
          {visibleItems.map((item, idx) => renderRow(item, idx))}
        </div>
      )}

      {canExpand && (
        <div className="pt-4">
          <TertiaryLink onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show less' : `Show all (${items.length})`}
          </TertiaryLink>
        </div>
      )}
    </div>
  );
}
