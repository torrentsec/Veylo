// PLACEHOLDER identity. The brand guidelines call for a commissioned wordmark and a
// custom geometric V. Replace these when the final logo package is delivered.

/** Geometric V: two paths meeting at a shared point. */
export function Symbol({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M6 7 L16 25" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" fill="none" />
      <path d="M26 7 L16 25" stroke="var(--veylo-mint)" strokeWidth="4.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo" role="img" aria-label="Veylo">
      <Symbol size={24} />
      <span className="wordmark" aria-hidden="true">veylo</span>
    </span>
  );
}
