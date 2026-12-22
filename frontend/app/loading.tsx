export default function Loading() {
  return <div role="status" aria-live="polite" className="mx-auto flex max-w-xl items-center gap-3 p-6 text-sm text-[var(--text-muted)]">
    <span aria-hidden="true" className="h-5 w-5 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />
    Loading page…
  </div>;
}
