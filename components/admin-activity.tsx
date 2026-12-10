"use client";

import { ArrowLeft, RotateCcw, UserPlus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AdminOperation } from "@/lib/admin/activity";
import type { AdminStaff } from "@/lib/admin/staff-store";
import type { AdminIdentity } from "@/lib/payments/admin-auth";

export function AdminActivity() {
  const [actor, setActor] = useState<AdminIdentity | null>(null);
  const [operations, setOperations] = useState<AdminOperation[]>([]);
  const [staff, setStaff] = useState<AdminStaff[]>([]);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    const activity = await fetch("/api/admin/activity", { cache: "no-store" });
    if (!activity.ok) throw new Error("Không tải được nhật ký quản trị.");
    const data = await activity.json() as { actor: AdminIdentity; operations: AdminOperation[] };
    setActor(data.actor);
    setOperations(data.operations);
    if (data.actor.role === "owner") {
      const response = await fetch("/api/admin/staff", { cache: "no-store" });
      if (response.ok) setStaff((await response.json() as { staff: AdminStaff[] }).staff);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh().catch((caught) => setError(caught instanceof Error ? caught.message : "Không tải được dữ liệu."));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  async function revert(operation: AdminOperation) {
    if (!window.confirm(`Hoàn tác “${operation.summary}”? Hệ thống chỉ thực hiện khi dữ liệu chưa đổi từ lúc đó.`)) return;
    setBusy(operation.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/activity/${operation.id}/revert`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: operation.source }),
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? "Không hoàn tác được.");
      setNotice(result.message ?? "Đã hoàn tác.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không hoàn tác được.");
    } finally { setBusy(""); }
  }

  async function createStaff(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create-staff"); setError(""); setNotice(""); setTemporaryPassword("");
    try {
      const response = await fetch("/api/admin/staff", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, displayName }),
      });
      const result = await response.json() as { error?: string; temporaryPassword?: string };
      if (!response.ok) throw new Error(result.error ?? "Không tạo được nhân viên.");
      setTemporaryPassword(result.temporaryPassword ?? "");
      setUsername(""); setDisplayName("");
      setNotice("Đã tạo tài khoản. Hãy lưu và chuyển mật khẩu tạm qua kênh riêng; mật khẩu chỉ hiển thị lần này.");
      await refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không tạo được nhân viên."); }
    finally { setBusy(""); }
  }

  async function changeStaff(member: AdminStaff, action: "set_active" | "reset_password") {
    if (!window.confirm(action === "reset_password" ? `Đặt lại mật khẩu của ${member.username}?` : `${member.active ? "Tắt" : "Bật"} tài khoản ${member.username}?`)) return;
    setBusy(member.id); setError(""); setNotice(""); setTemporaryPassword("");
    try {
      const response = await fetch(`/api/admin/staff/${member.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify(action === "set_active" ? { action, active: !member.active } : { action }),
      });
      const result = await response.json() as { error?: string; temporaryPassword?: string };
      if (!response.ok) throw new Error(result.error ?? "Không cập nhật được nhân viên.");
      setTemporaryPassword(result.temporaryPassword ?? "");
      setNotice(action === "reset_password" ? "Mật khẩu mới chỉ hiển thị lần này." : "Đã đổi trạng thái tài khoản.");
      await refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không cập nhật được nhân viên."); }
    finally { setBusy(""); }
  }

  return (
    <main className="min-h-screen bg-[#f6f7f4] px-4 py-6 text-[#132b38] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-7 flex items-start gap-4 border-b border-[#d7e2de] pb-6">
          <Link href="/admin" aria-label="Về trung tâm quản trị" className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white focus-visible:outline-2 focus-visible:outline-blue"><ArrowLeft size={19} /></Link>
          <div><p className="text-xs font-black tracking-[.14em] text-blue uppercase">HOSTORA / QUẢN TRỊ</p><h1 className="text-2xl font-black tracking-tight sm:text-3xl">Nhật ký & hoàn tác</h1><p className="mt-2 max-w-2xl text-sm text-slate-600">Mỗi thay đổi có người thực hiện và thời điểm. Hoàn tác chỉ chạy khi dữ liệu còn khớp với lúc thao tác.</p></div>
        </header>
        {error && <p role="alert" className="mb-4 border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {notice && <p role="status" className="mb-4 border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section aria-label="Lịch sử thao tác" className="min-w-0 border border-[#d7e2de] bg-white">
            <div className="flex items-center justify-between border-b border-[#d7e2de] px-5 py-4"><h2 className="text-lg font-black">Thao tác gần đây</h2><button type="button" onClick={() => void refresh()} className="text-sm font-bold text-blue focus-visible:outline-2 focus-visible:outline-blue">Làm mới</button></div>
            {operations.length === 0 ? <p className="p-5 text-sm text-slate-600">Chưa có thao tác quản trị mới được ghi nhận.</p> : <ol className="divide-y divide-slate-100">
              {operations.map((operation) => {
                const canRevert = operation.reversible && !operation.revertedAt && (actor?.role === "owner" || actor?.id === operation.actorId);
                return <li key={operation.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0"><p className="font-bold break-words">{operation.summary}</p><p className="mt-1 text-xs text-slate-600">{operation.actorName} · {new Date(operation.createdAt).toLocaleString("vi-VN")}</p>
                    <p className="mt-1 text-xs text-slate-500">{operation.revertedAt ? `Đã hoàn tác bởi ${operation.revertedBy} · ${new Date(operation.revertedAt).toLocaleString("vi-VN")}` : operation.reason ?? (operation.reversible ? "Có thể hoàn tác nếu trạng thái chưa đổi." : "Không thể đảo ngược tự động.")}</p></div>
                  {canRevert ? <button type="button" disabled={Boolean(busy)} onClick={() => void revert(operation)} className="inline-flex shrink-0 items-center justify-center gap-2 border border-[#d7e2de] px-3 py-2 text-sm font-bold text-blue hover:bg-[#e2f2ec] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-blue"><RotateCcw size={16} />{busy === operation.id ? "Đang hoàn tác" : "Hoàn tác"}</button> : null}
                </li>;
              })}
            </ol>}
          </section>
          <aside className="space-y-6">
            <section className="border border-[#d7e2de] bg-white p-5"><h2 className="text-lg font-black">Quyền thao tác</h2><p className="mt-2 text-sm text-slate-600">{actor ? actor.role === "owner" ? "Chủ cửa hàng" : `${actor.displayName} · Nhân viên` : "Đang tải phiên đăng nhập…"}</p><p className="mt-3 text-xs leading-5 text-slate-500">Nhân viên chỉ hoàn tác thay đổi của mình. Chủ cửa hàng có thể hoàn tác thay đổi của mọi người. Thanh toán đã gửi tới cổng ngoài và email đã gửi không thể thu hồi bằng nút này.</p></section>
            {actor?.role === "owner" && <section className="border border-[#d7e2de] bg-white p-5"><h2 className="text-lg font-black">Tài khoản nhân viên</h2><form onSubmit={createStaff} className="mt-4 space-y-3"><label className="block text-sm font-bold" htmlFor="staff-username">Tên đăng nhập</label><input id="staff-username" className="w-full border border-slate-300 px-3 py-2" value={username} onChange={(event) => setUsername(event.target.value)} required minLength={3} maxLength={32} autoComplete="off" /><label className="block text-sm font-bold" htmlFor="staff-display-name">Tên hiển thị</label><input id="staff-display-name" className="w-full border border-slate-300 px-3 py-2" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required minLength={2} maxLength={80} autoComplete="off" /><button disabled={Boolean(busy)} className="inline-flex items-center gap-2 bg-ink px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><UserPlus size={16} /> Tạo nhân viên</button></form>
              {temporaryPassword && <div className="mt-4 border border-amber-300 bg-amber-50 p-3"><p className="text-xs font-bold text-amber-900">Mật khẩu tạm, chỉ hiện lần này</p><code className="mt-2 block break-all text-sm text-amber-950">{temporaryPassword}</code></div>}
              <ul className="mt-5 divide-y divide-slate-100">{staff.map((member) => <li key={member.id} className="py-3"><p className="font-bold">{member.displayName}</p><p className="text-xs text-slate-600">{member.username} · {member.active ? "Đang hoạt động" : "Đã tắt"}</p><div className="mt-2 flex flex-wrap gap-3"><button type="button" disabled={Boolean(busy)} onClick={() => void changeStaff(member, "set_active")} className="text-xs font-bold text-blue disabled:opacity-50">{member.active ? "Tắt tài khoản" : "Bật tài khoản"}</button><button type="button" disabled={Boolean(busy)} onClick={() => void changeStaff(member, "reset_password")} className="text-xs font-bold text-blue disabled:opacity-50">Đặt lại mật khẩu</button></div></li>)}</ul>
            </section>}
          </aside>
        </div>
      </div>
    </main>
  );
}
