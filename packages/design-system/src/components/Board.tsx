import type { ReactNode } from 'react';

export interface BoardColumn<T> {
  key: string;
  title: ReactNode;
  items: T[];
  /** Optional accent color (any CSS color / token) for the column count dot. */
  accent?: string;
}

/**
 * Kanban board (prototype `.board`): fixed-width columns with a titled header + count and
 * a stack of cards. Scrolls horizontally inside its own container. Card content and click
 * behaviour are supplied by the caller so the board stays domain-agnostic (findings triage,
 * task lanes, etc.).
 */
export function Board<T>({
  columns,
  getKey,
  renderCard,
  onCardClick,
  emptyColumn,
}: {
  columns: BoardColumn<T>[];
  getKey: (item: T) => string;
  renderCard: (item: T) => ReactNode;
  onCardClick?: (item: T) => void;
  emptyColumn?: ReactNode;
}) {
  return (
    <div className="rc-board">
      {columns.map((col) => (
        <div className="rc-board__col" key={col.key}>
          <div className="rc-board__head">
            <span className="rc-board__dot" style={{ background: col.accent ?? 'var(--muted)' }} />
            <span className="rc-board__title">{col.title}</span>
            <span className="rc-board__count">{col.items.length}</span>
          </div>
          <div className="rc-board__stack">
            {col.items.length === 0
              ? emptyColumn ?? null
              : col.items.map((item) => (
                  <div
                    key={getKey(item)}
                    className={
                      onCardClick ? 'rc-board__card rc-board__card--clickable' : 'rc-board__card'
                    }
                    onClick={onCardClick ? () => onCardClick(item) : undefined}
                  >
                    {renderCard(item)}
                  </div>
                ))}
          </div>
        </div>
      ))}
    </div>
  );
}
