import type { ReactNode } from 'react';

/**
 * The global-vs-engagement override control (UX spec §6). Shows the inherited firm
 * default, an Override toggle, the overridden value editor when on, and a Reset link.
 * The altitude in effect is always visible — inheriting vs overridden.
 */
export function InheritableSetting({
  label,
  description,
  inheritedLabel,
  overridden,
  onToggle,
  onReset,
  disabled,
  children,
}: {
  label: string;
  description?: string;
  /** Human text of the inherited firm default (shown when not overridden). */
  inheritedLabel: ReactNode;
  overridden: boolean;
  onToggle: (next: boolean) => void;
  onReset: () => void;
  disabled?: boolean;
  /** The override editor (input/select) — rendered only when overridden. */
  children?: ReactNode;
}) {
  return (
    <div className="rc-inh">
      <div className="rc-inh__head">
        <div>
          <div className="rc-inh__label">{label}</div>
          {description && <div className="rc-inh__desc">{description}</div>}
        </div>
        <label className="rc-inh__toggle-wrap">
          <span className="rc-inh__toggle-txt">{overridden ? 'Overridden' : 'Firm default'}</span>
          <button
            type="button"
            className={`rc-toggle ${overridden ? 'rc-toggle--on' : ''}`}
            aria-pressed={overridden}
            aria-label={`override ${label}`}
            disabled={disabled}
            onClick={() => onToggle(!overridden)}
          >
            <span className="rc-toggle__knob" />
          </button>
        </label>
      </div>
      {overridden ? (
        <div className="rc-inh__body">
          {children}
          <button type="button" className="rc-inh__reset" onClick={onReset} disabled={disabled}>
            Reset to default
          </button>
        </div>
      ) : (
        <div className="rc-inh__inherited">
          Using firm default: <b>{inheritedLabel}</b>
        </div>
      )}
    </div>
  );
}
