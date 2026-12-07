import "server-only";

import { prisma } from "@/lib/db/prisma";

export type ProductListFilters = {
  page: number;
  limit: number;
  search: string;
  status: "Semua" | "Aktif" | "Nonaktif";
};

function toProductDto(product: Awaited<ReturnType<typeof prisma.product.findMany>>[number]) {
  return {
    id: product.id,
    name: product.name,
    brand: product.brand,
    category: product.category,
    unit: product.unit,
    price: product.price,
    stock: product.stock,
    image_url: product.imageUrl,
    description: product.description,
    is_active: product.isActive,
    created_at: product.createdAt,
    updated_at: product.updatedAt,
  };
}

/**
 * Read-only product persistence boundary.
 * Existing write operations remain on their current atomic database functions
 * until equivalent transactional Prisma services are implemented and tested.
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
