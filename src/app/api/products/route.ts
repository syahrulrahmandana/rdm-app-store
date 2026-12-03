import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const { error } = await requireSession()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search') || ''
    const categoryId = searchParams.get('categoryId') || ''
    const page = parseInt(searchParams.get('page') || '1')
    const limit = parseInt(searchParams.get('limit') || '50')
    const sortBy = searchParams.get('sortBy') || 'createdAt'
    const sortDir = searchParams.get('sortDir') || 'desc'

    const where: any = { isActive: true }

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { sku: { contains: search } },
        { barcode: { contains: search } },
      ]
    }

    if (categoryId) {
      where.categoryId = categoryId
    }

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          category: true,
          _count: {
            select: {
              digitalAccounts: {
                where: { status: 'AVAILABLE' },
              },
            },
          },
        },
        orderBy: { [sortBy]: sortDir },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.product.count({ where }),
    ])

    return NextResponse.json(
      {
        products,
        total,
        page,
        totalPages: Math.ceil(total / limit),
      },
      {
        headers: {
          'Cache-Control': 'private, no-store',
        },
      }
    )
  } catch (error) {
    console.error('Products GET error:', error)
    return NextResponse.json({ error: 'Failed to fetch products' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireSession()
  if (error) return error

  try {
    const body = await request.json()
    const parsedStock = parseInt(body.stock, 10)
    const parsedMinStock = parseInt(body.minStock, 10)
    const manageStock = body.manageStock !== undefined ? Boolean(body.manageStock) : true

    const product = await prisma.product.create({
      data: {
        name: body.name,
        sku: body.sku,
        barcode: body.barcode || null,
        categoryId: body.categoryId || null,
        buyPrice: parseFloat(body.buyPrice) || 0,
        sellPrice: parseFloat(body.sellPrice) || 0,
        stock: manageStock ? (Number.isNaN(parsedStock) ? 0 : parsedStock) : 0,
        minStock: manageStock ? (Number.isNaN(parsedMinStock) ? 5 : parsedMinStock) : 0,
        unit: body.unit || 'pcs',
        image: body.image || null,
        snk: body.snk ? String(body.snk).trim() : null,
        manageStock,
      },
      include: { category: true },
    })

    // Create stock movement for initial stock using a valid User ID
    if (product.manageStock && product.stock > 0) {
      let validUserId =
        body.userId && body.userId !== 'system' ? String(body.userId) : session.user.id
      if (validUserId) {
        const userExists = await prisma.user.findUnique({
          where: { id: validUserId },
          select: { id: true },
        })
        if (!userExists) validUserId = ''
      }
      if (!validUserId) {
        const fallbackUser = await prisma.user.findFirst({
          where: { isActive: true },
          select: { id: true },
        })
        validUserId = fallbackUser?.id || ''
      }

      if (validUserId) {
        await prisma.stockMovement.create({
          data: {
            productId: product.id,
            type: 'IN',
            quantity: product.stock,
            note: 'Stok awal produk',
            userId: validUserId,
          },
        })
      }
    }

    return NextResponse.json(product, { status: 201 })
  } catch (error: any) {
    console.error('Products POST error:', error)
    if (error.code === 'P2002') {
      return NextResponse.json({ error: 'SKU atau barcode sudah digunakan' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to create product' }, { status: 500 })
  }
}
