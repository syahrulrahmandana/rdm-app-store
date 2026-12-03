import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'
import { calculateOrderPoints } from '@/lib/customer-points'
import { restoreTransactionStock, voidTransactionById } from '@/lib/transaction-void'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireSession()
  if (error) return error

  try {
    const { id } = await params
    const transaction = await prisma.transaction.findUnique({
      where: { id },
      include: {
        items: { include: { product: true } },
        customer: true,
        user: { select: { name: true } },
      },
    })

    if (!transaction) {
      return NextResponse.json({ error: 'Transaksi tidak ditemukan' }, { status: 404 })
    }

    return NextResponse.json(transaction)
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireSession()
  if (error) return error

  try {
    const { id } = await params
    const body = await request.json()
    const { status, reason } = body

    if (!status) {
      return NextResponse.json({ error: 'Status harus diisi' }, { status: 400 })
    }

    // Jika dibatalkan (VOIDED), gunakan helper void terpusat agar stok fisik, vault akun, & poin konsisten
    if (status === 'VOIDED') {
      const voidRes = await voidTransactionById(id, {
        reason: typeof reason === 'string' ? reason : undefined,
        actorUserId: session.user.id,
      })
      if (!voidRes.ok) {
        return NextResponse.json({ error: voidRes.error }, { status: voidRes.status })
      }
      return NextResponse.json({
        success: true,
        message: 'Status transaksi berhasil diubah menjadi VOIDED',
        transaction: voidRes.transaction,
      })
    }

    // Jika transaksi diubah menjadi COMPLETED (misal admin klik Selesaikan di web),
    // kunci HPP sekarang jika transaksi sebelumnya masih memiliki HPP 0, dan tambah poin member
    if (status === 'COMPLETED') {
      const currentTx = await prisma.transaction.findUnique({
        where: { id },
        include: { items: { include: { product: true } } },
      })
      if (currentTx) {
        for (const item of currentTx.items) {
          if (
            (!item.buyPrice || item.buyPrice === 0) &&
            item.product?.buyPrice &&
            item.product.buyPrice > 0
          ) {
            await prisma.transactionItem.update({
              where: { id: item.id },
              data: { buyPrice: item.product.buyPrice },
            })
          }
        }

        if (currentTx.status !== 'COMPLETED' && currentTx.customerId) {
          const pointsEarned = calculateOrderPoints(currentTx.items)
          if (pointsEarned > 0) {
            await prisma.customer.update({
              where: { id: currentTx.customerId },
              data: { points: { increment: pointsEarned } },
            })
          }
        }
      }
    }

    const updated = await prisma.transaction.update({
      where: { id },
      data: { status },
      include: {
        items: true,
        customer: true,
      },
    })

    return NextResponse.json({
      success: true,
      message: `Status transaksi berhasil diubah menjadi ${status}`,
      transaction: updated,
    })
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to update' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireSession()
  if (error) return error

  try {
    const { id } = await params
    const result = await prisma.$transaction(async (tx) => {
      const found = await tx.transaction.findUnique({
        where: { id },
        include: { items: true },
      })

      if (!found) return null

      // Hanya kembalikan stok & poin jika transaksi belum berstatus VOIDED
      if (found.status !== 'VOIDED') {
        await restoreTransactionStock(tx, id, {
          receiptNo: found.receiptNo,
          userId: found.userId,
          customerId: found.customerId,
          previousStatus: found.status,
          waMsgId: found.waMsgId,
          items: found.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          actorUserId: session.user.id,
          logMovement: false,
        })
      }

      await tx.transactionItem.deleteMany({ where: { transactionId: id } })
      await tx.transaction.delete({ where: { id } })
      return true
    })

    if (!result) {
      return NextResponse.json({ error: 'Transaksi tidak ditemukan' }, { status: 404 })
    }

    return NextResponse.json({ success: true, message: 'Transaksi berhasil dihapus' })
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to delete' }, { status: 500 })
  }
}
