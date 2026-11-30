"use client";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  ReactNode,
} from "react";
import { useToast } from "./ToastContext";
import { useAuth } from "./AuthContext";
import { getCartAction, saveCartAction, clearCartAction } from "@/app/actions/cart";

type Product = {
  id: string;
  name: string;
  price: number;
  discount_price?: number;
  discount_name?: string;
  unit: string;
  stock: number;
  image_url?: string;
};

type CartItem = Product & { qty: number };

const CartContext = createContext<{
  cart: CartItem[];
  directBuyItem: CartItem | null;
  isInitialized: boolean;
  isDirectBuyReady: boolean;
  addToCart: (product: Product, qty?: number) => void;
  decreaseQty: (id: string) => void;
  removeFromCart: (id: string) => void;
  clearCart: () => Promise<void>;
  setDirectBuy: (product: Product, qty: number) => void;
  clearDirectBuy: () => void;
}>({
  cart: [],
  directBuyItem: null,
  isInitialized: false,
  isDirectBuyReady: false,
  addToCart: () => {},
  decreaseQty: () => {},
  removeFromCart: () => {},
  clearCart: async () => {},
  setDirectBuy: () => {},
  clearDirectBuy: () => {},
});

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [directBuyItem, setDirectBuyItem] = useState<CartItem | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);
  const [isDirectBuyReady, setIsDirectBuyReady] = useState(false);

  const { showToast } = useToast();
  const { user, isLoading: isAuthLoading } = useAuth(); 
  
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Untuk customer, user.id adalah members.id yang dikembalikan getCurrentUser().
  // Server Actions tetap memverifikasi ulang pemilik dari cookie customer_session.
  const dbMemberId = user?.type === 'customer' ? user.id : undefined;

  // --- 1. LOAD DIRECT BUY ---
  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = sessionStorage.getItem("kopkar_direct_buy");
      if (saved) {
        try { setDirectBuyItem(JSON.parse(saved)); } catch {}
      }
      setIsDirectBuyReady(true);
    }
  }, []);

  // --- 2. LOAD CART DARI SUPABASE ---
  useEffect(() => {
    let isCancelled = false;

    const loadCart = async () => {
      if (isAuthLoading) return;

      // Jika tidak ada user atau tidak punya member_id, jangan load dari DB
      if (!user || !dbMemberId) {
        if (!isCancelled) {
          setCart([]);
          setIsInitialized(true);
        }
        return;
      }

      try {
        const data = await getCartAction(dbMemberId);
        if (!isCancelled) {
          setCart(data);
          setIsInitialized(true);
        }
      } catch (err) {
        console.error("Gagal memuat keranjang:", err);
        if (!isCancelled) {
          setCart([]);
          setIsInitialized(true);
        }
      }
    };

    loadCart();

    return () => { isCancelled = true; };
  }, [user, dbMemberId, isAuthLoading]);

  // --- 3. SIMPAN CART KE SUPABASE ---
  useEffect(() => {
    // Hanya simpan jika inisialisasi selesai dan user punya member_id
    if (!isInitialized || !dbMemberId) return;

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);

    saveTimeoutRef.current = setTimeout(async () => {
      const res = await saveCartAction(dbMemberId, cart);
      if (res.error) {
        console.error("❌ Gagal simpan cart:", res.error);
      }
    }, 1000); 

    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, [cart, isInitialized, dbMemberId]);


  // --- 4. FUNGSI KERANJANG ---
  const addToCart = useCallback((product: Product, qtyToAdd = 1) => {
    const targetId = String(product.id);
    const addCount = Math.max(1, Number(qtyToAdd) || 1);
    const maxStock = Number(product.stock) || 0;

    const finalPrice = product.discount_price && product.discount_price < product.price
        ? product.discount_price : product.price;

    setCart((prev) => {
      const found = prev.find((item) => String(item.id) === targetId);
      
      if (found) {
        if (found.qty >= maxStock) {
          setTimeout(() => showToast(`Stok ${product.name} tidak mencukupi`, "error"), 0);
          return prev;
        }
        return prev.map((item) =>
          String(item.id) === targetId ? { ...item, qty: Math.min(maxStock, item.qty + addCount) } : item
        );
      }

      if (maxStock < 1) {
        setTimeout(() => showToast(`Stok ${product.name} habis`, "error"), 0);
        return prev;
      }

      return [...prev, { ...product, price: finalPrice, qty: Math.min(maxStock, addCount) }];
    });
  }, [showToast]);

  const decreaseQty = useCallback((id: string) => {
    const targetId = String(id);
    setCart((prev) => {
      const existing = prev.find((item) => String(item.id) === targetId);
      if (!existing) return prev;
      if (existing.qty <= 1) {
        return prev.filter((item) => String(item.id) !== targetId);
      }
      return prev.map((item) =>
        String(item.id) === targetId ? { ...item, qty: item.qty - 1 } : item
      );
    });
  }, []);

  const removeFromCart = useCallback((id: string) => {
    const targetId = String(id);
    setCart((prev) => prev.filter((item) => String(item.id) !== targetId));
  }, []);

  const clearCart = useCallback(async () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    setCart([]);
    if (dbMemberId) {
      await clearCartAction(dbMemberId);
    }
  }, [dbMemberId]);


  // --- 5. FUNGSI DIRECT BUY ---
  const setDirectBuy = useCallback((product: Product, qty: number) => {
    const finalPrice = product.discount_price && product.discount_price < product.price
        ? product.discount_price : product.price;
    const item = { ...product, price: finalPrice, qty: Math.max(1, Number(qty) || 1) };
    setDirectBuyItem(item);

    if (typeof window !== "undefined") {
      sessionStorage.setItem("kopkar_direct_buy", JSON.stringify(item));
    }
  }, []);

  const clearDirectBuy = useCallback(() => {
    setDirectBuyItem(null);
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("kopkar_direct_buy");
    }
  }, []);

  return (
    <CartContext.Provider
      value={{
        cart,
        directBuyItem,
        isInitialized,
        isDirectBuyReady,
        addToCart,
        decreaseQty,
        removeFromCart,
        clearCart,
        setDirectBuy,
        clearDirectBuy,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export const useCart = () => useContext(CartContext);