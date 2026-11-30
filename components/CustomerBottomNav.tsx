"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { Home, Package, ShoppingCart, User, LayoutGrid } from "lucide-react";

export default function CustomerBottomNav() {
  const pathname = usePathname();
  const { cart } = useCart();
  const { user, isLoading } = useAuth();

  const totalItems = cart.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);

  const getNavClass = (path: string) => {
    const baseClass =
      "flex flex-col items-center justify-center w-full h-full space-y-1 transition-colors";
    const isActive = pathname === path;
    return `${baseClass} ${
      isActive ? "text-green-700" : "text-gray-500 hover:text-green-600"
    }`;
  };

  return (
    <div className="md:hidden fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 shadow-[0_-2px_10px_rgba(0,0,0,0.05)] z-50 pb-safe">
      <div className="flex justify-around items-center h-16 px-1">
        {/* 1. Beranda */}
        <Link href="/" className={getNavClass("/")}>
          <Home size={22} strokeWidth={pathname === "/" ? 2.5 : 2} />
          <span className="text-[10px] font-medium">Beranda</span>
        </Link>

        {/* 2. Katalog */}
        <Link href="/katalog" className={getNavClass("/katalog")}>
          <LayoutGrid
            size={22}
            strokeWidth={pathname === "/katalog" ? 2.5 : 2}
          />
          <span className="text-[10px] font-medium">Katalog</span>
        </Link>

        {/* 3. Pesanan */}
        <Link href="/pesanan" className={getNavClass("/pesanan")}>
          <Package size={22} strokeWidth={pathname === "/pesanan" ? 2.5 : 2} />
          <span className="text-[10px] font-medium">Pesanan</span>
        </Link>

        {/* 4. Keranjang */}
        <Link href="/keranjang" className={getNavClass("/keranjang")}>
          <div className="relative">
            <ShoppingCart
              size={22}
              strokeWidth={pathname === "/keranjang" ? 2.5 : 2}
            />
            {totalItems > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-orange-500 text-white text-[9px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                {totalItems > 9 ? "9+" : totalItems}
              </span>
            )}
          </div>
          <span className="text-[10px] font-medium">Keranjang</span>
        </Link>

        {/* 5. Profil / Masuk (Menunggu Loading Selesai) */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center w-full h-full text-gray-300">
            <User size={22} />
            <span className="text-[10px] font-medium">...</span>
          </div>
        ) : (
          <Link
            href={user ? "/profil" : "/login"}
            className={getNavClass(user ? "/profil" : "/login")}
          >
            <User
              size={22}
              strokeWidth={
                (user && pathname === "/profil") ||
                (!user && pathname === "/login")
                  ? 2.5
                  : 2
              }
            />
            <span className="text-[10px] font-medium">
              {user ? "Profil" : "Masuk"}
            </span>
          </Link>
        )}
      </div>
    </div>
  );
}