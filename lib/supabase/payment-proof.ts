import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'

export function getPaymentProofStoragePath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const raw = value.trim()
  if (!/^https?:\/\//i.test(raw)) {
    return raw.replace(/^\/+/, '').split('?')[0] || null
  }

  try {
    const url = new URL(raw)
    const markers = [
      '/storage/v1/object/sign/payment-proofs/',
      '/storage/v1/object/public/payment-proofs/',
      '/storage/v1/object/authenticated/payment-proofs/',
    ]
    const marker = markers.find((candidate) => url.pathname.includes(candidate))
    if (!marker) return null
    const index = url.pathname.indexOf(marker)
    const path = decodeURIComponent(url.pathname.slice(index + marker.length))
    return path && !path.includes('..') ? path : null
  } catch {
    return null
  }
}

export async function createPaymentProofSignedUrl(value: unknown): Promise<string | null> {
  const path = getPaymentProofStoragePath(value)
  if (!path) return null
  const { data, error } = await createAdminClient()
    .storage.from('payment-proofs')
    .createSignedUrl(path, 10 * 60)
  if (error || !data?.signedUrl) {
    console.error('Gagal membuat signed URL bukti pembayaran:', error)
    return null
  }
  return data.signedUrl
}

export async function attachPaymentProofUrls<T extends Record<string, any>>(rows: T[]): Promise<T[]> {
  if (!Array.isArray(rows) || rows.length === 0) return []
  return Promise.all(rows.map(async (row) => ({
    ...row,
    payment_proof_url: await createPaymentProofSignedUrl(row.payment_proof_url),
  })))
}
