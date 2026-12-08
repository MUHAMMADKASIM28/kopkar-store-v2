import "server-only";

import { prisma } from "@/lib/db/prisma";
import { getPublicStorageUrl } from "@/lib/storage/service";

export type ProductListFilters = {
  page: number;
  limit: number;
  search: string;
  status: "Semua" | "Aktif" | "Nonaktif";
};

export type SaveProductInput = {
  id: string;
  name: string;
  brand: string;
  category: string;
  unit: string;
  price: number;
  stock: number;
  imageUrl: string | null;
  description: string | null;
  isActive: boolean;
};

/**
 * Map database fields to the DTO already consumed by the admin UI.
 */
function toProductDto(product: Awaited<ReturnType<typeof prisma.product.findMany>>[number]) {
  return {
    id: product.id,
    name: product.name,
    brand: product.brand,
    category: product.category,
    unit: product.unit,
    price: product.price,
    stock: product.stock,
    image_url: getPublicStorageUrl('products', product.imageUrl),
    description: product.description,
    is_active: product.isActive,
    created_at: product.createdAt,
    updated_at: product.updatedAt,
  };
}

/**
 * Read-only product persistence boundary.
 */
export async function listProducts(filters: ProductListFilters) {
  const search = filters.search.trim().slice(0, 100);
  const where = {
    ...(filters.status === "Semua"
      ? {}
      : { isActive: filters.status === "Aktif" }),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { brand: { contains: search, mode: "insensitive" as const } },
            { category: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (filters.page - 1) * filters.limit,
      take: filters.limit,
    }),
    prisma.product.count({ where }),
  ]);

  return { products: products.map(toProductDto), total };
}

export async function exportProducts() {
  const products = await prisma.product.findMany({
    orderBy: { name: "asc" },
  });

  return products.map(toProductDto);
}

export async function getProductStats() {
  const products = await prisma.product.findMany({
    select: { isActive: true, stock: true, price: true },
  });

  return {
    total: products.length,
    active: products.filter((product) => product.isActive).length,
    inactive: products.filter((product) => !product.isActive).length,
    lowStock: products.filter((product) => product.stock <= 5).length,
    totalValue: products.reduce(
      (sum, product) => sum + product.price * product.stock,
      0,
    ),
  };
}

/**
 * Create or update a product and record any manual stock adjustment atomically.
 * The row lock preserves the same stock-before/after invariant as the former RPC.
 */
export async function saveProduct(input: SaveProductInput, adminEmail: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.$queryRaw<Array<{ id: string; stock: number }>>`
      SELECT id, stock
      FROM public.products
      WHERE id = ${input.id}
      FOR UPDATE
    `;

    const previous = existing[0];
    const now = new Date();

    if (previous) {
      await tx.product.update({
        where: { id: input.id },
        data: {
          name: input.name.trim(),
          brand: input.brand.trim(),
          category: input.category.trim(),
          unit: input.unit.trim(),
          price: input.price,
          stock: input.stock,
          imageUrl: input.imageUrl,
          description: input.description,
          isActive: input.isActive,
          updatedAt: now,
        },
      });

      const difference = input.stock - previous.stock;
      if (difference !== 0) {
        await tx.stockMovement.create({
          data: {
            productId: input.id,
            productName: input.name.trim(),
            stockBefore: previous.stock,
            type: "adjustment",
            qtyChange: difference,
            balanceAfter: input.stock,
            note: "Koreksi/Restock Manual Admin",
            userEmail: (adminEmail || "admin").slice(0, 254),
          },
        });
      }

      return { id: input.id, created: false };
    }

    await tx.product.create({
      data: {
        id: input.id,
        name: input.name.trim(),
        brand: input.brand.trim(),
        category: input.category.trim(),
        unit: input.unit.trim(),
        price: input.price,
        stock: input.stock,
        imageUrl: input.imageUrl,
        description: input.description,
        isActive: input.isActive,
        updatedAt: now,
      },
    });

    if (input.stock > 0) {
      await tx.stockMovement.create({
        data: {
          productId: input.id,
          productName: input.name.trim(),
          stockBefore: 0,
          type: "adjustment",
          qtyChange: input.stock,
          balanceAfter: input.stock,
          note: "Produk Baru Ditambahkan",
          userEmail: (adminEmail || "admin").slice(0, 254),
        },
      });
    }

    return { id: input.id, created: true };
  });
}

/**
 * Delete a product only when it has no order or stock history.
 * Historical products are retained and deactivated, matching the legacy RPC.
 */
export async function deleteProduct(id: string) {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string; imageUrl: string | null }>>`
      SELECT id, image_url AS "imageUrl"
      FROM public.products
      WHERE id = ${id}
      FOR UPDATE
    `;

    const product = rows[0];
    if (!product) throw new Error("Produk tidak ditemukan.");

    const orderCount = await tx.orderItem.count({ where: { productId: id } });

    // A product with no order history can be permanently removed. Opening-stock
    // and manual adjustment movements are only inventory setup records, not sales.
    if (orderCount > 0) {
      await tx.product.update({
        where: { id },
        data: { isActive: false, updatedAt: new Date() },
      });

      return {
        deleted: false,
        imageUrl: null,
        message: "Produk memiliki riwayat transaksi, sehingga otomatis dinonaktifkan.",
      };
    }

    // Remove non-transactional stock history first because the FK is restrictive.
    await tx.stockMovement.deleteMany({ where: { productId: id } });
    await tx.product.delete({ where: { id } });

    return {
      deleted: true,
      imageUrl: product.imageUrl,
      message: "Produk berhasil dihapus permanen.",
    };
  });
}
