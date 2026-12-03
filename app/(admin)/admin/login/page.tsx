"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { establishAdminSession } from "@/app/actions/admin-auth";

export default function AdminLoginPage() {
  const supabase = createClient();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    setLoading(true);
    setError("");

    const cleanEmail = email.trim().toLowerCase();

    try {
      // 1. Login via Supabase Auth
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (authError) {
        throw new Error("Email atau password salah.");
      }

      // 2. Cek Role Admin (Gunakan ID dari auth, bukan Email)
      const { data: userData, error: dbError } = await supabase
        .from("users")
        .select("role")
        .eq("id", authData.user.id)
        .single();

      if (dbError || !userData) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Data user tidak ditemukan di sistem.");
      }

      if (userData.role !== "admin") {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Akun ini tidak memiliki akses Admin.");
      }

      // 3. Pastikan sesi browser sudah tersimpan dan dapat diverifikasi.
      // getUser() memberi kesempatan storage/cookie Supabase selesai diperbarui
      // sebelum Server Action membaca sesi dari request cookie.
      const { data: verifiedData, error: verifyError } = await supabase.auth.getUser();
      if (verifyError || !verifiedData.user || verifiedData.user.id !== authData.user.id) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Sesi login belum siap. Silakan coba masuk kembali.");
      }

      // 4. Buat sesi aplikasi server-side (satu perangkat per akun).
      const sessionResult = await establishAdminSession();
      if (!sessionResult.success) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error(sessionResult.message || "Gagal membuat sesi admin.");
      }

      // 5. Muat ulang agar server membaca cookie sesi admin.
      window.location.href = "/admin";
    } catch (err: any) {
      setError(err?.message || "Gagal login. Periksa Email dan Password.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f9f9ff] p-4">
      <div className="bg-white p-6 md:p-8 rounded-3xl shadow-xl w-full max-w-md border border-gray-100">
        <div className="text-center mb-8 flex flex-col items-center">
          <img
            src="/logo.png"
            alt="Logo Kopkar"
            className="w-20 h-20 object-contain mb-4"
            referrerPolicy="no-referrer"
          />
          <h1 className="text-2xl font-bold text-gray-800 mb-1">Portal Admin</h1>
          <p className="text-gray-500 text-sm">Masuk menggunakan akun pengurus</p>
        </div>

        {error && (
          <div className="bg-red-50 text-red-600 p-3 rounded-lg mb-4 text-sm font-medium border border-red-200 text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-[#0d631b] outline-none transition-all text-base"
              placeholder="Masukkan Email"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-[#0d631b] outline-none transition-all text-base"
              placeholder="Masukkan Password"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#0d631b] hover:bg-[#2e7d32] text-white font-bold py-3.5 rounded-xl transition-all shadow-md disabled:opacity-70 mt-2 flex justify-center items-center"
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
