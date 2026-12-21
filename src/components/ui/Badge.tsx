import React from 'react';

export type BadgeVariant =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'purple'
  | 'primary'
  | 'mint'
  | 'shade'
  | 'gold'
  | 'champagne';

interface BadgeProps {
  text: string;
  type?: BadgeVariant;
  icon?: string;
  title?: string;
  showDot?: boolean;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  text,
  type = 'shade',
  icon,
  title,
  showDot,
  className = '',
}) => {
  const shouldRenderDot =
    showDot ??
    (!icon &&
      (type === 'success' ||
        type === 'warning' ||
        type === 'danger' ||
        type === 'mint' ||
        type === 'info' ||
        type === 'purple' ||
        type === 'gold' ||
        type === 'champagne'));

  return (
    <span
      data-badge-type={type}
      title={title || text}
      className={`erp-badge badge-${type} inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold leading-none whitespace-nowrap max-w-[240px] align-middle ${className}`}
    >
      {icon ? (
        <i className={icon} style={{ fontSize: '10px' }} aria-hidden="true" />
      ) : shouldRenderDot ? (
        <span className="erp-badge-dot" aria-hidden="true" />
      ) : null}
      <span className="truncate">{text}</span>
    </span>
  );
};
