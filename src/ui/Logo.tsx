/** The mark: a "P" drawn as a route, from an entry point (ring) to a target (dot). */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M6 17V4h7.5a5 5 0 0 1 0 10H12" />
      <circle cx="6" cy="19.5" r="2.5" />
      <circle cx="11" cy="14" r="2.5" fill="currentColor" stroke="none" />
    </svg>
  );
}
