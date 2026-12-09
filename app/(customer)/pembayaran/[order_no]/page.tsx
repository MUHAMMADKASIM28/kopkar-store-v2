"use client";
import { useEffect, useState, useCallback, Suspense } from "react";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { UploadCloud, CheckCircle2, ChevronLeft } from "lucide-react";
import Link from "next/link";
import LoadingScreen from "@/components/LoadingScreen";
import { getOrderByNo, uploadPaymentProof } from "@/app/actions/order";

async function compressProofImage(file: File): Promise<File> {
  const supportedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!supportedTypes.includes(file.type)) {
    throw new Error("Pilih gambar JPG, PNG, atau WebP.");
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("Ukuran foto asli maksimal 12 MB.");
  }

  const bitmap = await createImageBitmap(file);
  try {
    const maxDimension = 1600;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Browser tidak dapat memproses gambar.");

    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.78)
    );
    if (!blob) throw new Error("Gagal mengompres foto. Coba pilih gambar lain.");

    const safeName = file.name.replace(/\.[^.]+$/, "") || "bukti-pembayaran";
    return new File([blob], safeName + ".webp", {
      type: "image/webp",
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close();
  }
}

function PembayaranContent() {
  const params = useParams();
   const router = useRouter();
  const { user } = useAuth(); 
  const { showToast } = useToast();

  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);

  // Mendukung parameter dinamis [order_no] atau [id]
  let orderNo = "";
  if (params) {
    if (params.order_no) orderNo = String(params.order_no);
    else if (params.id) orderNo = String(params.id);
  }

  const fetchOrder = useCallback(async () => {
    if (!user?.id) return; 
    if (!orderNo) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const data = await getOrderByNo(orderNo, user.id);
      if (data) setOrder(data);
    } catch (err) {
      // Error ditangani oleh UI (order tidak ditemukan)
    } finally {
      setLoading(false);
    }
  }, [orderNo, user?.id]);

  useEffect(() => {
    fetchOrder();
  }, [fetchOrder]);

  const handleUpload = async () => {
    if (uploading || !orderNo || !user?.id) return;
    if (!proofFile) return showToast("Pilih foto bukti terlebih dahulu", "error");
    setUploading(true);
    try {
      const optimizedFile = await compressProofImage(proofFile);
      if (optimizedFile.size > 4 * 1024 * 1024) {
        throw new Error("Foto masih terlalu besar setelah dikompres. Pilih foto dengan resolusi lebih rendah.");
      }
      const res = await uploadPaymentProof(orderNo, user.id, optimizedFile);
      if (res.error) throw new Error(res.error);

      showToast("Bukti pembayaran berhasil diunggah!", "success");
      setProofFile(null);
      router.push("/pesanan");
    } catch (err: any) {
      showToast(err?.message || "Gagal upload", "error");
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center"><LoadingScreen /></div>;
  }

  if (!order) {
    return (
      <div className="py-20 text-center text-red-500">
        <p className="font-bold text-lg">Pesanan tidak ditemukan.</p>
        <p className="text-sm text-gray-500 mt-2">Pastikan nomor pesanan sudah benar atau hubungi Admin.</p>
        <Link href="/pesanan" className="mt-4 inline-block text-green-700 font-bold hover:underline">
          Kembali ke Pesanan Saya
        </Link>
      </div>
    );
  }

  const isPaid = order.payment_status === "paid";
  const isWaitingVerification = order.payment_status === "pending_verification";

  return (
    <div className="max-w-xl mx-auto px-4 py-8">
      <Link href="/pesanan" className="inline-flex items-center gap-1 text-gray-500 hover:text-green-700 mb-6 text-sm font-medium">
        <ChevronLeft size={20} /> Kembali ke Pesanan Saya
      </Link>

      <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
        <div className="bg-green-700 p-6 text-white text-center">
          <h1 className="text-xl font-bold mb-1">Selesaikan Pembayaran</h1>
          <p className="text-green-100 text-sm">Pesanan {order.order_no}</p>
        </div>

        <div className="p-6 text-center space-y-6">
          <div>
            <p className="text-sm text-gray-500 mb-1">Total Tagihan</p>
            <p className="text-4xl font-bold text-gray-800">Rp {Number(order.total || 0).toLocaleString("id-ID")}</p>
          </div>

          {isPaid ? (
            <div className="bg-green-50 border border-green-200 p-6 rounded-xl animate-in zoom-in-95">
              <CheckCircle2 size={48} className="mx-auto text-green-500 mb-2" />
              <h2 className="font-bold text-green-800 text-lg">
                {order.payment_status === "paid" ? "Pembayaran Lunas" : "Menunggu Konfirmasi Admin"}
              </h2>
              <p className="text-sm text-green-600 mt-1">
                {order.payment_status === "paid" ? "Pesanan Anda sedang diproses." : "Bukti pembayaran sudah diunggah dan sedang diperiksa admin."}
              </p>
            </div>
          ) : (
            <>
              <div className="border border-gray-200 rounded-xl p-4 bg-gray-50">
                {order.payment_method === "qris" && (
                  <><p className="font-bold text-sm text-gray-800 mb-2">Scan QRIS Koperasi</p><img src="/qris.png" alt="QRIS" className="w-56 h-56 mx-auto object-contain mix-blend-multiply bg-white rounded-lg p-2 shadow-sm" /></>
                )}
                {order.payment_method === "kopocket" && (
                  <><p className="font-bold text-sm text-gray-800 mb-2">Scan QR Kopocket</p><img src="/kopocket.png" alt="Kopocket" className="w-56 h-56 mx-auto object-contain mix-blend-multiply bg-white rounded-lg p-2 shadow-sm" /></>
                )}
                <p className="text-xs text-gray-500 mt-3">Buka aplikasi m-banking / Kopocket Anda dan scan kode di atas.</p>
              </div>

              <div className="bg-orange-50 border border-orange-200 p-4 rounded-xl text-left">
                {isWaitingVerification ? (
                  <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 p-3">
                    <p className="text-sm font-bold text-blue-800">Bukti sedang menunggu verifikasi</p>
                    <p className="text-xs text-blue-700 mt-1">Anda masih bisa mengganti bukti selama admin belum mengonfirmasi pembayaran.</p>
                  </div>
                ) : null}
                <p className="text-sm font-bold text-orange-800 mb-2">{isWaitingVerification ? "Ganti Bukti Pembayaran" : "Sudah Bayar?"}</p>
                <p className="text-xs text-orange-600 mb-3">Pilih foto struk/bukti pembayaran Anda lalu klik {isWaitingVerification ? "ganti bukti" : "unggah"}.</p>

                <div className="flex flex-col gap-3">
                  <label className={`cursor-pointer font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-colors w-full border-2 border-dashed ${proofFile ? "border-orange-500 bg-white text-orange-600" : "border-gray-300 bg-white text-gray-600 hover:bg-gray-50"}`}>
                    {proofFile ? <><CheckCircle2 size={18} /> {proofFile.name}</> : <><UploadCloud size={18} /> Pilih Foto Bukti</>}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
                        showToast("Pilih gambar JPG, PNG, atau WebP.", "error");
                        e.target.value = "";
                        return;
                      }
                      if (file.size > 12 * 1024 * 1024) {
                        showToast("Ukuran foto asli maksimal 12 MB.", "error");
                        e.target.value = "";
                        return;
                      }
                      setProofFile(file);
                    }} />
                  </label>

                  {proofFile && (
                    <button type="button" onClick={handleUpload} disabled={uploading} className="w-full bg-orange-500 hover:bg-orange-600 text-white font-bold py-3 rounded-xl transition-colors disabled:opacity-50 flex justify-center items-center gap-2">
                      {uploading ? <><span className="animate-spin border-2 border-white border-t-transparent rounded-full w-4 h-4"></span> Mengunggah...</> : isWaitingVerification ? "Ganti Bukti Pembayaran" : "Kirim Bukti Pembayaran"}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PembayaranPage() {
  return <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><LoadingScreen /></div>}><PembayaranContent /></Suspense>;
}