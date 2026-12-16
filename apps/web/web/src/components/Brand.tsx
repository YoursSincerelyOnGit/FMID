/**
 * The Forvis Mazars logo, exactly as supplied (public/brand/forvis-mazars-logo.png).
 * Brand rules: never recreate, recolour or stretch it, and never put a product or department name next to it.
 * Size and clear space come from the .brand img rules in index.css (min width 96 px). Use it on white backgrounds only.
 */
export function Brand({ width }: { width?: number }) {
  return (
    <span className="brand">
      <img src="/brand/forvis-mazars-logo.png" alt="Forvis Mazars" style={width ? { width } : undefined} />
    </span>
  );
}
