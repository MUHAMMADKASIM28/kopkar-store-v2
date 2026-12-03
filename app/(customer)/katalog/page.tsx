"use client";
import { useEffect, useState, useCallback, useMemo } from "react";
import { Image as ImageIcon, Search, Flame } from "lucide-react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import CustomSelect from "@/components/ui/CustomSelect";
import LoadingScreen from "@/components/LoadingScreen";
import { getSafeImageUrl } from "@/lib/utils";
import { applyDiscountsToProducts } from "@/lib/discounts";

const CATEGORIES = ["Semua", "Beras", "Air Galon", "Air Botol", "Air Gelas", "Telur"];

export default function KatalogPage() {
  const supabase = useMemo(() => createClient(), []);

  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Semua");
  const [loadError, setLoadError] = useState("");

  
  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setLoadError("");

    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const request = Promise.all([
        supabase
          .from("products")
          .select("id,name,brand,category,unit,price,stock,image_url")
          .eq("is_active", true)
          .order("name", { ascending: true }),
        supabase
          .from("discounts")
          .select("id,name,type,value,scope,product_ids,start_date,end_date,is_active,created_at")
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false }),
      ]);

      const timeout = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error("Koneksi katalog terlalu lama. Silakan coba lagi.")),
          15000
        );
      });

      const [{ data: prodData, error: prodErr }, { data: discData, error: discErr }] =
        await Promise.race([request, timeout]);

      if (prodErr) throw prodErr;
      if (discErr) throw discErr;

      setProducts(applyDiscountsToProducts(prodData || [], discData || []));
    } catch (err) {
      console.error("Gagal memuat katalog produk:", err);
      setProducts([]);
      setLoadError(
        err instanceof Error
          ? err.message
          : "Katalog gagal dimuat. Periksa koneksi internet lalu coba lagi."
      );
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  const filteredProducts = products.filter((p) => {
    const query = searchQuery.trim().toLowerCase();
    const nameMatch = String(p.name || "").toLowerCase().includes(query);
    const brandMatch = String(p.brand || "").toLowerCase().includes(query);
    const matchSearch = !query || nameMatch || brandMatch;
    const matchCategory =
      selectedCategory === "Semua" || p.category === selectedCategory;
    return matchSearch && matchCategory;
  });

  return (
    <div className="max-w-7xl mx-auto w-full px-4 pt-2 pb-12 flex flex-col gap-4 md:gap-6">
      <div className="flex flex-col md:flex-row justify-between md:items-end gap-2">
        <div>
          <h2 className="text-2xl md:text-3xl font-bold text-gray-800">
            Katalog Belanja Koperasi
          </h2>
        </div>
        {!loading && (
          <p className="text-xs md:text-sm text-gray-500 font-medium">
            Menampilkan {filteredProducts.length} Produk
          </p>
        )}
      </div>

      <div className="flex flex-col md:flex-row gap-3 w-full mb-2">
        <div className="relative flex items-center flex-1 bg-white rounded-xl px-3 py-2.5 md:px-4 md:py-3 shadow-sm border border-gray-200 focus-within:border-green-500 focus-within:ring-2 focus-within:ring-green-200 transition-all">
          <Search
            size={18}
            className="text-gray-400 mr-2 md:mr-3 shrink-0"
          />
          <input
            type="text"
            placeholder="Cari nama atau merek produk..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent border-none outline-none text-xs md:text-sm text-gray-800 placeholder:text-gray-400"
          />
        </div>

        <CustomSelect
          value={selectedCategory}
          onChange={setSelectedCategory}
          options={CATEGORIES}
          className="w-full md:w-64 shrink-0"
        />
      </div>

      {loading ? (
        <LoadingScreen />
      ) : loadError ? (
        <div className="py-16 text-center bg-white rounded-xl border border-red-100">
          <p className="text-red-600 font-medium mb-4">{loadError}</p>
          <button
            type="button"
            onClick={fetchCatalog}
            className="px-4 py-2 rounded-lg bg-green-700 text-white text-sm font-semibold hover:bg-green-800"
          >
            Coba Lagi
          </button>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="py-20 text-center text-gray-500 font-medium bg-white rounded-xl border border-gray-100">
          Produk tidak ditemukan.
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4 lg:gap-6 animate-in fade-in duration-300">
          {filteredProducts.map((p: any) => {
            const stockCount = Number(p.stock) || 0;
            const isOutOfStock = stockCount < 1;
            const originalPrice = Number(p.price) || 0;
            const discountPrice = Number(p.discount_price) || originalPrice;
            const hasDiscount = discountPrice < originalPrice;
            const safeImg = getSafeImageUrl(p.image_url);

            if (isOutOfStock) {
              return (
                <div
                  key={p.id}
                  className="bg-gray-50 rounded-xl border border-gray-200 overflow-hidden flex flex-col opacity-60 cursor-not-allowed grayscale"
                >
                  <div className="aspect-square bg-gray-100 flex items-center justify-center relative overflow-hidden">
                    {safeImg ? (
                      <img
                        src={safeImg}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon
                        size={40}
                        className="text-gray-300 md:w-16 md:h-16"
                      />
                    )}
                    <div className="absolute inset-0 bg-black/10 flex items-center justify-center">
                      <span className="bg-gray-800 text-white font-bold text-xs px-3 py-1.5 rounded-lg shadow-lg">
                        STOK HABIS
                      </span>
                    </div>
                  </div>

                  <div className="p-3 md:p-4 flex flex-col flex-1 justify-between">
                    <div>
                      <h3 className="font-bold text-gray-600 text-xs md:text-base leading-tight line-clamp-2">
                        {p.name}
                      </h3>
                      <p className="text-[10px] md:text-[11px] text-gray-400 font-medium mt-1">
                        {p.unit}
                      </p>
                    </div>
                    <div className="mt-3">
                      <p className="text-[9px] md:text-[11px] text-gray-400">
                        Harga
                      </p>
                      <p className="text-gray-500 font-bold text-sm md:text-lg line-through">
                        Rp {originalPrice.toLocaleString("id-ID")}
                      </p>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <Link
                key={p.id}
                href={`/produk/${p.id}`}
                className="bg-white rounded-xl shadow-sm hover:shadow-md border border-gray-100 overflow-hidden flex flex-col group transition-all cursor-pointer relative"
              >
                {hasDiscount && (
                  <div className="absolute top-2 left-2 z-10 bg-red-500 text-white text-[10px] font-bold px-2 py-1 rounded-lg flex items-center gap-1 shadow-sm">
                    <Flame size={12} /> {p.discount_name || "DISKON"}
                  </div>
                )}

                <div className="aspect-square bg-gray-50 flex items-center justify-center relative overflow-hidden">
                  {safeImg ? (
                    <img
                      src={safeImg}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <ImageIcon
                      size={40}
                      className="text-gray-200 group-hover:scale-110 transition-transform md:w-16 md:h-16"
                    />
                  )}
                </div>

                <div className="p-3 md:p-4 flex flex-col flex-1 justify-between">
                  <div>
                    <h3 className="font-bold text-gray-800 text-xs md:text-base leading-tight line-clamp-2 group-hover:text-green-700 transition-colors">
                      {p.name}
                    </h3>
                    <p className="text-[10px] md:text-[11px] text-gray-500 font-medium mt-1">
                      {p.unit}
                    </p>
                  </div>

                  <div className="mt-3">
                    <p className="text-[9px] md:text-[11px] text-gray-500">
                      Harga
                    </p>

                    {hasDiscount ? (
                      <div className="flex flex-col">
                        <span className="text-gray-400 text-[10px] md:text-sm line-through decoration-red-400">
                          Rp {originalPrice.toLocaleString("id-ID")}
                        </span>
                        <p className="text-red-600 font-bold text-sm md:text-lg">
                          Rp {discountPrice.toLocaleString("id-ID")}
                        </p>
                      </div>
                    ) : (
                      <p className="text-green-700 font-bold text-sm md:text-lg">
                        Rp {originalPrice.toLocaleString("id-ID")}
                      </p>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}