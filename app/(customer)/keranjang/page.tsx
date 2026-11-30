"use client";
import { useEffect, useState, useCallback, useMemo, Suspense } from "react";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ShoppingCart, Minus, Plus, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import LoadingScreen from "@/components/LoadingScreen";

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

function getEffectiveUnitPrice(item: any, latestProduct?: any): number {
  const source = latestProduct || item;
  const basePrice = Number(source?.price) || 0;
  const discPrice = Number(source?.discount_price);
  if (!isNaN(discPrice) && discPrice > 0 && discPrice < basePrice) {
    return discPrice;
  }
  return basePrice;
}

function KeranjangContent() {
  const {
    cart,
    directBuyItem,
    removeFromCart,
    addToCart,
    decreaseQty,
    clearDirectBuy,
  } = useCart();
  const { user, isLoading: isAuthLoading } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const searchParams = useSearchParams();
  const isDirectMode = searchParams.get("mode") === "direct";

  const [latestProducts, setLatestProducts] = useState<any[]>([]);
  const [hasFetchedProducts, setHasFetchedProducts] = useState(false);
  const [isCheckingStock, setIsCheckingStock] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);

  const fetchLatestProducts = useCallback(async () => {
    setIsCheckingStock(true);
    try {
      const { data: prodData, error: prodErr } = await supabase
        .from("products")
        .select("*");

      if (prodErr) throw prodErr;

      let discData: any[] = [];
      try {
        const { data: dRows, error: dErr } = await supabase
          .from("discounts")
          .select("*")
          .eq("is_active", true);
        if (!dErr && Array.isArray(dRows)) {
          discData = dRows;
        }
      } catch {
        discData = [];
      }

      setLatestProducts(applyActiveDiscounts(prodData || [], discData));
      setHasFetchedProducts(true);
    } catch (err) {
      console.error("Gagal memuat stok & diskon terbaru:", err);
      setLatestProducts([]);
    } finally {
      setIsCheckingStock(false);
    }
  }, [supabase]);

  useEffect(() => {
    fetchLatestProducts();
  }, [fetchLatestProducts]);

  useEffect(() => {
    if (!isDirectMode && directBuyItem) {
      clearDirectBuy();
    }
  }, [isDirectMode, directBuyItem, clearDirectBuy]);

  const itemsToRender = isDirectMode && directBuyItem ? [directBuyItem] : cart;

  const getLatestProduct = (productId: string) =>
    latestProducts.find((prod) => String(prod.id) === String(productId));

  const getLatestStock = (productId: string, fallbackItem?: any) => {
    const p = getLatestProduct(productId);
    if (p) return Number(p.stock) || 0;
    if (!hasFetchedProducts && fallbackItem?.stock !== undefined) {
      return Number(fallbackItem.stock) || 0;
    }
    return 0;
  };

  const availableItems = itemsToRender.filter(
    (item) => getLatestStock(item.id, item) >= (Number(item.qty) || 1)
  );
  const hasUnavailableItems = availableItems.length !== itemsToRender.length;

  const total = availableItems.reduce((sum, item) => {
    const latest = getLatestProduct(item.id);
    const unitPrice = getEffectiveUnitPrice(item, latest);
    return sum + unitPrice * (Number(item.qty) || 1);
  }, 0);

  const totalQty = availableItems.reduce(
    (sum, item) => sum + (Number(item.qty) || 1),
    0
  );

  const handleCheckout = () => {
    if (isNavigating) return;
    if (hasUnavailableItems) {
      showToast("Silakan hapus barang yang stoknya habis.", "error");
      return;
    }
    if (!user) {
      showToast("Silakan login terlebih dahulu.", "error");
      router.push("/login");
      return;
    }
    setIsNavigating(true);
    router.push("/checkout");
  };

  const handleRemove = (id: string) => {
    if (isDirectMode && directBuyItem) {
      clearDirectBuy();
      router.push("/katalog");
    } else {
      removeFromCart(id);
    }
  };

  const handleIncrease = (item: any) => {
    const maxStock = getLatestStock(item.id, item);
    const latest = getLatestProduct(item.id);
    if ((Number(item.qty) || 1) < maxStock) {
      addToCart(latest || item, 1);
    }
  };

  if (isAuthLoading && !user) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <LoadingScreen />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="py-20 text-center">
        <p className="mb-4 text-gray-600">
          Silakan login untuk melihat keranjang Anda.
        </p>
        <Link
          href="/login"
          className="bg-green-700 text-white px-6 py-2 rounded-xl font-bold hover:bg-green-800 transition-colors"
        >
          Login
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 pt-2 pb-12 animate-in fade-in">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold text-gray-800">
          {isDirectMode && directBuyItem
            ? "Konfirmasi Pembelian"
            : "Keranjang Belanja"}
        </h1>
        {isCheckingStock && (
          <span className="text-xs text-gray-400">Menyinkronkan stok...</span>
        )}
      </div>

      {itemsToRender.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl shadow-sm text-center flex flex-col items-center border border-gray-100 mt-2">
          <ShoppingCart size={64} className="text-gray-300 mb-4" />
          <p className="text-gray-500 mb-6 font-medium">
            Keranjang Anda masih kosong.
          </p>
          <Link
            href="/katalog"
            className="bg-green-700 text-white px-6 py-2.5 rounded-xl font-bold hover:bg-green-800 transition-colors shadow-md"
          >
            Mulai Belanja
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 bg-white rounded-2xl shadow-sm border border-gray-100 flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-gray-100 bg-gray-50/50">
              <h2 className="font-bold text-lg text-gray-800">Daftar Belanja</h2>
            </div>

            <div className="divide-y divide-gray-100 flex-1">
              {itemsToRender.map((item) => {
                const latest = getLatestProduct(item.id);
                const currentStock = getLatestStock(item.id, item);
                const qty = Number(item.qty) || 1;
                const isUnavailable = currentStock < qty;
                const unitPrice = getEffectiveUnitPrice(item, latest);
                const basePrice = Number(latest?.price ?? item.price) || 0;
                const hasDiscount = unitPrice < basePrice;

                return (
                  <div
                    key={item.id}
                    className={`p-4 sm:p-5 flex flex-col sm:flex-row justify-between sm:items-center gap-4 transition-all ${
                      isUnavailable
                        ? "bg-gray-50/80 opacity-75"
                        : "hover:bg-gray-50/50"
                    }`}
                  >
                    <div className="flex-1">
                      <h3
                        className={`font-bold ${
                          isUnavailable ? "text-gray-500" : "text-gray-800"
                        }`}
                      >
                        {item.name}
                      </h3>
                      <p className="text-sm text-gray-500">{item.unit}</p>

                      {hasDiscount ? (
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-xs text-gray-400 line-through">
                            Rp {basePrice.toLocaleString("id-ID")}
                          </span>
                          <span
                            className={`font-bold ${
                              isUnavailable ? "text-gray-400" : "text-red-600"
                            }`}
                          >
                            Rp {unitPrice.toLocaleString("id-ID")}
                          </span>
                        </div>
                      ) : (
                        <p
                          className={`font-bold mt-1 ${
                            isUnavailable ? "text-gray-400" : "text-green-700"
                          }`}
                        >
                          Rp {unitPrice.toLocaleString("id-ID")}
                        </p>
                      )}

                      {isUnavailable ? (
                        <p className="text-xs font-bold text-red-600 mt-1 uppercase tracking-wide bg-red-50 inline-block px-2 py-0.5 rounded">
                          Stok Habis
                        </p>
                      ) : (
                        <p className="text-xs text-gray-400 mt-1">
                          Tersedia: {currentStock}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 min-w-[140px]">
                      {!(isDirectMode && directBuyItem) && !isUnavailable && (
                        <div className="flex items-center gap-3 bg-white rounded-lg p-1 border border-gray-200 shadow-sm">
                          <button
                            type="button"
                            onClick={() => decreaseQty(item.id)}
                            className="w-8 h-8 flex items-center justify-center text-gray-500 hover:text-red-500 rounded hover:bg-red-50 transition-colors"
                          >
                            <Minus size={16} />
                          </button>
                          <span className="font-bold w-6 text-center text-gray-800">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleIncrease(item)}
                            disabled={qty >= currentStock}
                            className={`w-8 h-8 flex items-center justify-center rounded transition-colors ${
                              qty >= currentStock
                                ? "text-gray-300 cursor-not-allowed"
                                : "text-gray-500 hover:text-green-600 hover:bg-green-50"
                            }`}
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      )}

                      {isDirectMode && directBuyItem && (
                        <div className="text-sm font-bold text-gray-700 bg-gray-100 px-4 py-2 rounded-lg border border-gray-200">
                          {qty} Barang
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemove(item.id)}
                        className="text-gray-400 hover:text-red-500 p-2 rounded-lg hover:bg-red-50 transition-colors"
                      >
                        <Trash2 size={20} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 w-full flex flex-col">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 flex flex-col h-full">
              <div className="p-4 sm:p-5 border-b border-gray-100 bg-gray-50/50">
                <h2 className="font-bold text-lg text-gray-800">
                  Ringkasan Pesanan
                </h2>
              </div>

              <div className="p-6 flex-1 flex flex-col">
                <div className="flex justify-between text-sm mb-3 text-gray-600">
                  <span>Total Item</span>
                  <span className="font-medium">
                    {totalQty} barang tersedia
                  </span>
                </div>
                <div className="flex justify-between text-sm mb-3 text-gray-600">
                  <span>Ongkos Kirim</span>
                  <span className="text-green-600 font-bold">Gratis</span>
                </div>

                <div className="border-t border-gray-100 my-4"></div>

                <div className="flex justify-between items-end font-bold text-lg mb-6">
                  <span className="mb-1">Total Tagihan</span>
                  <span className="text-3xl text-green-700">
                    Rp {total.toLocaleString("id-ID")}
                  </span>
                </div>

                <div className="mt-auto">
                  <button
                    type="button"
                    onClick={handleCheckout}
                    disabled={
                      hasUnavailableItems || totalQty === 0 || isNavigating
                    }
                    className={`w-full font-bold py-3.5 rounded-xl transition-all flex justify-center items-center gap-2 ${
                      hasUnavailableItems || totalQty === 0
                        ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                        : "bg-green-700 hover:bg-green-800 text-white shadow-md active:scale-[0.98]"
                    }`}
                  >
                    {isNavigating ? (
                      <>
                        <span className="animate-spin border-2 border-white border-t-transparent rounded-full w-4 h-4"></span>{" "}
                        Memuat...
                      </>
                    ) : hasUnavailableItems ? (
                      "Hapus Barang Habis"
                    ) : (
                      "Lanjut ke Pembayaran"
                    )}
                  </button>

                  {hasUnavailableItems && totalQty > 0 && (
                    <p className="text-[11px] text-red-500 text-center mt-3 font-medium bg-red-50 p-2 rounded-lg">
                      - Harap hapus barang yang stoknya habis (abu-abu) untuk
                      melanjutkan.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function KeranjangPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <LoadingScreen />
        </div>
      }
    >
      <KeranjangContent />
    </Suspense>
  );
}