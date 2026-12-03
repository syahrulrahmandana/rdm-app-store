import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'

export const dynamic = 'force-dynamic'

export async function GET() {
  const { session, error } = await requireSession()
  if (error) return error

  try {
    let store = await prisma.store.findUnique({
      where: { id: 'store-1' },
    })

    // If store-1 doesn't exist yet, create it with defaults
    if (!store) {
      store = await prisma.store.create({
        data: {
          id: 'store-1',
          name: 'RDM APP STORE',
          phone: '08123456789',
          address: 'Jl. Merdeka No. 123, Jakarta',
          taxRate: 0,
        },
      })
    }

    const role = (session.user.role || '').toUpperCase()
    const canViewApiKey = role === 'ADMIN' || role === 'OWNER'

    return NextResponse.json({
      ...store,
      geminiApiKey: canViewApiKey ? store.geminiApiKey : null,
    })
  } catch (error) {
    console.error('Settings GET error:', error)
    return NextResponse.json({ error: 'Failed to fetch settings' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const { error } = await requireSession(['ADMIN', 'OWNER'])
  if (error) return error

  try {
    const body = await request.json()

    if (!body.name) {
      return NextResponse.json({ error: 'Nama toko wajib diisi' }, { status: 400 })
    }

    const store = await prisma.store.upsert({
      where: { id: 'store-1' },
      update: {
        name: body.name,
        phone: body.phone || null,
        address: body.address || null,
        taxRate: parseFloat(body.taxRate) || 0,
        geminiApiKey: body.geminiApiKey !== undefined ? (body.geminiApiKey || null) : undefined,
      },
      create: {
        id: 'store-1',
        name: body.name,
        phone: body.phone || null,
        address: body.address || null,
        taxRate: parseFloat(body.taxRate) || 0,
        geminiApiKey: body.geminiApiKey || null,
      },
    })

    return NextResponse.json(store)
  } catch (error) {
    console.error('Settings PUT error:', error)
    return NextResponse.json({ error: 'Failed to save settings' }, { status: 500 })
  }
}
