export async function compressAdminImage(
  file: File,
  options: { maxDimension: number; maxOutputBytes?: number },
): Promise<File> {
  const maxInputBytes = 12 * 1024 * 1024;
  const maxOutputBytes = options.maxOutputBytes ?? 2.5 * 1024 * 1024;
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

  if (!allowedTypes.includes(file.type)) {
    throw new Error("Format gambar harus JPG, PNG, atau WebP.");
  }
  if (file.size > maxInputBytes) {
    throw new Error("Ukuran gambar asli maksimal 12 MB.");
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, options.maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    if (!context) throw new Error("Browser tidak dapat memproses gambar.");

    context.drawImage(bitmap, 0, 0, width, height);

    let blob: Blob | null = null;
    for (const quality of [0.82, 0.72, 0.62, 0.52]) {
      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality),
      );
      if (blob && blob.size <= maxOutputBytes) break;
    }

    if (!blob) throw new Error("Gambar gagal dikompres.");
    if (blob.size > maxOutputBytes) {
      throw new Error("Ukuran gambar masih terlalu besar setelah dikompres. Pilih gambar lain.");
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "gambar";
    return new File([blob], baseName + ".webp", {
      type: "image/webp",
      lastModified: Date.now(),
    });
  } catch (error) {
    if (error instanceof Error && error.message) throw error;
    throw new Error("Gambar tidak dapat dibaca. Coba gunakan JPG, PNG, atau WebP.");
  } finally {
    bitmap?.close();
  }
}
