import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requireSession } from '@/lib/api-auth'
import { findCustomerByPhone, normalizePhone } from '@/lib/customer-points'

export const dynamic = 'force-dynamic'

export async function GET() {
  const { error } = await requireSession()
  if (error) return error

  try {
    const customers = await prisma.customer.findMany({
      orderBy: [{ points: 'desc' }, { name: 'asc' }],
    })
    return NextResponse.json(customers)
  } catch (error) {
    console.error('Customers GET error:', error)
    return NextResponse.json({ error: 'Failed to fetch customers' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const { error } = await requireSession()
  if (error) return error

  try {
    const body = await request.json()
    
    if (!body.name) {
      return NextResponse.json({ error: 'Nama pelanggan wajib diisi' }, { status: 400 })
    }

    const cleanPhone = normalizePhone(body.phone)
    if (cleanPhone) {
      const existing = await findCustomerByPhone(prisma, cleanPhone)
      if (existing) {
        return NextResponse.json(
          { error: `Nomor HP/WA ini sudah terdaftar atas nama "${existing.name}"` },
          { status: 400 }
        )
      }
    }

    const customer = await prisma.customer.create({
      data: {
        name: body.name,
        phone: cleanPhone || null,
        email: body.email || null,
        address: body.address || null,
        points: parseInt(body.points) || 0,
      },
    })

    return NextResponse.json(customer, { status: 201 })
  } catch (error) {
    console.error('Customers POST error:', error)
    return NextResponse.json({ error: 'Failed to create customer' }, { status: 500 })
  }
}
