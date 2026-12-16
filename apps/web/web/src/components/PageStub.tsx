/** Placeholder for a page that is planned but not built. Replace one at a time. */
export function PageStub({ title, uses, notes }: { title: string; uses: string; notes: string }) {
  return (
    <section>
      <h1>{title}</h1>
      <p style={{ color: 'var(--muted)' }}>{notes}</p>
      <p><strong>Database objects:</strong> <code>{uses}</code></p>
      <p><em>Not built yet. Build order: table + RLS (done) → api wrapper → this page.</em></p>
    </section>
  );
}
