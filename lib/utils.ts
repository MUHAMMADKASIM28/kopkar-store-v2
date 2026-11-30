// lib/utils.ts
export const getSafeImageUrl = (url: unknown): string => {
  if (!url) return "";
  const safeUrl = String(url).trim();

  if (safeUrl.startsWith("blob:")) return safeUrl;
  if (safeUrl === "true" || safeUrl === "false" || safeUrl === "") return "";
  if (!safeUrl.startsWith("http://") && !safeUrl.startsWith("https://")) return "";

  return safeUrl;
};