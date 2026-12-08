"use client";

import { useState } from "react";
import { AlertCircle, ArrowDownToLine, CalendarClock, CheckCircle2, Clock3, CloudSync, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { auth, isFirebaseConfigured } from "@/lib/firebase/client";

export default function DrlPage() {
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [messageType,setMessageType]=useState<"error"|"success">("error");
  async function scan(){
    if(!auth?.currentUser){setMessage("Bạn cần đăng nhập để sử dụng tính năng đồng bộ DRL.");return;}
    setBusy(true);setMessage("");
    try{
      const token=await auth.currentUser.getIdToken();
      const response=await fetch("/api/drl/scan",{method:"POST",headers:{Authorization:`Bearer ${token}`}});
      const data=await response.json();
      if(!response.ok) throw new Error(data.message || "Không thể đồng bộ DRL.");
      setMessage(data.message || "Đã gửi yêu cầu đồng bộ.");setMessageType("success");
    }catch(error){setMessage(error instanceof Error?error.message:"Đã xảy ra lỗi.");setMessageType("error");}
    finally{setBusy(false);}
  }
  return <>
    <PageHeading eyebrow="STUDENT INTELLIGENCE" title="Điểm rèn luyện" description="Theo dõi điểm DRL, lịch sử đồng bộ và tiến độ rèn luyện theo học kỳ." action={<button className="btn btn-primary" onClick={scan} disabled={busy || !isFirebaseConfigured}><RefreshCw size={15} className={busy?"spin":""}/>{busy?"Đang kiểm tra...":"Quét / đồng bộ"}</button>}/>
    <div className="notice" style={{marginBottom:18}}><strong style={{color:"var(--ink)"}}>Tình trạng tích hợp:</strong> STP chưa được cấu hình bộ kết nối chính thức với cổng sinh viên TDTU. Không nhập mật khẩu cổng trường vào website ở giai đoạn này. Cần xác nhận phương thức truy xuất được trường cho phép trước khi bật tự động quét.</div>
    {message&&<div className={`alert ${messageType==="success"?"success":""}`}>{message}</div>}
    <div className="grid stats-grid">
      {[{label:"Điểm DRL hiện tại",value:"—",icon:CheckCircle2,foot:"Chưa có dữ liệu được đồng bộ"},{label:"Học kỳ",value:"—",icon:CalendarClock,foot:"Chờ xác định học kỳ từ nguồn chính thức"},{label:"Lần đồng bộ gần nhất",value:"—",icon:Clock3,foot:"Chưa thực hiện"},{label:"Trạng thái",value:"Chưa kết nối",icon:CloudSync,foot:"Đang chờ cấu hình nguồn dữ liệu"}].map(item=>{const Icon=item.icon;return <div className="card stat-card" key={item.label}><div className="stat-top"><span>{item.label}</span><span className="stat-icon"><Icon size={17}/></span></div><div className="stat-value" style={{fontSize:item.value.length>10?19:27}}>{item.value}</div><div className="stat-foot">{item.foot}</div></div>})}
    </div>
    <div className="grid two-col">
      <section className="card card-pad"><div className="panel-head"><div><h2 className="section-title">Phân tích điểm theo tiêu chí</h2><p className="section-subtitle">Dữ liệu sẽ xuất hiện sau khi kết nối thành công</p></div><span className="badge">Chưa có dữ liệu</span></div><div className="empty-state"><div className="empty-icon"><CloudSync size={23}/></div><strong>Chưa có dữ liệu điểm rèn luyện</strong><span>STP sẽ hiển thị từng nhóm tiêu chí, thang điểm và mức độ hoàn thành tại đây.</span></div></section>
      <section className="card card-pad"><div className="panel-head"><div><h2 className="section-title">Kết nối an toàn</h2><p className="section-subtitle">Cách STP bảo vệ thông tin của bạn</p></div><ShieldCheck size={20} color="#159b62"/></div><div className="list"><div className="list-row"><div className="list-icon"><LockKeyhole size={18}/></div><div className="list-main"><strong>Không lưu mật khẩu dạng văn bản</strong><p>Thông tin đăng nhập trường không được ghi vào log hay hiển thị công khai.</p></div></div><div className="list-row"><div className="list-icon"><ShieldCheck size={18}/></div><div className="list-main"><strong>Chỉ dùng phương thức được cho phép</strong><p>Ưu tiên API/SSO chính thức; không vượt CAPTCHA hoặc MFA.</p></div></div><div className="list-row"><div className="list-icon"><CalendarClock size={18}/></div><div className="list-main"><strong>Đồng bộ định kỳ</strong><p>Khi bộ kết nối được duyệt, có thể lên lịch đồng bộ tự động.</p></div></div></div></section>
    </div>
    <section className="card card-pad" style={{marginTop:18}}><div className="panel-head"><div><h2 className="section-title">Lịch sử đồng bộ</h2><p className="section-subtitle">Lưu vết mỗi lần lấy dữ liệu để có thể đối chiếu</p></div><ArrowDownToLine size={18} color="var(--muted)"/></div><div className="empty-state"><div className="empty-icon"><AlertCircle size={22}/></div><strong>Chưa có lịch sử</strong><span>Khi có bản ghi DRL đầu tiên, lịch sử sẽ hiển thị ở đây.</span></div></section>
  </>;
}
