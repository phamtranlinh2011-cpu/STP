import { AlertCircle, RefreshCw } from "lucide-react";
export function ErrorState({ title, description, retry, retryLabel = "Thử lại" }: { title: string; description: string; retry?: () => void; retryLabel?: string }) {
  return <section className="error-state" role="alert">
    <span className="error-state-icon" aria-hidden="true"><AlertCircle size={19}/></span>
    <div><strong>{title}</strong><p>{description}</p></div>
    {retry && <button type="button" className="btn btn-outline" onClick={retry}><RefreshCw size={14} aria-hidden="true"/>{retryLabel}</button>}
  </section>;
}
