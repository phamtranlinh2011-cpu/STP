"use client";

import { useEffect, useState } from "react";
import { addDoc, collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, where } from "firebase/firestore";
import { MessageCircle, MessagesSquare, Plus, Search, Send, ThumbsUp } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { useApp } from "@/components/providers/app-provider";

type Post = { id: string; title: string; content: string; authorName: string; category: string; createdAt?: unknown };

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export default function ForumPage() {
  const { user } = useApp();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("Học tập");
  const [open, setOpen] = useState(false);
  const [queryText, setQueryText] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      if (!db) {
        setLoading(false);
        return;
      }
      try {
        try {
          const snap = await getDocs(
            query(
              collection(db, "forumPosts"),
              where("status", "==", "published"),
              orderBy("createdAt", "desc"),
              limit(30),
            ),
          );
          setPosts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Post)));
        } catch (indexErr) {
          const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
          if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
            const fallbackSnap = await getDocs(
              query(collection(db, "forumPosts"), where("status", "==", "published"), limit(30)),
            );
            const sorted = fallbackSnap.docs
              .map((d) => ({ id: d.id, ...d.data() } as Post))
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setPosts(sorted);
          } else {
            throw indexErr;
          }
        }
      } catch (err) {
        setError("Không thể tải bài viết từ Firestore.");
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.LIST, "forumPosts");
        }
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  async function submit() {
    if (!user || !db) return setError("Bạn cần đăng nhập để đăng bài.");
    if (!user.emailVerified) return setError("Vui lòng xác minh email trước khi đăng bài.");
    const cleanTitle = title.trim().slice(0, 120);
    const cleanContent = content.trim().slice(0, 6000);
    const cleanCategory = category.trim().slice(0, 60);
    if (cleanTitle.length < 6 || cleanContent.length < 15) {
      return setError("Tiêu đề cần ít nhất 6 ký tự và nội dung ít nhất 15 ký tự.");
    }

    try {
      let authorName = (user.displayName || "STP Member").trim().slice(0, 60);
      try {
        const userSnap = await getDoc(doc(db, "users", user.uid));
        if (!userSnap.exists()) {
          return setError("Hồ sơ thành viên đang được khởi tạo, vui lòng thử lại sau vài giây.");
        }
        const profileName = userSnap.data()?.fullName;
        if (typeof profileName === "string" && profileName.trim().length > 0) {
          authorName = profileName.trim().slice(0, 60);
        }
      } catch (err) {
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      }

      const ref = await addDoc(collection(db, "forumPosts"), {
        title: cleanTitle,
        content: cleanContent,
        category: cleanCategory,
        authorId: user.uid,
        authorName,
        createdAt: serverTimestamp(),
        status: "published",
        reactionCount: 0,
      });
      setPosts((p) => [{ id: ref.id, title: cleanTitle, content: cleanContent, category: cleanCategory, authorName }, ...p]);
      setTitle("");
      setContent("");
      setOpen(false);
      setError("");
    } catch (err) {
      setError("Không thể đăng bài. Kiểm tra quyền truy cập Firestore.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
        handleFirestoreError(err, OperationType.CREATE, "forumPosts");
      }
    }
  }

  const filtered = posts.filter((p) => `${p.title} ${p.content} ${p.category}`.toLowerCase().includes(queryText.toLowerCase()));
  return <>
    <PageHeading eyebrow="COMMUNITY DISCUSSION" title="Forum" description="Không gian trao đổi, hỏi đáp và chia sẻ kiến thức dành cho thành viên STP." action={<button className="btn btn-primary" onClick={() => setOpen((v) => !v)}><Plus size={15} />Viết bài</button>} />
    {open && <section className="card card-pad" style={{ marginBottom: 18 }}><div className="panel-head"><h2 className="section-title">Tạo bài viết mới</h2><span className="badge badge-blue">Cộng đồng STP</span></div><div className="field"><label>Tiêu đề</label><input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Bạn muốn chia sẻ điều gì?" /></div><div className="field"><label>Danh mục</label><select value={category} onChange={(e) => setCategory(e.target.value)}><option>Học tập</option><option>Lập trình & công nghệ</option><option>Kinh nghiệm sinh viên</option><option>Hỏi đáp</option><option>Học bổng & cơ hội</option></select></div><div className="field"><label>Nội dung</label><textarea rows={5} maxLength={6000} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Viết nội dung rõ ràng, tôn trọng cộng đồng..." /></div><div className="toolbar"><button className="btn btn-primary" onClick={submit}><Send size={14} />Đăng bài</button><button className="btn btn-outline" onClick={() => setOpen(false)}>Hủy</button></div></section>}
    {error && <div className="alert">{error}</div>}
    <div className="toolbar" style={{ marginBottom: 17 }}><div className="search-wrap"><Search size={16} /><input className="search-input" value={queryText} onChange={(e) => setQueryText(e.target.value)} placeholder="Tìm trong bài viết..." /></div><span className="badge">{posts.length} bài viết</span></div>
    <div className="grid">{loading ? <div className="card card-pad">Đang tải bài viết...</div> : filtered.length === 0 ? <section className="card"><EmptyState icon={MessagesSquare} title="Chưa có bài viết phù hợp" description="Hãy là người đầu tiên chia sẻ kiến thức với cộng đồng STP." /></section> : filtered.map((post) => <article className="card item-card" key={post.id}><div className="item-meta"><span className="badge badge-blue">{post.category}</span><span>·</span><span>{post.authorName}</span></div><h3>{post.title}</h3><p style={{ whiteSpace: "pre-wrap" }}>{post.content.length > 340 ? post.content.slice(0, 340) + "…" : post.content}</p><div className="item-footer"><span><MessageCircle size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />Thảo luận</span><span><ThumbsUp size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />0</span></div></article>)}</div>
  </>;
}
