// lib/supabase/storage.ts
import { createClient } from "@/lib/supabase/client";

export async function uploadProductImage(file: File): Promise<string> {
  const supabase = createClient();
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
  const filePath = `produk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from("products")
    .upload(filePath, file, {
      cacheControl: "3600",
      upsert: false,
    });

  if (uploadError) {
    throw new Error("Gagal upload gambar produk: " + uploadError.message);
  }

  const { data } = supabase.storage.from("products").getPublicUrl(filePath);
  return data.publicUrl;
}

export async function getPaymentProofUrl(pathOrUrl: string): Promise<string> {
  if (!pathOrUrl) return "";
  if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) {
    return pathOrUrl;
  }

  const supabase = createClient();
  const { data, error } = await supabase.storage
    .from("payment-proofs")
    .createSignedUrl(pathOrUrl, 60 * 10); // berlaku 10 menit

  if (error || !data?.signedUrl) {
    throw new Error("Gagal membuat link bukti pembayaran");
  }

  return data.signedUrl;
}