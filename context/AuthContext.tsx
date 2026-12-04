// context/AuthContext.tsx
"use client";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import {
  getCurrentUser,
  logoutUser,
  refreshCustomerActivity,
} from "@/app/actions/auth";
import { refreshAdminActivity } from "@/app/actions/admin-auth";

export type User = {
  id: string;
  name: string;
  role: "admin" | "customer";
  type: "admin" | "customer";
  email?: string;
  no_anggota?: string;
  unit_kerja?: string;
  bulan_tahun_masuk?: string;
} | null;

const AuthContext = createContext<{
  user: User;
  isLoading: boolean;
  isLoggingOut: boolean;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}>({
  user: null,
  isLoading: true,
  isLoggingOut: false,
  logout: async () => {},
  refreshAuth: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const refreshAuth = useCallback(async () => {
    setIsLoading(true);
    try {
      const activeUser = await getCurrentUser();
      setUser(activeUser as User);
    } catch (err) {
      // Keep the last known user during temporary network failures.
      // A confirmed invalid/revoked session still returns null from the server.
      console.error("Gagal mendapatkan sesi:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    setIsLoggingOut(true);
    try {
      await logoutUser();
      setUser(null);
      window.location.href = user?.type === "admin" ? "/admin/login" : "/login";
    } catch (error) {
      console.error("Gagal logout:", error);
    } finally {
      setIsLoggingOut(false);
    }
  }, [user?.type]);

  // Customer idle timeout: 30 menit. Server tetap menjadi sumber validasi utama.
  useEffect(() => {
    if (user?.type !== "customer") return;

    const idleTimeoutMs = 30 * 60 * 1000;
    const activityPingIntervalMs = 60 * 1000;
    let idleTimer: ReturnType<typeof setTimeout>;
    let lastPingAt = Date.now();
    let pingInFlight = false;
    let disposed = false;

    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (!disposed) void logout();
      }, idleTimeoutMs);
    };

    const handleActivity = () => {
      resetIdleTimer();

      const now = Date.now();
      if (now - lastPingAt < activityPingIntervalMs || pingInFlight) return;

      lastPingAt = now;
      pingInFlight = true;
      void refreshCustomerActivity()
        .then((isValid) => {
          if (!disposed && !isValid) void logout();
        })
        .catch((error) => {
          console.error("Gagal memperbarui aktivitas sesi customer:", error);
        })
        .finally(() => {
          pingInFlight = false;
        });
    };

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart",
    ];

    resetIdleTimer();
    events.forEach((event) =>
      window.addEventListener(event, handleActivity, { passive: true })
    );

    return () => {
      disposed = true;
      clearTimeout(idleTimer);
      events.forEach((event) =>
        window.removeEventListener(event, handleActivity)
      );
    };
  }, [user?.type, logout]);

  // Admin idle timeout: 15 menit. Validasi server tetap menjadi sumber kebenaran.
  useEffect(() => {
    if (user?.type !== "admin") return;

    const idleTimeoutMs = 15 * 60 * 1000;
    const activityPingIntervalMs = 60 * 1000;
    let idleTimer: ReturnType<typeof setTimeout>;
    let lastPingAt = Date.now();
    let pingInFlight = false;
    let disposed = false;

    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (!disposed) void logout();
      }, idleTimeoutMs);
    };

    const handleActivity = () => {
      resetIdleTimer();

      const now = Date.now();
      if (now - lastPingAt < activityPingIntervalMs || pingInFlight) return;

      lastPingAt = now;
      pingInFlight = true;
      void refreshAdminActivity()
        .then((isValid) => {
          if (!disposed && !isValid) void logout();
        })
        .catch((error) => {
          console.error("Gagal memperbarui aktivitas sesi admin:", error);
        })
        .finally(() => {
          pingInFlight = false;
        });
    };

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart",
    ];

    resetIdleTimer();
    events.forEach((event) =>
      window.addEventListener(event, handleActivity, { passive: true })
    );

    return () => {
      disposed = true;
      clearTimeout(idleTimer);
      events.forEach((event) =>
        window.removeEventListener(event, handleActivity)
      );
    };
  }, [user?.type, logout]);

  return (
    <AuthContext.Provider value={{ user, isLoading, isLoggingOut, logout, refreshAuth }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
