"use client";
import { useEffect, useState, useCallback, useMemo, Suspense } from "react";
import { useParams, useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import Link from "next/link";
import { ChevronLeft, Minus, Plus, ShoppingCart, Zap, Flame } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import LoadingScreen from "@/components/LoadingScreen";
import { getSafeImageUrl } from "@/lib/utils";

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

function computeProductWithDiscount(product: any, discounts: any[]) {
  const originalPrice = Number(product.price) || 0;
  let finalPrice = originalPrice;
  let discountName: string | null = null;

  const todayStr = new Date().toISOString().split("T")[0];
  const activeDiscounts = (discounts || []).filter((d) => {
    if (!d.is_active) return false;
    if (d.start_date && todayStr < String(d.start_date).slice(0, 10)) return false;
    if (d.end_date && todayStr > String(d.end_date).slice(0, 10)) return false;
    return true;
  });

  const matched = activeDiscounts.find((d) =>
    matchesDiscountTarget(String(product.id), d.product_ids)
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
    ...product,
    price: originalPrice,
    discount_price: finalPrice,
    discount_name: discountName,
  };
}

function DetailProdukContent() {
  const params = useParams();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { addToCart, setDirectBuy } = useCart();
  const { user } = useAuth();
  const { showToast } = useToast();

  const [product, setProduct] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(1);

  const productId = params?.id ? String(params.id) : "";

  const fetchProductDetail = useCallback(async () => {
    if (!productId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const { data: prodData, error: prodErr } = await supabase
        .from("products")
        .select("*")
        .eq("id", productId)
        .maybeSingle();

      if (prodErr || !prodData) {
        if (prodErr) {
          console.error("Gagal memuat produk:", prodErr.message || prodErr);
        }
        setProduct(null);
        return;
      }

      let discList: any[] = [];
      try {
        const { data: discData, error: discErr } = await supabase
          .from("discounts")
          .select("*")
          .eq("is_active", true);
        if (!discErr && Array.isArray(discData)) {
          discList = discData;
        }
      } catch {
        discList = [];
      }

      const enriched = computeProductWithDiscount(prodData, discList);
      setProduct(enriched);
      setQty(Number(enriched.stock) > 0 ? 1 : 0);
    } catch (err: any) {
      console.error("Gagal memuat detail produk:", err?.message || err);
      setProduct(null);
    } finally {
      setLoading(false);
    }
  }, [supabase, productId]);

  useEffect(() => {
    fetchProductDetail();
  }, [fetchProductDetail]);

  const handleAddToCart = () => {
    if (!product || Number(product.stock) < 1 || qty < 1) return;

    if (!user) {
      showToast(
        "Silakan login terlebih dahulu untuk menambahkan ke keranjang.",
        "error"
      );
      router.push("/login");
      return;
    }

    addToCart(product, qty);
    showToast("Berhasil ditambahkan ke keranjang!", "success");
  };

  const handleBuyNow = () => {
    if (!product || Number(product.stock) < 1 || qty < 1) return;

    if (!user) {
      showToast(
        "Silakan login terlebih dahulu untuk membeli barang.",
        "error"
      );
      router.push("/login");
      return;
    }

    // PERBAIKAN: Kirim ID dan Qty lewat URL, bukan lewat sessionStorage
    router.push(`/checkout?buy_now=${product.id}&qty=${qty}`);
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <LoadingScreen />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center">
        <p className="text-red-500 font-semibold mb-4">
          Produk tidak ditemukan.
        </p>
        <Link
          href="/katalog"
          className="inline-flex items-center gap-1 text-sm font-bold text-green-700 hover:underline"
        >
          <ChevronLeft size={18} /> Kembali ke Katalog
        </Link>
      </div>
    );
  }

  const stockCount = Number(product.stock) || 0;
  const originalPrice = Number(product.price) || 0;
  const discountPrice = Number(product.discount_price) || originalPrice;
  const hasDiscount = discountPrice < originalPrice;
  const actualPrice = hasDiscount ? discountPrice : originalPrice;
  const safeImg = getSafeImageUrl(product.image_url);

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 relative">
      <Link
        href="/katalog"
        className="inline-flex items-center gap-1 text-gray-500 hover:text-green-700 mb-6 text-sm font-medium"
      >
        <ChevronLeft size={20} /> Kembali ke Katalog
      </Link>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col md:flex-row">
        <div className="md:w-1/2 aspect-square bg-gray-50 flex items-center justify-center relative border-b md:border-b-0 md:border-r border-gray-100 overflow-hidden">
          {safeImg ? (
            <img
              src={safeImg}
              alt={product.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-gray-300 font-medium">
              Gambar Belum Tersedia
            </span>
          )}
        </div>

        <div className="md:w-1/2 p-6 md:p-8 flex flex-col">
          <p className="text-sm text-green-700 font-bold uppercase tracking-wider mb-1">
            {product.brand || product.category || "Koperasi"}
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-gray-800 mb-2">
            {product.name}
          </h1>
          <p className="text-gray-500 font-medium mb-4">{product.unit}</p>

          {product.description && (
            <div className="mb-6 bg-gray-50 p-4 rounded-xl">
              <h3 className="font-bold text-gray-800 text-sm mb-1">
                Deskripsi Produk
              </h3>
              <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">
                {product.description}
              </p>
            </div>
          )}

          <div className="bg-gray-50 p-4 rounded-xl mb-6">
            <p className="text-sm text-gray-500 mb-1">Harga</p>

            {hasDiscount ? (
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-gray-400 line-through decoration-red-400">
                    Rp {originalPrice.toLocaleString("id-ID")}
                  </span>
                  <span className="bg-red-100 text-red-700 text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1">
                    <Flame size={10} /> {product.discount_name || "DISKON"}
                  </span>
                </div>
                <p className="text-3xl font-bold text-red-600 mt-1">
                  Rp {discountPrice.toLocaleString("id-ID")}
                </p>
              </div>
            ) : (
              <p className="text-3xl font-bold text-green-700">
                Rp {originalPrice.toLocaleString("id-ID")}
              </p>
            )}

            <p className="text-sm text-gray-500 mt-2">
              Sisa Stok:{" "}
              <strong className="text-gray-800">{stockCount}</strong>
            </p>
          </div>

          <div className="mt-auto">
            <p className="text-sm font-bold text-gray-800 mb-3">Jumlah</p>
            <div className="flex items-center gap-3 mb-6">
              <div className="flex items-center gap-3 bg-white border border-gray-200 rounded-lg p-1">
                <button
                  type="button"
                  onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                  disabled={stockCount < 1 || qty <= 1}
                  className="w-10 h-10 flex items-center justify-center text-gray-500 hover:text-green-600 disabled:opacity-40"
                >
                  <Minus size={18} />
                </button>
                <span className="font-bold w-8 text-center text-lg">
                  {stockCount < 1 ? 0 : qty}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setQty((prev) => Math.min(stockCount, prev + 1))
                  }
                  disabled={stockCount < 1 || qty >= stockCount}
                  className="w-10 h-10 flex items-center justify-center text-gray-500 hover:text-green-600 disabled:opacity-40"
                >
                  <Plus size={18} />
                </button>
              </div>
              <p className="text-sm text-gray-500">
                Total:{" "}
                <span className="font-bold text-gray-800">
                  Rp {(actualPrice * (stockCount < 1 ? 0 : qty)).toLocaleString("id-ID")}
                </span>
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleAddToCart}
                disabled={stockCount < 1}
                className="flex-1 bg-white border-2 border-green-700 text-green-700 hover:bg-green-50 font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <ShoppingCart size={20} /> Keranjang
              </button>

              <button
                type="button"
                onClick={handleBuyNow}
                disabled={stockCount < 1}
                className="flex-1 bg-green-700 hover:bg-green-800 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 shadow-md"
              >
                <Zap size={20} /> Beli Sekarang
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DetailProduk() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center">
          <LoadingScreen />
        </div>
      }
    >
      <DetailProdukContent />
    </Suspense>
  );
}