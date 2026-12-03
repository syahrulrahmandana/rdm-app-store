import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'

export async function GET() {
  const { error } = await requireSession()
  if (error) return error

  try {
    const categories = await prisma.category.findMany({
      include: { _count: { select: { products: true } } },
      orderBy: { name: 'asc' },
    })
    return NextResponse.json(categories, {
      headers: {
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch categories' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const { error } = await requireSession()
  if (error) return error

  try {
    const body = await request.json()
    const category = await prisma.category.create({
      data: {
        name: body.name,
        description: body.description || null,
        icon: body.icon || '📦',
        color: body.color || '#3B82F6',
        image: body.image || null,
      },
    })
    return NextResponse.json(category, { status: 201 })
  } catch (error: any) {
    if (error.code === 'P2002') {
      return NextResponse.json({ error: 'Nama kategori sudah ada' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to create category' }, { status: 500 })
  }
}
