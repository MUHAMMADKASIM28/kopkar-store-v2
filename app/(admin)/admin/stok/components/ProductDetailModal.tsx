"use client";
import { X, Image as ImageIcon, Edit } from "lucide-react";
import { getSafeImageUrl } from "@/lib/utils";

export default function ProductDetailModal({
  product,
  onClose,
  onEdit,
}: {
  product: any;
  onClose: () => void;
  onEdit: () => void;
}) {
  if (!product) return null;
  const safeImg = getSafeImageUrl(product.image_url);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl w-full max-w-md max-h-[90vh] flex flex-col shadow-2xl relative overflow-hidden">
        <div className="p-4 border-b border-gray-100 flex justify-between items-center shrink-0">
          <h3 className="font-bold text-lg text-gray-800">Detail Produk</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-2 bg-gray-100 rounded-full hover:bg-gray-200 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto">
          <div className="w-full h-56 bg-gray-50 flex items-center justify-center border-b border-gray-100">
            {safeImg ? (
              <img
                src={safeImg}
                alt={product.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center text-gray-400">
                <ImageIcon size={48} className="mb-2" />
                <span className="text-sm font-medium">Gambar tidak tersedia</span>
              </div>
            )}
          </div>

          <div className="p-6 space-y-4">
            <div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold mb-2 ${
                  product.is_active
                    ? "bg-green-100 text-green-700"
                    : "bg-red-100 text-red-700"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    product.is_active ? "bg-green-500" : "bg-red-500"
                  }`}
                ></span>
                {product.is_active ? "Aktif" : "Nonaktif"}
              </span>
              <h2 className="text-2xl font-bold text-gray-800 leading-tight">{product.name}</h2>
              <p className="text-sm text-gray-500 mt-1">
                {product.brand || "-"} • {product.category || "-"}
              </p>
            </div>

            <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex justify-between items-center">
              <div>
                <p className="text-xs font-bold text-gray-500 mb-1">Harga Jual</p>
                <p className="text-2xl font-bold text-green-700">
                  Rp {Number(product.price || 0).toLocaleString("id-ID")}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-bold text-gray-500 mb-1">Stok Tersedia</p>
                <p
                  className={`text-2xl font-bold ${
                    Number(product.stock) <= 5 ? "text-red-500" : "text-gray-800"
                  }`}
                >
                  {Number(product.stock || 0)}{" "}
                  <span className="text-sm font-medium text-gray-500">{product.unit}</span>
                </p>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-gray-800 text-sm mb-1">Deskripsi Produk</h4>
              <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">
                {product.description || "Tidak ada deskripsi untuk produk ini."}
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-gray-100 bg-gray-50 shrink-0">
          <button
            type="button"
            onClick={onEdit}
            className="w-full bg-white border border-gray-300 text-gray-700 font-bold py-3 rounded-xl hover:bg-gray-100 transition-colors flex items-center justify-center gap-2"
          >
            <Edit size={18} /> Edit Produk Ini
          </button>
        </div>
      </div>
    </div>
  );
}