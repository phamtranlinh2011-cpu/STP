export function LoadingSkeleton({ rows = 3, label = "Loading content" }: { rows?: number; label?: string }) {
  return <div className="loading-skeleton" role="status" aria-label={label} aria-busy="true">
    {Array.from({ length: Math.max(1, Math.min(rows, 8)) }, (_, index) => <div className="loading-skeleton-row" key={index}>
      <span className="loading-skeleton-avatar" aria-hidden="true"/>
      <span className="loading-skeleton-copy" aria-hidden="true"><i/><i/><i/></span>
    </div>)}
    <span className="sr-only">{label}</span>
  </div>;
}
