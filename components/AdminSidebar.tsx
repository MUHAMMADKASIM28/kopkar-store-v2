"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { getAdminPendingReviewCount } from "@/app/actions/admin-orders";
import { useRouter, usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Receipt,
  Package,
  LogOut,
  Users,
  X,
  Tag,
  Image as ImageIcon,
} from "lucide-react";

const MENU_ITEMS = [
  { name: "Dashboard", path: "/admin", icon: LayoutDashboard },
  { name: "Pesanan Masuk", path: "/admin/pesanan", icon: Receipt },
  { name: "Kelola Stok & Produk", path: "/admin/stok", icon: Package },
  { name: "Kelola Diskon", path: "/admin/diskon", icon: Tag },
  { name: "Kelola Banner", path: "/admin/banner", icon: ImageIcon },
  { name: "Kelola User", path: "/admin/users", icon: Users },
];

export default function AdminSidebar({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [loggingOut, setLoggingOut] = useState(false);
  const [pendingReviewCount, setPendingReviewCount] = useState(0);

  useEffect(() => {
    let active = true;
    const refreshCount = async () => {
      try {
        const result = await getAdminPendingReviewCount();
        if (active && result.success) setPendingReviewCount(result.count);
      } catch (error) {
        console.error("Gagal memperbarui badge pesanan:", error);
      }
    };

    void refreshCount();
    const timer = window.setInterval(() => { void refreshCount(); }, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      onClose();
      router.push("/admin/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 md:hidden backdrop-blur-sm transition-opacity"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-[#0d631b] text-white flex flex-col justify-between shrink-0 shadow-xl transition-transform duration-300 ease-in-out ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        } md:relative md:translate-x-0`}
      >
        <div className="flex flex-col">
          <div className="px-6 py-8 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img
                src="/logo.png"
                alt="Logo"
                className="w-10 h-10 object-contain bg-white rounded-full p-1"
              />
              <div className="flex flex-col">
                <span className="text-lg font-bold leading-tight">
                  Kopkar STore Admin
                </span>
                <span className="text-[11px] text-green-300">Portal Admin</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="md:hidden p-2 bg-white/10 rounded-lg hover:bg-white/20"
              aria-label="Tutup menu"
            >
              <X size={20} />
            </button>
          </div>

          <nav className="px-4 flex flex-col gap-1 mt-2">
            {MENU_ITEMS.map((item) => {
              const isActive =
                item.path === "/admin"
                  ? pathname === "/admin"
                  : pathname === item.path || pathname.startsWith(`${item.path}/`);
              const Icon = item.icon;

              return (
                <Link
                  key={item.path}
                  href={item.path}
                  onClick={onClose}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl transition-all font-medium ${
                    isActive
                      ? "bg-green-700 text-white shadow-sm font-semibold"
                      : "text-green-200 hover:bg-green-800 hover:text-white"
                  }`}
                >
                  <Icon
                    size={20}
                    className={isActive ? "text-white" : "text-green-300"}
                  />
                  <span className="flex-1">{item.name}</span>
                  {item.path === "/admin/pesanan" && pendingReviewCount > 0 && (
                    <span
                      className="min-w-5 h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums"
                      aria-label={`${pendingReviewCount} pesanan perlu ditinjau`}
                    >
                      {pendingReviewCount > 99 ? "99+" : pendingReviewCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="p-6 border-t border-green-800">
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 text-white transition-colors py-3 rounded-xl text-sm font-bold shadow-md disabled:opacity-50"
          >
            <LogOut size={18} /> {loggingOut ? "Keluar..." : "Keluar"}
          </button>
        </div>
      </aside>
    </>
  );
}