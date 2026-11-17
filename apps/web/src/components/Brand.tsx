export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--brand)" />
      <path d="M16 6.5c-3.6 0-6.5 2.9-6.5 6.4 0 4.6 6.5 12.6 6.5 12.6s6.5-8 6.5-12.6c0-3.5-2.9-6.4-6.5-6.4Z" fill="none" stroke="#fff" strokeWidth="1.8" />
      <path d="m13.2 13 2.1 2.1 3.6-3.8" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export function Brand({ sub = true }: { sub?: boolean }) {
  return (
    <span className="brand"><BrandMark /><span><b>FMID</b>{sub && <small>Digital Register</small>}</span></span>
  );
}
