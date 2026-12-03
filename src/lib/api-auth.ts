import { getServerSession, type Session } from 'next-auth'
import { NextResponse } from 'next/server'
import { authOptions } from './auth'

type AuthResult =
  | { session: Session; error: null }
  | { session: null; error: NextResponse }

/**
 * Memastikan request berasal dari pengguna yang sudah login, dan opsional memvalidasi role.
 */
export async function requireSession(allowedRoles?: string[]): Promise<AuthResult> {
  const session = await getServerSession(authOptions)

  if (!session?.user) {
    return {
      session: null,
      error: NextResponse.json(
        { error: 'Unauthorized: Silakan login terlebih dahulu' },
        { status: 401 }
      ),
    }
  }

  if (allowedRoles && allowedRoles.length > 0) {
    const role = (session.user.role || '').toUpperCase()
    if (!allowedRoles.includes(role)) {
      return {
        session: null,
        error: NextResponse.json(
          { error: 'Forbidden: Hak akses tidak mencukupi' },
          { status: 403 }
        ),
      }
    }
  }

  return { session, error: null }
}
