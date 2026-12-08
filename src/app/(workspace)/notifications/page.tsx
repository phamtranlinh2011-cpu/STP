import { Bell } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
export default function NotificationsPage(){return <><PageHeading eyebrow="UPDATES" title="Thông báo" description="Theo dõi hoạt động, cập nhật và nhắc nhở từ STP."/><section className="card"><EmptyState icon={Bell} title="Bạn đã xem hết thông báo" description="Khi có bình luận, cập nhật DRL hoặc cơ hội mới, thông báo sẽ xuất hiện tại đây."/></section></>}
