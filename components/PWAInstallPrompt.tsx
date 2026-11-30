"use client";
import { useState, useEffect } from "react";
import { Download } from "lucide-react";

const DISMISS_STORAGE_KEY = "pwa-prompt-dismissed-until";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export default function PWAInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showPrompt, setShowPrompt] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // 1. Cek apakah sudah berjalan dalam mode standalone (sudah di-install)
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;
    if (isStandalone) return;

    // 2. Cek apakah masa sembunyi 7 hari masih aktif
    const dismissedUntilRaw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (dismissedUntilRaw) {
      const dismissedUntil = Number(dismissedUntilRaw);
      if (!Number.isNaN(dismissedUntil) && Date.now() < dismissedUntil) {
        return;
      }
      localStorage.removeItem(DISMISS_STORAGE_KEY);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowPrompt(true);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setShowPrompt(false);
      localStorage.removeItem(DISMISS_STORAGE_KEY);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;

    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;

    if (outcome === "accepted") {
      setShowPrompt(false);
    }

    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    setShowPrompt(false);
    if (typeof window !== "undefined") {
      localStorage.setItem(
        DISMISS_STORAGE_KEY,
        String(Date.now() + SEVEN_DAYS_MS)
      );
    }
  };

  if (!showPrompt) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-sm z-[100] animate-in slide-in-from-bottom-5 fade-in duration-300">
      <div className="bg-white border border-gray-100 shadow-2xl rounded-2xl p-4 flex items-center gap-4">
        <img
          src="/logo.png"
          alt="Kopkar STore"
          referrerPolicy="no-referrer"
          className="w-12 h-12 rounded-xl object-contain bg-green-50 p-1 shrink-0"
        />
        <div className="flex-1">
          <h3 className="font-bold text-gray-800 text-sm">Install Kopkar STore</h3>
          <p className="text-[11px] text-gray-500 leading-tight mt-0.5">
            Akses lebih cepat & praktis langsung dari layar utama HP Anda.
          </p>
        </div>
        <div className="flex flex-col gap-2 shrink-0">
          <button
            type="button"
            onClick={handleInstallClick}
            className="flex items-center gap-1.5 bg-[#0d631b] hover:bg-green-800 text-white text-xs font-bold px-3 py-2 rounded-lg transition-colors shadow-sm"
          >
            <Download size={14} /> Install
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="text-[10px] text-gray-400 hover:text-gray-600 font-medium text-center"
          >
            Nanti saja
          </button>
        </div>
      </div>
    </div>
  );
}