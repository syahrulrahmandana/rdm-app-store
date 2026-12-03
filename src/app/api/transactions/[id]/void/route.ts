import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-auth'
import { voidTransactionById } from '@/lib/transaction-void'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireSession()
  if (error) return error

  try {
    const { id } = await params
    const body = await request.json()
    const { reason, userId } = body

    if (!reason || !String(reason).trim()) {
      return NextResponse.json(
        { error: 'Alasan pembatalan harus diisi' },
        { status: 400 }
      )
    }

    const voidRes = await voidTransactionById(id, {
      reason: String(reason),
      actorUserId: userId || session.user.id,
    })

    if (!voidRes.ok) {
      return NextResponse.json({ error: voidRes.error }, { status: voidRes.status })
    }

    return NextResponse.json({ message: 'Transaksi berhasil dibatalkan' })
  } catch (error) {
    console.error('Void transaction error:', error)
    return NextResponse.json(
      { error: 'Gagal membatalkan transaksi' },
      { status: 500 }
    )
  }
}
