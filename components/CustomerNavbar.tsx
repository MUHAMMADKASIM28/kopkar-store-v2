"use client";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";

export default function CustomerNavbar() {
  const { user } = useAuth();

  return (
    <nav className="bg-green-700 text-white p-4 shadow-md">
      <div className="max-w-5xl mx-auto flex justify-between items-center gap-4">
        <Link href="/" className="font-bold text-xl shrink-0">
          Kopkar Store
        </Link>

        <div className="flex items-center gap-4 md:gap-6 text-sm font-medium">
          <Link href="/katalog" className="hover:text-green-200 transition-colors">
            Katalog
          </Link>
          <Link href="/keranjang" className="hover:text-green-200 transition-colors">
            Keranjang
          </Link>
          <Link href="/pesanan" className="hover:text-green-200 transition-colors">
            Pesanan
          </Link>

          {user?.role === "admin" && (
            <Link
              href="/admin"
              className="bg-white text-green-700 px-3 py-1 rounded-full text-xs font-bold hover:bg-green-50 transition-colors shrink-0"
            >
              Ke Halaman Admin
            </Link>
          )}
        </div>
      </div>
    </nav>
  );
}