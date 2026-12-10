// lib/utils.ts
export const getSafeImageUrl = (
  url: unknown,
  bucket: "products" | "banners" = "products",
): string => {
  if (!url) return "";
  const safeUrl = String(url).trim();

  if (safeUrl.startsWith("blob:")) return safeUrl;
  if (safeUrl === "true" || safeUrl === "false" || safeUrl === "") return "";
  if (safeUrl.startsWith("http://") || safeUrl.startsWith("https://")) {
    return safeUrl;
  }

  // Older records store only the object filename instead of its public URL.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  if (!supabaseUrl) return "";

  let objectPath = safeUrl.replace(/^\/+/, "");
  if (objectPath.startsWith(\`\${bucket}/\`)) {
    objectPath = objectPath.slice(bucket.length + 1);
  }

  const segments = objectPath.split("/").filter(Boolean);
  if (
    segments.length === 0 ||
    segments.some((segment) => segment === "." || segment === "..")
  ) {
    return "";
  }

  const encodedPath = segments.map(encodeURIComponent).join("/");
  return \`\${supabaseUrl}/storage/v1/object/public/\${bucket}/\${encodedPath}\`;
};
