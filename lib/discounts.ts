export type DiscountRule = {
  id: string; name: string; type: "percent" | "fixed"; value: number;
  scope?: "all" | "selected_products" | string;
  product_ids?: string[] | string | null; is_active: boolean;
  start_date?: string | null; end_date?: string | null; created_at?: string;
};

function getLocalDateString() {
  const now = new Date();
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

function discountTargetsProduct(discount: DiscountRule, productId: string) {
  if (discount.scope === "all") return true;
  const raw = discount.product_ids;
  const ids = Array.isArray(raw) ? raw.map((id) => String(id).trim()).filter(Boolean) : typeof raw === "string" ? raw.split(",").map((id) => id.trim()).filter(Boolean) : [];
  if (!discount.scope && (ids.length === 0 || ids.includes("ALL"))) return true;
  return ids.includes(productId);
}

export function getApplicableDiscount(productId: string, discounts: DiscountRule[], date = getLocalDateString()) {
  return [...(discounts || [])].filter((discount) => {
    if (!discount.is_active) return false;
    if (discount.start_date && date < discount.start_date.slice(0, 10)) return false;
    if (discount.end_date && date > discount.end_date.slice(0, 10)) return false;
    return discountTargetsProduct(discount, productId);
  }).sort((a, b) => {
    const dateDiff = String(b.created_at || "").localeCompare(String(a.created_at || ""));
    return dateDiff || String(b.id).localeCompare(String(a.id));
  })[0] || null;
}

export function applyDiscountToProduct<T extends { id: string; price: number | string }>(product: T, discounts: DiscountRule[], date = getLocalDateString()) {
  const originalPrice = Number(product.price) || 0;
  const matched = getApplicableDiscount(String(product.id), discounts, date);
  let finalPrice = originalPrice;
  let discountName: string | null = null;
  let discountId: string | null = null;
  if (matched) {
    const value = Number(matched.value) || 0;
    if (matched.type === "percent") finalPrice = Math.max(0, Math.round(originalPrice * (100 - value) / 100));
    else if (matched.type === "fixed") finalPrice = Math.max(0, originalPrice - value);
    if (finalPrice < originalPrice) { discountName = matched.name || "DISKON"; discountId = matched.id; }
    else finalPrice = originalPrice;
  }
  return { ...product, price: originalPrice, discount_price: finalPrice, discount_name: discountName, discount_id: discountId };
}

export function applyDiscountsToProducts<T extends { id: string; price: number | string }>(products: T[], discounts: DiscountRule[], date = getLocalDateString()) {
  return (products || []).map((product) => applyDiscountToProduct(product, discounts, date));
}