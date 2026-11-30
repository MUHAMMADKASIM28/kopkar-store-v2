"use client";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { ShoppingCart, LogOut, User, AlertTriangle } from "lucide-react";
import { useState, useRef, useEffect } from "react";

export default function CustomerHeader() {
  const { user, logout, isLoading } = useAuth();
  const { cart } = useCart();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const isDirectBuy =
    pathname === "/keranjang" && searchParams.get("mode") === "direct";
  const isCartActive = pathname === "/keranjang" && !isDirectBuy;

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const executeLogout = async () => {
    await logout();
    setIsLogoutModalOpen(false);
    router.push("/");
    router.refresh();
  };

  const totalItems = cart.reduce(
    (sum, item) => sum + (Number(item.qty) || 0),
    0
  );

  const getLinkClass = (path: string) => {
    const baseClass = "px-3 py-2 rounded-lg text-sm transition-colors";
    if (pathname === path) {
      return `${baseClass} bg-green-100 text-green-800 font-bold`;
    }
    return `${baseClass} text-gray-600 hover:bg-gray-100 font-medium`;
  };

  const displayName = user?.name || user?.email || "Pengguna";

  return (
    <>
      <header className="sticky top-0 w-full z-40 bg-white/90 backdrop-blur-md shadow-sm">
        <div className="h-16 md:h-20 max-w-7xl mx-auto px-4 flex items-center justify-between gap-2 md:gap-4">
          <Link href="/" className="flex items-center gap-2 md:gap-3 shrink-0">
            <img
              src="/logo.png"
              alt="Logo Kopkar"
              className="w-8 h-8 md:w-10 md:h-10 object-contain"
              referrerPolicy="no-referrer"
            />
            <div className="flex flex-col">
              <span className="font-bold text-green-800 leading-none text-base md:text-lg">
                Kopkar STore
              </span>
              <span className="hidden sm:block text-[9px] md:text-[10px] text-gray-500 mt-0.5">
                Koperasi Produsen Karyawan Semen Tonasa
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 md:gap-6 shrink-0">
            <nav className="hidden lg:flex items-center gap-2">
              <Link href="/" className={getLinkClass("/")}>
                Beranda
              </Link>
              <Link href="/katalog" className={getLinkClass("/katalog")}>
                Katalog
              </Link>
              {user && (
                <Link href="/pesanan" className={getLinkClass("/pesanan")}>
                  Pesanan Saya
                </Link>
              )}
            </nav>

            <div className="flex items-center gap-1.5 md:gap-4 lg:border-l lg:border-gray-200 lg:pl-6">
              <Link
                href="/keranjang"
                className={`relative p-2 rounded-full transition-colors flex items-center justify-center ${
                  isCartActive
                    ? "bg-green-100 text-green-700"
                    : "hover:bg-gray-100 text-gray-600"
                }`}
              >
                <ShoppingCart size={20} className="md:w-6 md:h-6" />
                {totalItems > 0 && (
                  <span className="absolute top-0 right-0 bg-orange-500 text-white text-[9px] md:text-[10px] font-bold rounded-full w-4 h-4 md:w-5 md:h-5 flex items-center justify-center shadow-sm">
                    {totalItems}
                  </span>
                )}
              </Link>

              {isLoading ? (
                <div className="w-8 h-8 md:w-9 md:h-9 rounded-full bg-gray-200 animate-pulse ml-1"></div>
              ) : user ? (
                <div className="relative hidden md:block" ref={dropdownRef}>
                  <button
                    type="button"
                    onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                    className="flex items-center gap-1 md:gap-2.5 cursor-pointer p-1 md:pl-1.5 md:pr-3 rounded-full hover:bg-gray-100 transition-colors"
                  >
                    <div className="w-8 h-8 md:w-9 md:h-9 rounded-full bg-green-700 text-white flex items-center justify-center font-bold text-xs md:text-sm shadow-sm">
                      {displayName.charAt(0).toUpperCase()}
                    </div>
                    <div className="hidden md:flex flex-col text-left max-w-[120px]">
                      <span className="text-sm text-gray-800 font-bold leading-tight truncate">
                        {displayName}
                      </span>
                      <span className="text-[11px] text-gray-500 capitalize leading-none mt-0.5">
                        {user.role}
                      </span>
                    </div>
                  </button>

                  {isDropdownOpen && (
                    <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg border border-gray-100 py-1 z-50">
                      <Link
                        href="/profil"
                        onClick={() => setIsDropdownOpen(false)}
                        className="flex items-center gap-3 px-4 py-3 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                      >
                        <User size={16} className="text-gray-400" /> Profil Saya
                      </Link>
                      <div className="h-px bg-gray-100 my-1"></div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsDropdownOpen(false);
                          setIsLogoutModalOpen(true);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-3 text-sm text-red-600 hover:bg-red-50 transition-colors font-medium"
                      >
                        <LogOut size={16} /> Keluar
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <Link
                  href="/login"
                  className="hidden md:flex items-center gap-1.5 md:gap-2 hover:opacity-80 transition-opacity ml-1"
                >
                  <div className="w-8 h-8 md:w-9 md:h-9 rounded-full bg-gray-100 flex items-center justify-center shrink-0 text-gray-500">
                    <User size={18} className="md:w-5 md:h-5" />
                  </div>
                  <div className="hidden md:flex flex-col text-left">
                    <span className="text-sm text-gray-800 font-semibold leading-tight">
                      Masuk
                    </span>
                  </div>
                </Link>
              )}
            </div>
          </div>
        </div>
      </header>

      {isLogoutModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden relative p-6 text-center animate-in zoom-in-95 duration-200">
            <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-5">
              <AlertTriangle className="text-red-500" size={40} />
            </div>

            <h3 className="text-xl font-bold text-gray-800 mb-2">
              Keluar dari Akun?
            </h3>
            <p className="text-gray-500 text-sm mb-6 leading-relaxed">
              Anda harus login kembali untuk dapat mengakses fitur belanja dan
              riwayat pesanan.
            </p>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setIsLogoutModalOpen(false)}
                className="flex-1 bg-gray-100 text-gray-700 font-bold py-3.5 rounded-xl hover:bg-gray-200 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeLogout}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3.5 rounded-xl transition-colors shadow-md"
              >
                Ya, Keluar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}