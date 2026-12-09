"use client";
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { loginMember } from "./actions";
import { useAuth } from "@/context/AuthContext";

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();

  useEffect(() => {
    if (isAuthLoading || !user) return;
    router.replace(user.role === "admin" ? "/admin" : "/");
  }, [user, isAuthLoading, router]);
  
  const [noAng, setNoAng] = useState("");
  const [sap, setSap] = useState("");
  const [nik, setNik] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault(); 
    setLoading(true);
    setError("");

    try {
      // Panggil Server Action
      const result = await loginMember({ no_ang: noAng, sap, nik });
      
      if (result.error) {
        setError(result.error);
        setLoading(false);
        return;
      }

      // Jika sukses, paksa reload agar middleware mendeteksi Cookie baru
      window.location.href = "/";
      
    } catch (err: any) {
      setError("Terjadi kesalahan sistem. Coba lagi nanti.");
      setLoading(false);
    }
  };

  if (isAuthLoading || user) {
    return <div className="min-h-screen flex items-center justify-center bg-[#f9f9ff] text-sm text-gray-500">Memeriksa sesi...</div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f9f9ff] p-4">
      <div className="bg-white p-6 md:p-8 rounded-3xl shadow-xl w-full max-w-md border border-gray-100">
        
        <div className="text-center mb-6 flex flex-col items-center">
          <img src="/logo.png" alt="Logo Kopkar" className="w-16 h-16 object-contain mb-3" />
          <h1 className="text-2xl font-bold text-gray-800 mb-1">Kopkar Store</h1>
          <p className="text-gray-500 text-sm">Masuk untuk melanjutkan belanja</p>
        </div>

        {error && (
          <div className="bg-red-50 text-red-600 p-3 rounded-lg mb-4 text-sm font-medium border border-red-200 text-center flex items-start gap-2 justify-center">
            <ShieldAlert size={18} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">
              Nomor Anggota (NO. ANG) <span className="text-red-500">*</span>
            </label>
            <input 
              type="text" 
              value={noAng}
              onChange={(e) => setNoAng(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-[#0d631b] outline-none transition-all text-base"
              placeholder="Masukkan Nomor Anggota"
              required
            />
          </div>
          
          <div className="pt-2">
            <div className="flex items-center gap-2 mb-3">
              <div className="h-px bg-gray-200 flex-1"></div>
              <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Verifikasi Keamanan</span>
              <div className="h-px bg-gray-200 flex-1"></div>
            </div>

            <div className="mb-3">
              <label className="block text-sm font-bold text-gray-700 mb-1.5">
                Nomor SAP
              </label>
              <input 
                type="text" 
                value={sap}
                onChange={(e) => setSap(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-[#0d631b] outline-none transition-all text-base"
                placeholder="Masukkan Nomor SAP Anda"
              />
            </div>
            
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">
                NIK Karyawan
              </label>
              <input 
                type="text" 
                value={nik}
                onChange={(e) => setNik(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-[#0d631b] outline-none transition-all text-base"
                placeholder="Masukkan NIK Anda"
              />
              <p className="text-[11px] text-red-500 mt-1.5 leading-tight font-medium">
                * Wajib mengisi minimal salah satu (SAP atau NIK) jika terdaftar di koperasi.
              </p>
            </div>
          </div>
          
          <button 
            type="submit" 
            disabled={loading}
            className="w-full bg-[#0d631b] hover:bg-[#2e7d32] text-white font-bold py-3.5 rounded-xl transition-all shadow-md disabled:opacity-70 mt-4 flex justify-center items-center"
          >
            {loading ? (
              <><span className="animate-spin border-2 border-white border-t-transparent rounded-full w-4 h-4 mr-2"></span> Memeriksa...</>
            ) : "Masuk"}
          </button>
        </form>

      </div>
    </div>
  );
}