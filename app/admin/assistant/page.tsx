import type { Metadata } from "next";
import { AdminAssistant } from "@/components/admin-assistant";
import { requireAdminPage } from "@/lib/admin/access";

export const metadata: Metadata = {
  title: "Trợ lý vận hành nội bộ",
  description:
    "Tra cứu số liệu và chuẩn bị thao tác quản trị HOSTORA bằng AI local.",
  robots: { index: false, follow: false },
};

export default async function AdminAssistantPage() {
  await requireAdminPage("/admin/assistant");
  return <AdminAssistant />;
}
