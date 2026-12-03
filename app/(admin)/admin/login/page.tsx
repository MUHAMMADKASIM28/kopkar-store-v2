"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { establishAdminSession } from "@/app/actions/admin-auth";

function isConnectionError(error: any) {
  const message = String(error?.message || "");
  return (
    error?.name === "AuthRetryableFetchError" ||
    error?.name === "TypeError" ||
    /failed to fetch|network|fetch|timeout|offline|load failed|connection/i.test(message)
  );
}

export default function AdminLoginPage() {
  const supabase = createClient();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    if (!navigator.onLine) {
      setError("Tidak ada koneksi internet. Periksa jaringan Anda, lalu coba lagi.");
      return;
    }

    setLoading(true);
    setError("");

    const cleanEmail = email.trim().toLowerCase();

    try {
      const { data: authData, error: authError } =
        await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

      if (authError) {
        if (isConnectionError(authError)) {
          throw new Error("Tidak dapat terhubung ke server. Periksa koneksi internet Anda, lalu coba lagi.");
        }
        throw new Error("Email atau password salah.");
      }

      if (!authData.user) {
        throw new Error("Login belum dapat diverifikasi. Silakan coba kembali.");
      }

      const { data: userData, error: dbError } = await supabase
        .from("users")
        .select("role")
        .eq("id", authData.user.id)
        .maybeSingle();

      if (dbError) {
        if (isConnectionError(dbError)) {
          throw new Error("Koneksi ke server terputus saat memeriksa akun. Silakan coba kembali.");
        }
        throw new Error("Gagal memeriksa hak akses akun. Silakan coba kembali.");
      }

      if (!userData) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Data user tidak ditemukan di sistem.");
      }

      if (userData.role !== "admin") {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Akun ini tidak memiliki akses Admin.");
      }

      // Sinkronkan sesi browser sebelum Server Action memvalidasi cookie.
      let { data: verifiedData, error: verifyError } =
        await supabase.auth.getUser();

      if (verifyError || !verifiedData.user || verifiedData.user.id !== authData.user.id) {
        const { error: refreshError } = await supabase.auth.refreshSession();
        if (!refreshError) {
          const verified = await supabase.auth.getUser();
          verifiedData = verified.data;
          verifyError = verified.error;
        }
      }

      if (verifyError || !verifiedData.user || verifiedData.user.id !== authData.user.id) {
        throw new Error(
          isConnectionError(verifyError)
            ? "Koneksi ke server terputus saat memverifikasi login. Silakan coba kembali."
            : "Sesi login belum siap. Silakan coba kembali."
        );
      }

      // Jika cookie sesi belum terbaca pada permintaan pertama, segarkan sesi
      // browser dan ulangi pembuatan sesi satu kali tanpa meminta password lagi.
      let sessionResult = await establishAdminSession();

      if (!sessionResult.success && /sesi login tidak valid/i.test(sessionResult.message || "")) {
        const { error: refreshError } = await supabase.auth.refreshSession();
        if (!refreshError) {
          sessionResult = await establishAdminSession();
        }
      }

      if (!sessionResult.success) {
        if (isConnectionError(sessionResult)) {
          throw new Error("Tidak dapat terhubung ke server untuk membuat sesi admin. Silakan coba kembali.");
        }
        throw new Error(sessionResult.message || "Gagal membuat sesi admin. Silakan coba lagi.");
      }

      window.location.href = "/admin";
    } catch (err: any) {
      if (!navigator.onLine || isConnectionError(err)) {
        setError("Koneksi internet atau server sedang bermasalah. Periksa jaringan Anda, lalu coba lagi.");
      } else {
        setError(err?.message || "Gagal login. Silakan coba kembali.");
      }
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
          <div
            role="alert"
            aria-live="polite"
            className="bg-red-50 text-red-600 p-3 rounded-lg mb-4 text-sm font-medium border border-red-200 text-center"
          >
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
              autoComplete="username"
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
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 pr-12 rounded-xl bg-gray-50 border border-gray-200 focus:ring-2 focus:ring-[#0d631b] outline-none transition-all text-base"
                placeholder="Masukkan Password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 px-4 flex items-center text-gray-500 hover:text-[#0d631b] bg-transparent border-0 shadow-none outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 rounded-r-xl"
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#0d631b] hover:bg-[#2e7d32] text-white font-bold py-3.5 rounded-xl transition-all shadow-md disabled:opacity-70 mt-2 flex justify-center items-center"
          >
            {loading ? (
              <>
                <span className="animate-spin border-2 border-white border-t-transparent rounded-full w-4 h-4 mr-2"></span>
                Memeriksa...
              </>
            ) : "Masuk"}
          </button>
        </form>
      </div>
    </div>
  );
}
