import { prisma } from './db'
import { Prisma } from '@prisma/client'
import { calculateOrderPoints } from './customer-points'

type PrismaTx = Prisma.TransactionClient

async function resolveValidUserId(
  tx: PrismaTx,
  preferredUserId?: string | null
): Promise<string | null> {
  if (preferredUserId && preferredUserId !== 'system') {
    const u = await tx.user.findUnique({
      where: { id: preferredUserId },
      select: { id: true },
    })
    if (u) return u.id
  }
  const fallback = await tx.user.findFirst({
    where: { isActive: true },
    orderBy: { role: 'asc' },
    select: { id: true },
  })
  return fallback?.id || null
}

/**
 * Mengembalikan akun digital vault & stok fisik untuk sebuah transaksi.
 * Dipakai saat VOID maupun DELETE agar logika selalu sinkron.
 */
export async function restoreTransactionStock(
  tx: PrismaTx,
  transactionId: string,
  options: {
    receiptNo: string
    userId: string
    customerId: string | null
    previousStatus?: string
    waMsgId: string | null
    items: { productId: string; quantity: number }[]
    reason?: string
    actorUserId?: string | null
    logMovement?: boolean
  }
) {
  const {
    receiptNo,
    userId,
    customerId,
    previousStatus = 'COMPLETED',
    waMsgId,
    items,
    reason,
    actorUserId,
    logMovement = true,
  } = options

  const validUserId = await resolveValidUserId(tx, actorUserId || userId)

  // 1. Kembalikan seluruh akun digital yang terkunci oleh transaksi ini
  const lockedAccounts = await tx.digitalAccount.findMany({
    where: { transactionId },
    select: { id: true, productId: true },
  })

  const unlockedCountByProduct = new Map<string, number>()
  if (lockedAccounts.length > 0) {
    await tx.digitalAccount.updateMany({
      where: { transactionId },
      data: {
        status: 'AVAILABLE',
        transactionId: null,
        soldAt: null,
      },
    })

    for (const acc of lockedAccounts) {
      unlockedCountByProduct.set(
        acc.productId,
        (unlockedCountByProduct.get(acc.productId) || 0) + 1
      )
    }

    for (const [productId, unlockedCount] of unlockedCountByProduct.entries()) {
      const availableCount = await tx.digitalAccount.count({
        where: { productId, status: 'AVAILABLE' },
      })
      await tx.product.update({
        where: { id: productId },
        data: { stock: availableCount },
      })

      if (logMovement && validUserId) {
        await tx.stockMovement.create({
          data: {
            productId,
            type: 'CANCEL',
            quantity: unlockedCount,
            note: reason
              ? `Pembatalan Transaksi #${receiptNo}. Alasan: ${reason}`
              : `Batal Transaksi #${receiptNo}`,
            reference: transactionId,
            userId: validUserId,
          },
        })
      }
    }
  }

  // 2. Kembalikan stok non-vault hanya untuk item yang benar-benar mengurangi stok (SALE)
  const saleMovements = await tx.stockMovement.findMany({
    where: { reference: transactionId, type: 'SALE' },
    select: { productId: true },
  })
  const deductedProductIds = new Set(saleMovements.map((m) => m.productId))

  for (const item of items) {
    if (unlockedCountByProduct.has(item.productId)) continue

    const prod = await tx.product.findUnique({
      where: { id: item.productId },
      select: { manageStock: true },
    })
    if (!prod?.manageStock) continue

    // Order bot non-vault (isOutOfStock) tidak pernah mengurangi stok, jadi jangan ditambah kembali
    if (waMsgId && !deductedProductIds.has(item.productId)) continue

    await tx.product.update({
      where: { id: item.productId },
      data: { stock: { increment: item.quantity } },
    })

    if (logMovement && validUserId) {
      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          type: 'IN',
          quantity: item.quantity,
          note: reason
            ? `Pembatalan Transaksi #${receiptNo}. Alasan: ${reason}`
            : `Pembatalan Transaksi #${receiptNo}`,
          reference: transactionId,
          userId: validUserId,
        },
      })
    }
  }

  // 3. Kurangi poin pelanggan jika transaksi sebelumnya sudah COMPLETED
  if (customerId && previousStatus === 'COMPLETED') {
    const pointsEarned = calculateOrderPoints(items)
    if (pointsEarned > 0) {
      const customer = await tx.customer.findUnique({
        where: { id: customerId },
        select: { points: true },
      })
      if (customer) {
        await tx.customer.update({
          where: { id: customerId },
          data: { points: Math.max(0, customer.points - pointsEarned) },
        })
      }
    }
  }
}

export async function voidTransactionById(
  transactionId: string,
  options: { reason?: string; actorUserId?: string | null } = {}
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.transaction.findUnique({
      where: { id: transactionId },
      include: { items: true },
    })

    if (!existing) {
      return { ok: false as const, status: 404, error: 'Transaksi tidak ditemukan' }
    }

    if (existing.status === 'VOIDED') {
      return { ok: false as const, status: 400, error: 'Transaksi sudah dibatalkan sebelumnya' }
    }

    const trimmedReason = options.reason?.trim()
    const nextNote = trimmedReason
      ? existing.note
        ? `${existing.note} (DIBATALKAN: ${trimmedReason})`
        : `DIBATALKAN: ${trimmedReason}`
      : existing.note

    await restoreTransactionStock(tx, transactionId, {
      receiptNo: existing.receiptNo,
      userId: existing.userId,
      customerId: existing.customerId,
      previousStatus: existing.status,
      waMsgId: existing.waMsgId,
      items: existing.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      reason: trimmedReason,
      actorUserId: options.actorUserId,
      logMovement: true,
    })

    const updated = await tx.transaction.update({
      where: { id: transactionId },
      data: {
        status: 'VOIDED',
        note: nextNote,
      },
      include: {
        items: true,
        customer: true,
      },
    })

    return { ok: true as const, transaction: updated }
  })
}
