"use client";
import { useState, useEffect, useCallback } from "react";
import { Truck, Clock, Wallet, MessageCircle, HelpCircle } from "lucide-react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { getSafeImageUrl } from "@/lib/utils";

export default function Home() {
  const supabase = createClient();

  const WA_NUMBER = "62824218289";
  const WA_MESSAGE = encodeURIComponent(
    "Halo Admin Kopkar, saya butuh bantuan terkait aplikasi Kopkar Store."
  );
  const WA_LINK = `https://wa.me/${WA_NUMBER}?text=${WA_MESSAGE}`;

  const [banners, setBanners] = useState<any[]>([]);
  const [currentBanner, setCurrentBanner] = useState(0);
  const [loading, setLoading] = useState(true);

  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);
  const [isSwiping, setIsSwiping] = useState(false);
  const minSwipeDistance = 50;

  const fetchBanners = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("banners")
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: false });

      if (error) throw error;
      setBanners(data || []);
      setCurrentBanner(0);
    } catch (err) {
      console.error("Gagal memuat banner dari Supabase:", err);
      setBanners([]);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    fetchBanners();
  }, [fetchBanners]);

  useEffect(() => {
    if (banners.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentBanner((prev) => (prev + 1) % banners.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [banners.length]);

  const onTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
    setIsSwiping(false);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
    if (touchStart && Math.abs(touchStart - e.targetTouches[0].clientX) > 10) {
      setIsSwiping(true);
    }
  };

  const onTouchEnd = () => {
    if (touchStart === null || touchEnd === null || banners.length === 0) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;

    if (isLeftSwipe) {
      setCurrentBanner((prev) => (prev + 1) % banners.length);
    } else if (isRightSwipe) {
      setCurrentBanner((prev) => (prev - 1 + banners.length) % banners.length);
    }

    setTimeout(() => setIsSwiping(false), 100);
  };

  const handleBannerClick = (e: React.MouseEvent) => {
    if (isSwiping) {
      e.preventDefault();
    }
  };

  return (
    <div className="max-w-7xl mx-auto w-full px-4 pt-4 pb-12 flex flex-col gap-6">
      {/* HERO BANNER + CAROUSEL */}
      <section
        className="relative w-full rounded-2xl overflow-hidden shadow-xl aspect-video md:aspect-[3/1] flex items-center group bg-gray-200 select-none touch-pan-y"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        {loading && (
          <div className="absolute inset-0 bg-gray-200 animate-pulse z-0" />
        )}

        {!loading &&
          banners.length > 0 &&
          banners.map((b, idx) => {
            const imgSrc = getSafeImageUrl(b.image_url, "banners");
            return (
              <Link
                href={b.link || "/katalog"}
                key={b.id || idx}
                onClick={handleBannerClick}
                className={`absolute inset-0 transition-opacity duration-700 ease-in-out block overflow-hidden z-10 ${
                  idx === currentBanner
                    ? "opacity-100"
                    : "opacity-0 pointer-events-none"
                }`}
              >
                {imgSrc ? (
                  <img
                    src={imgSrc}
                    alt={b.title || "Banner Promo"}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="w-full h-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-105 cursor-pointer pointer-events-none"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-r from-green-700 to-green-900 flex items-center justify-center text-white font-bold text-lg">
                    {b.title || "Promo Kopkar Store"}
                  </div>
                )}
              </Link>
            );
          })}

        {!loading && banners.length > 1 && (
          <div className="absolute bottom-3 md:bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 md:gap-2 z-20">
            {banners.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setCurrentBanner(idx);
                }}
                className={`h-1.5 w-1.5 md:h-2 md:w-2 rounded-full transition-all duration-300 shadow-sm ${
                  idx === currentBanner
                    ? "bg-white w-4 md:w-5"
                    : "bg-white/40 hover:bg-white/60"
                }`}
                aria-label={`Slide ${idx + 1}`}
              />
            ))}
          </div>
        )}
      </section>

      {/* INFO STRIP */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
        <div className="bg-white p-3 md:p-4 rounded-xl shadow-sm border border-gray-100 flex items-center gap-3 md:gap-4">
          <div className="w-10 h-10 md:w-12 md:h-12 rounded-lg bg-green-100 text-green-700 flex items-center justify-center shrink-0">
            <Truck size={20} className="md:w-6 md:h-6" />
          </div>
          <div>
            <h4 className="font-bold text-gray-800 text-sm md:text-base">
              Gratis Ongkir
            </h4>
            <p className="text-[10px] md:text-xs text-gray-500">
              Khusus area perumahan & kantor anggota.
            </p>
          </div>
        </div>
        <div className="bg-white p-3 md:p-4 rounded-xl shadow-sm border border-gray-100 flex items-center gap-3 md:gap-4">
          <div className="w-10 h-10 md:w-12 md:h-12 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Clock size={20} className="md:w-6 md:h-6" />
          </div>
          <div>
            <h4 className="font-bold text-gray-800 text-sm md:text-base">
              Antar jam 10.00 & 15.00 WITA
            </h4>
            <p className="text-[10px] md:text-xs text-gray-500">
              Pengantaran dua kali dalam sehari.
            </p>
          </div>
        </div>
        <div className="bg-white p-3 md:p-4 rounded-xl shadow-sm border border-gray-100 flex items-center gap-3 md:gap-4">
          <div className="w-10 h-10 md:w-12 md:h-12 rounded-lg bg-green-100 text-green-700 flex items-center justify-center shrink-0">
            <Wallet size={20} className="md:w-6 md:h-6" />
          </div>
          <div>
            <h4 className="font-bold text-gray-800 text-sm md:text-base">
              Bayar Fleksibel
            </h4>
            <p className="text-[10px] md:text-xs text-gray-500">
              Didukung potong gaji, QRIS, Kopocket, transfer, dan COD.
            </p>
          </div>
        </div>
      </section>

      {/* BANTUAN & HUBUNGI KAMI */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex gap-5">
          <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <HelpCircle size={24} />
          </div>
          <div>
            <h3 className="font-bold text-gray-800 text-lg mb-3">
              Panduan Belanja
            </h3>
            <ul className="text-sm text-gray-600 space-y-2.5 leading-relaxed">
              <li>
                <b>1. Pilih Barang:</b> Buka <b>Katalog</b>. Anda bisa
                menambahkannya ke <b>Keranjang</b> atau langsung klik{" "}
                <b>Beli Sekarang</b>.
              </li>
              <li>
                <b>2. Pengiriman:</b> Di halaman <b>Checkout</b>, pilih{" "}
                <b>Diantar ke Rumah</b> atau <b>Ambil di Toko</b>.
              </li>
              <li>
                <b>3. Pembayaran:</b> Pilih metode <b>Tunai/COD</b>,{" "}
                <b>Kredit Gaji</b>, <b>QRIS</b>, atau <b>Kopocket</b>.
              </li>
              <li>
                <b>4. Upload Bukti:</b> Khusus <b>QRIS/Kopocket</b>, scan
                barcode lalu unggah foto bukti transfer.
              </li>
              <li>
                <b>5. Pantau Pesanan:</b> Cek status di menu <b>Pesanan Saya</b>{" "}
                hingga pesanan selesai/diambil.
              </li>
            </ul>
          </div>
        </div>

        <div className="bg-gradient-to-br from-green-700 to-green-900 p-6 rounded-2xl shadow-md text-white flex flex-col justify-center relative overflow-hidden">
          <div className="absolute -right-4 -bottom-4 opacity-10">
            <MessageCircle size={120} />
          </div>
          <div className="relative z-10">
            <h3 className="font-bold text-xl mb-2">Butuh Bantuan?</h3>
            <p className="text-green-100 text-sm mb-6 max-w-sm">
              Jika Anda mengalami kendala saat login, pembayaran, atau
              pengambilan barang, silakan hubungi Admin Koperasi.
            </p>
            <a
              href={WA_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 bg-white text-green-800 font-bold py-3 px-6 rounded-xl shadow-lg hover:bg-gray-50 transition-colors w-fit active:scale-95"
            >
              <MessageCircle size={18} /> Chat Admin via WhatsApp
            </a>
          </div>
        </div>
      </section>

      {/* BANNER CTA KE KATALOG */}
      <section className="bg-green-50 rounded-2xl p-8 text-center border border-green-100 mt-4">
        <h2 className="text-xl font-bold text-gray-800 mb-2">
          Siap Berbelanja?
        </h2>
        <p className="text-gray-500 mb-6 max-w-lg mx-auto">
          Lihat katalog lengkap kami untuk menemukan kebutuhan sembako dan air
          minum terbaik.
        </p>
        <Link
          href="/katalog"
          className="inline-block bg-green-700 text-white font-bold py-3 px-8 rounded-xl shadow-md hover:bg-green-800 transition-colors"
        >
          Buka Katalog Produk
        </Link>
      </section>
    </div>
  );
}