import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'

export const dynamic = 'force-dynamic'

export async function GET() {
  const { error } = await requireSession(['ADMIN', 'OWNER'])
  if (error) return error

  try {
    const [store, categories, products, customers, suppliers, transactions, stockMovements] =
      await Promise.all([
        prisma.store.findUnique({
          where: { id: 'store-1' },
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
            taxRate: true,
            receiptPrefix: true,
            receiptFooter: true,
            updatedAt: true,
          },
        }),
        prisma.category.findMany({ orderBy: { name: 'asc' } }),
        prisma.product.findMany({ orderBy: { name: 'asc' } }),
        prisma.customer.findMany({ orderBy: { name: 'asc' } }),
        prisma.supplier.findMany({ orderBy: { company: 'asc' } }),
        prisma.transaction.findMany({
          include: { items: true },
          orderBy: { createdAt: 'desc' },
          take: 1000,
        }),
        prisma.stockMovement.findMany({
          orderBy: { createdAt: 'desc' },
          take: 1000,
        }),
      ])

    const payload = {
      exportedAt: new Date().toISOString(),
      store,
      categories,
      products,
      customers,
      suppliers,
      transactions,
      stockMovements,
    }

    const fileName = `rdm-backup-${new Date().toISOString().slice(0, 10)}.json`
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    console.error('Export backup error:', err)
    return NextResponse.json({ error: 'Gagal mengekspor cadangan database' }, { status: 500 })
  }
}
