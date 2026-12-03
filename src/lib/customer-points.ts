import { prisma } from './db'
import { Prisma } from '@prisma/client'

type DbClient = typeof prisma | Prisma.TransactionClient

/**
 * Menormalkan nomor telepon Indonesia (misal 08xxx / +628xxx -> 628xxx)
 * tanpa merusak ID numerik panjang (seperti WhatsApp LID).
 */
export function normalizePhone(raw?: string | null): string {
  if (!raw) return ''
  const digits = String(raw).replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('0') && digits.length >= 9) {
    return `62${digits.slice(1)}`
  }
  return digits
}

/**
 * Menghasilkan variasi nomor HP (628..., 08..., 8...) untuk mencocokkan record lama maupun baru.
 */
export function buildPhoneLookup(raw?: string | null): {
  normalized: string
  exactCandidates: string[]
  coreDigits: string
} {
  const digits = String(raw || '').replace(/\D/g, '')
  const normalized = normalizePhone(raw)
  const set = new Set<string>()
  if (digits) set.add(digits)
  if (normalized) set.add(normalized)

  let coreDigits = ''
  if (normalized.startsWith('62') && normalized.length >= 10) {
    coreDigits = normalized.slice(2)
    set.add(`0${coreDigits}`)
  } else if (digits.startsWith('0') && digits.length >= 9) {
    coreDigits = digits.slice(1)
    set.add(`62${coreDigits}`)
  }

  return {
    normalized,
    exactCandidates: Array.from(set),
    coreDigits,
  }
}

export async function findCustomerByPhone(
  db: DbClient,
  rawPhone?: string | null,
  excludeCustomerId?: string
) {
  const { exactCandidates, coreDigits } = buildPhoneLookup(rawPhone)
  if (exactCandidates.length === 0) return null

  const orConditions: Prisma.CustomerWhereInput[] = [
    { phone: { in: exactCandidates } },
  ]
  if (coreDigits.length >= 8) {
    orConditions.push({ phone: { endsWith: coreDigits } })
  }

  return db.customer.findFirst({
    where: {
      ...(excludeCustomerId ? { id: { not: excludeCustomerId } } : {}),
      OR: orConditions,
    },
    orderBy: { points: 'desc' },
  })
}

/**
 * Mengecek apakah nama pelanggan adalah nama asli (bukan placeholder bot atau nomor HP/angka).
 */
export function isRealCustomerName(name?: string | null): boolean {
  if (!name) return false
  const trimmed = String(name).trim()
  if (!trimmed) return false
  if (
    /^(?:unknown|pelanggan(?:\s+whatsapp|\s+\d{3,6})?|reseller(?:\s+whatsapp|\s+\d{3,6})?)(?:\s*\[reseller\])?$/i.test(
      trimmed
    )
  ) {
    return false
  }
  if (/^[+\d\s().\-@]+$/.test(trimmed)) return false
  return true
}

/**
 * Aturan Opsi B: 1 poin per 1 item/qty produk yang dibeli.
 */
export function calculateOrderPoints(
  items: { quantity?: number | null }[]
): number {
  if (!Array.isArray(items)) return 0
  return items.reduce((sum, item) => {
    const qty = Math.floor(Number(item?.quantity) || 0)
    return sum + (qty > 0 ? qty : 0)
  }, 0)
}
