import { AdminFloatingChat } from "@/components/admin-floating-chat";

export default function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      {children}
      <AdminFloatingChat />
    </>
  );
}
