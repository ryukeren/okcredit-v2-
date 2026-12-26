interface BrandLogoProps {
  collapsed?: boolean;
}

export function BrandLogo({ collapsed = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pill-active text-pill-active-fg shadow-sm">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 5L11 12L4 19V5Z"
            fill="currentColor"
          />
          <path
            d="M20 5L13 12L20 19V5Z"
            fill="currentColor"
            fillOpacity="0.85"
          />
        </svg>
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="text-[15px] font-bold tracking-tight text-ink">OkCredit</div>
          <div className="text-[11px] font-medium text-ink-muted">Wholesale v2</div>
        </div>
      )}
    </div>
  );
}
