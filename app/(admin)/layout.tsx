// app/(admin)/admin/layout.tsx
"use client";
import { useState, useEffect, Suspense } from "react";
import AdminSidebar from "@/components/AdminSidebar";
import LoadingScreen from "@/components/LoadingScreen";
import { Menu } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { usePathname, useRouter } from "next/navigation";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { user, isLoading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (pathname === "/admin/login" || isLoading) return;
    if (!user) {
      router.replace("/admin/login");
    } else if (user.role !== "admin") {
      router.replace("/");
    }
  }, [user, isLoading, pathname, router]);

  if (pathname === "/admin/login") {
    return <>{children}</>;
  }

  if (isLoading || !user || user.role !== "admin") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f0f3ff]">
        <LoadingScreen />
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#f0f3ff]">
      <Suspense fallback={<div className="w-72 bg-[#0d631b] hidden md:block"></div>}>
        <AdminSidebar
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
        />
      </Suspense>

      <div className="flex-1 flex flex-col h-full overflow-hidden w-full">
        <header className="md:hidden flex items-center justify-between p-4 bg-white shadow-sm z-30 shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              aria-label="Buka menu navigasi"
              className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <Menu size={24} />
            </button>
            <span className="font-bold text-[#0d631b]">Admin Kopkar Store</span>
          </div>
          <img
            src="/logo.png"
            alt="Logo"
            className="w-8 h-8 object-contain"
            referrerPolicy="no-referrer"
          />
        </header>

        <main className="flex-1 overflow-y-auto p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}