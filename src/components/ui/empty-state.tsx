import type { LucideIcon } from "lucide-react";
export function EmptyState({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return <div className="empty-state"><div className="empty-icon" aria-hidden="true"><Icon size={22}/></div><strong>{title}</strong><span style={{fontSize:11}}>{description}</span></div>;
}
