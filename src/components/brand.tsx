import Link from "next/link";
import Image from "next/image";

export function Brand({ compact = false }: { compact?: boolean }) {
  return <Link href="/" className={compact ? "mobile-brand" : "brand"} aria-label="STP — Share Training Points">
    <span className="brand-mark">S</span>
    <span><span className="brand-name">STP</span><span className="brand-sub" style={{display:"block"}}>SHARE TRAINING POINTS</span>
      <Image className="tdtu-brand" src="https://tdtu.edu.vn/sites/www/files/logo_2.png" alt="Logo Trường Đại học Tôn Đức Thắng" width={95} height={27} unoptimized onError={e => { e.currentTarget.style.display = "none"; const fallback=e.currentTarget.nextElementSibling as HTMLElement|null; if(fallback) fallback.style.display="inline-flex"; }} /><span className="tdtu-fallback" style={{display:"none"}}>TDTU</span>
    </span>
  </Link>;
}
