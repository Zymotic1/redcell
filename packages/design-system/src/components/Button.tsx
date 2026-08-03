import type { ButtonHTMLAttributes } from 'react';

type Variant = 'default' | 'primary' | 'danger';

export function Button({
  variant = 'default',
  size,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' }) {
  const cls = [
    'rc-btn',
    variant === 'primary' ? 'rc-btn--primary' : '',
    variant === 'danger' ? 'rc-btn--danger' : '',
    size === 'sm' ? 'rc-btn--sm' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return <button className={cls} {...rest} />;
}
