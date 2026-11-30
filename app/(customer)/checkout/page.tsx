"use client";
import { useEffect, useState, Suspense } from "react";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useRouter } from "next/navigation";
import { Wallet, CreditCard, QrCode, Smartphone, MapPin, Plus } from "lucide-react";
import Link from "next/link";
import LoadingScreen from "@/components/LoadingScreen";
import { processCheckout } from "@/app/actions/checkout";
import { getAddresses } from "@/app/actions/address";

function getItemUnitPrice(item: any): number {
  const basePrice = Number(item?.price) || 0;
  const discPrice = Number(item?.discount_price);
  if (!isNaN(discPrice) && discPrice > 0 && discPrice < basePrice) {
    return discPrice;
  }
  return basePrice;
}

function CheckoutContent() {
  const { cart, clearCart, directBuyItem, clearDirectBuy, isDirectBuyReady } = useCart();
  const { user, isLoading: isAuthLoading } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [isMounted, setIsMounted] = useState(false);

  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<any>({
    type: "delivery",
    payment: "tunai", // Default disesuaikan dengan DB
    address: "",
    notes: "",
  });

  const [addresses, setAddresses] = useState<any[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [fetchingAddress, setFetchingAddress] = useState(true);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const itemsToCheckout = directBuyItem ? [directBuyItem] : cart;

  const total = itemsToCheckout.reduce(
    (sum, item) => sum + getItemUnitPrice(item) * (Number(item.qty) || 1),
    0
  );

  // --- 2. FETCH ALAMAT VIA SERVER ACTION ---
  useEffect(() => {
    if (!user?.id) {
      setFetchingAddress(false);
      return;
    }

    const fetchUserAddresses = async () => {
      setFetchingAddress(true);
      try {
        const list = await getAddresses(user.id);
        setAddresses(list || []);

        if (list && list.length > 0) {
          const defaultAddr = list.find((a: any) => a.is_default) || list[0];
          setSelectedAddressId(String(defaultAddr.id));
          setForm((prev: any) => ({ ...prev, address: defaultAddr.full_address || "" }));
        }
      } catch (err) {
        console.error("Gagal ambil alamat:", err);
      } finally {
        setFetchingAddress(false);
      }
    };

    fetchUserAddresses();
  }, [user?.id]);

  // --- 3. HANDLE SUBMIT CHECKOUT ---
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    if (!user?.id) {
      showToast("Silakan login terlebih dahulu.", "error");
      router.push("/login");
      return;
    }

    if (itemsToCheckout.length === 0) {
      showToast("Keranjang kosong", "error");
      return;
    }

    if (form.type === "delivery" && !String(form.address || "").trim()) {
      showToast("Silakan pilih alamat pengiriman terlebih dahulu.", "error");
      return;
    }

    setLoading(true);

    try {
      // Kirim data user yang lengkap
      const res = await processCheckout(
        user.id,
        {
          ...form,
          user_name: user.name || user.email,
          user_email: user.email,
          member_no: (user as any)?.no_ang || (user as any)?.member_no || "-",
          sap: (user as any)?.sap || "-",
          nik: (user as any)?.nik || "-",
        },
        itemsToCheckout.map((item) => ({
          id: item.id,
          qty: Number(item.qty) || 1,
        }))
      );

      if (res.error) throw new Error(res.error);

      showToast("Pesanan berhasil dibuat!", "success");
      
      if (directBuyItem) {
        clearDirectBuy();
      } else {
        await clearCart();
      }

      if (form.payment === "qris" || form.payment === "kopocket") {
        router.push(`/pembayaran/${res.orderNo}`);
      } else {
        router.push("/pesanan");
      }
    } catch (err: any) {
      console.error("Gagal checkout:", err);
      showToast(err?.message || "Gagal membuat pesanan.", "error");
      setLoading(false);
    }
  };

  if (!isMounted || !isDirectBuyReady || (isAuthLoading && !user)) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <LoadingScreen />
      </div>
    );
  }

  if (itemsToCheckout.length === 0) {
    return (
      <div className="text-center py-20">
        Tidak ada item untuk di-checkout.
        <button type="button" onClick={() => router.push("/katalog")} className="text-green-700 font-bold ml-2 hover:underline">
          Ke Katalog
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-800 mb-6">Checkout</h1>

      <form onSubmit={handleSubmit} className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 space-y-6">
        {/* METODE PENGIRIMAN */}
        <div>
          <label className="block font-bold text-gray-800 mb-3">Metode Pengiriman</label>
          <div className="flex gap-4">
            <label className={`flex-1 border p-4 rounded-xl cursor-pointer flex items-center gap-3 transition-colors ${form.type === "delivery" ? "border-green-600 bg-green-50" : "border-gray-200"}`}>
              <input type="radio" name="type" value="delivery" checked={form.type === "delivery"} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-4 h-4 text-green-600 accent-green-600" />
              <div><p className="font-bold text-gray-800">Diantar</p><p className="text-xs text-gray-500">Gratis Ongkir</p></div>
            </label>
            <label className={`flex-1 border p-4 rounded-xl cursor-pointer flex items-center gap-3 transition-colors ${form.type === "pickup" ? "border-green-600 bg-green-50" : "border-gray-200"}`}>
              <input type="radio" name="type" value="pickup" checked={form.type === "pickup"} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-4 h-4 text-green-600 accent-green-600" />
              <div><p className="font-bold text-gray-800">Ambil di Toko</p><p className="text-xs text-gray-500">Siap diambil</p></div>
            </label>
          </div>
        </div>

        {/* ALAMAT (Hanya muncul jika Diantar) */}
        {form.type === "delivery" && (
          <div>
            <div className="flex justify-between items-center mb-3">
              <label className="block font-bold text-gray-800">Pilih Alamat Pengiriman</label>
              <Link href="/profil" className="text-sm font-bold text-green-700 hover:underline flex items-center gap-1"><Plus size={14} /> Tambah</Link>
            </div>

            {fetchingAddress ? (
              <p className="text-sm text-gray-500">Memuat alamat...</p>
            ) : addresses.length === 0 ? (
              <div className="bg-orange-50 text-orange-700 p-4 rounded-xl text-sm border border-orange-200 flex items-start gap-3">
                <MapPin size={20} className="shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold mb-1">Belum ada alamat tersimpan.</p>
                  <p>Silakan tambah alamat di halaman <Link href="/profil" className="font-bold underline">Profil Saya</Link>.</p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {addresses.map((addr: any) => (
                  <label key={addr.id} className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${String(selectedAddressId) === String(addr.id) ? "border-green-600 bg-green-50 shadow-sm" : "border-gray-200"}`}>
                    <input type="radio" name="address" checked={String(selectedAddressId) === String(addr.id)} onChange={() => { setSelectedAddressId(String(addr.id)); setForm({ ...form, address: addr.full_address }); }} className="mt-1 w-4 h-4 text-green-600 accent-green-600" />
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <p className="font-bold text-gray-800">{addr.receiver_name}</p>
                        {addr.is_default && <span className="bg-green-200 text-green-800 text-[10px] font-bold px-2 py-0.5 rounded">Utama</span>}
                      </div>
                      <p className="text-xs text-gray-500 mb-1">{addr.phone}</p>
                      <p className="text-sm text-gray-700 leading-relaxed">{addr.full_address}</p>
                    </div>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {/* METODE PEMBAYARAN */}
        <div>
          <label className="block font-bold text-gray-800 mb-3">Metode Pembayaran</label>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            
            {/* Tunai */}
            <label className={`border p-3 rounded-xl cursor-pointer flex flex-col items-center justify-center text-center gap-2 transition-all ${form.payment === "tunai" ? "border-green-600 bg-green-50 shadow-sm" : "border-gray-200 hover:border-green-300"}`}>
              <input type="radio" name="payment" value="tunai" checked={form.payment === "tunai"} onChange={(e) => setForm({ ...form, payment: e.target.value })} className="hidden" />
              <Wallet size={20} className={form.payment === "tunai" ? "text-green-700" : "text-gray-400"} />
              <div><p className="font-bold text-gray-800 text-[13px]">Tunai / COD</p><p className="text-[10px] text-gray-500">Bayar saat terima</p></div>
            </label>

            {/* Kredit Gaji - Selalu Aktif untuk yang sudah login */}
            <label className={`border p-3 rounded-xl cursor-pointer flex flex-col items-center justify-center text-center gap-2 transition-all ${form.payment === "kredit" ? "border-green-600 bg-green-50 shadow-sm" : "border-gray-200 hover:border-green-300"}`}>
              <input type="radio" name="payment" value="kredit" checked={form.payment === "kredit"} onChange={(e) => setForm({ ...form, payment: e.target.value })} className="hidden" />
              <CreditCard size={20} className={form.payment === "kredit" ? "text-green-700" : "text-gray-400"} />
              <div>
                <p className="font-bold text-gray-800 text-[13px]">Kredit Gaji</p>
                <p className="text-[10px] text-gray-500">Potong Gaji</p>
              </div>
            </label>

            {/* QRIS */}
            <label className={`border p-3 rounded-xl cursor-pointer flex flex-col items-center justify-center text-center gap-2 transition-all ${form.payment === "qris" ? "border-green-600 bg-green-50 shadow-sm" : "border-gray-200 hover:border-green-300"}`}>
              <input type="radio" name="payment" value="qris" checked={form.payment === "qris"} onChange={(e) => setForm({ ...form, payment: e.target.value })} className="hidden" />
              <QrCode size={20} className={form.payment === "qris" ? "text-green-700" : "text-gray-400"} />
              <div><p className="font-bold text-gray-800 text-[13px]">QRIS</p><p className="text-[10px] text-gray-500">Scan Barcode</p></div>
            </label>

            {/* Kopocket */}
            <label className={`border p-3 rounded-xl cursor-pointer flex flex-col items-center justify-center text-center gap-2 transition-all ${form.payment === "kopocket" ? "border-green-600 bg-green-50 shadow-sm" : "border-gray-200 hover:border-green-300"}`}>
              <input type="radio" name="payment" value="kopocket" checked={form.payment === "kopocket"} onChange={(e) => setForm({ ...form, payment: e.target.value })} className="hidden" />
              <Smartphone size={20} className={form.payment === "kopocket" ? "text-green-700" : "text-gray-400"} />
              <div><p className="font-bold text-gray-800 text-[13px]">Kopocket</p><p className="text-[10px] text-gray-500">Aplikasi Koperasi</p></div>
            </label>

          </div>
        </div>

        {/* CATATAN */}
        <div>
          <label className="block font-bold text-gray-800 mb-2">Catatan (Opsional)</label>
          <input type="text" className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-green-600 outline-none" placeholder="Contoh: Titip di pos keamanan" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </div>

        {/* SUBMIT */}
        <div className="border-t border-gray-100 pt-6">
          <div className="flex justify-between items-center mb-6">
            <span className="text-gray-600 font-medium">Total yang harus dibayar</span>
            <span className="text-2xl font-bold text-green-700">Rp {total.toLocaleString("id-ID")}</span>
          </div>
          <button
            type="submit"
            disabled={loading || (form.type === "delivery" && addresses.length === 0)}
            className="w-full bg-green-700 hover:bg-green-800 text-white font-bold py-3.5 rounded-xl transition-all shadow-md disabled:opacity-50 active:scale-[0.98] flex justify-center items-center gap-2"
          >
            {loading ? (
              <><span className="animate-spin border-2 border-white border-t-transparent rounded-full w-4 h-4"></span> Memproses...</>
            ) : form.type === "delivery" && addresses.length === 0 ? (
              "Alamat Belum Diisi"
            ) : (
              "Buat Pesanan Sekarang"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <CheckoutContent />
    </Suspense>
  );
}