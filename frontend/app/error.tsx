"use client";
export default function RouteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section role="alert" className="mx-auto my-8 max-w-xl space-y-4 rounded-xl border border-[var(--border-soft)] p-5">
    <h1 className="text-xl font-semibold">This page could not be displayed</h1>
    <p className="text-sm text-[var(--text-muted)]">If you were saving a record, check its current status before attempting the action again.</p>
    <button type="button" onClick={reset} className="rounded-lg border border-[var(--border-soft)] px-4 py-2 font-medium">Retry page</button>
  </section>;
}
