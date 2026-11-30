"use client";
import { useEffect, useState, useCallback } from "react";
import { Image as ImageIcon, Search, Flame } from "lucide-react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import CustomSelect from "@/components/ui/CustomSelect";
import LoadingScreen from "@/components/LoadingScreen";
import { getSafeImageUrl } from "@/lib/utils";

const CATEGORIES = ["Semua", "Beras", "Air Galon", "Air Botol", "Air Gelas", "Telur"];

function matchesDiscountTarget(productId: string, productIdsRaw: unknown): boolean {
  if (!productIdsRaw) return true;
  if (Array.isArray(productIdsRaw)) {
    const list = productIdsRaw.map((x) => String(x).trim()).filter(Boolean);
    return list.length === 0 || list.includes("ALL") || list.includes(String(productId));
  }
  const str = String(productIdsRaw).trim();
  if (!str || str.toUpperCase() === "ALL") return true;
  const list = str
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes(String(productId));
}

function applyActiveDiscounts(products: any[], discounts: any[]) {
  const todayStr = new Date().toISOString().split("T")[0];
  const activeDiscounts = (discounts || []).filter((d) => {
    if (!d.is_active) return false;
    if (d.start_date && todayStr < String(d.start_date).slice(0, 10)) return false;
    if (d.end_date && todayStr > String(d.end_date).slice(0, 10)) return false;
    return true;
  });

  return (products || []).map((p) => {
    const originalPrice = Number(p.price) || 0;
    let finalPrice = originalPrice;
    let discountName: string | null = null;

    const matched = activeDiscounts.find((d) =>
      matchesDiscountTarget(String(p.id), d.product_ids)
    );

    if (matched) {
      const val = Number(matched.value) || 0;
      if (matched.type === "percent") {
        finalPrice = Math.max(
          0,
          Math.round(originalPrice - (originalPrice * val) / 100)
        );
      } else if (matched.type === "fixed") {
        finalPrice = Math.max(0, originalPrice - val);
      }
      if (finalPrice < originalPrice) {
        discountName = matched.name || "DISKON";
      } else {
        finalPrice = originalPrice;
      }
    }

    return {
      ...p,
      price: originalPrice,
      discount_price: finalPrice,
      discount_name: discountName,
    };
  });
}

export default function KatalogPage() {
  const supabase = createClient();

  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Semua");

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: prodData, error: prodErr }, { data: discData }] =
        await Promise.all([
          supabase
            .from("products")
            .select("*")
            .eq("is_active", true)
            .order("name", { ascending: true }),
          supabase.from("discounts").select("*").eq("is_active", true),
        ]);

      if (prodErr) throw prodErr;
      setProducts(applyActiveDiscounts(prodData || [], discData || []));
    } catch (err) {
      console.error("Gagal memuat katalog produk:", err);
      setProducts([]);
    } finally {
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