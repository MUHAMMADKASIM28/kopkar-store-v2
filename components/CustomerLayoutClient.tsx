"use client";
import { useAuth } from "@/context/AuthContext";
import { Suspense, useEffect } from "react";
import CustomerHeader from "@/components/CustomerHeader";
import CustomerBottomNav from "@/components/CustomerBottomNav";
import LoadingScreen from "./LoadingScreen";
import { usePathname, useRouter } from "next/navigation";

export default function CustomerLayoutClient({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, isLoading, isLoggingOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !isLoggingOut && user?.role === "admin") {
      router.replace("/admin");
    }
  }, [user, isLoading, isLoggingOut, router]);

  // On the public entry URL, wait for session restoration before rendering
  // customer content so an existing admin session never flashes the customer home.
  if (isLoggingOut || user?.role === "admin" || (pathname === "/" && isLoading)) {
    const loadingText = isLoggingOut
      ? "Sedang mengeluarkan Anda..."
      : user?.role === "admin"
        ? "Mengalihkan ke Portal Admin..."
        : "Memeriksa sesi...";

    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <LoadingScreen message={loadingText} />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 animate-in fade-in duration-300">
      <Suspense
        fallback={
          <div className="h-16 md:h-20 w-full bg-white border-b border-gray-100"></div>
        }
      >
        <CustomerHeader />
      </Suspense>

      <main className="flex-1 pt-4 pb-20 md:pb-0">{children}</main>

      <footer className="hidden md:block w-full bg-white shadow-[0_-1px_6px_rgba(0,0,0,0.03)] mt-12 py-8 text-center text-sm text-gray-500">
        © 2026 Kopkar ST. Sejahtera Bersama Koperasiku.
      </footer>

      <Suspense
        fallback={
          <div className="md:hidden fixed bottom-0 w-full h-16 bg-white border-t border-gray-200 z-50"></div>
        }
      >
        <CustomerBottomNav />
      </Suspense>
    </div>
  );
}