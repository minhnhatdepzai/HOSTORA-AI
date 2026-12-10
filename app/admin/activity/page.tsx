import type { Metadata } from "next";
import { AdminActivity } from "@/components/admin-activity";
import { requireAdminPage } from "@/lib/admin/access";

export const metadata: Metadata = {
  title: "Nhật ký và hoàn tác quản trị",
  robots: { index: false, follow: false },
};

export default async function AdminActivityPage() {
  await requireAdminPage("/admin/activity");
  return <AdminActivity />;
}
