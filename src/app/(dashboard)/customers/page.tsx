'use client'

import { useState, useEffect } from 'react'
import { HiOutlineUserPlus, HiOutlineTrash, HiOutlineMagnifyingGlass, HiOutlinePencilSquare } from 'react-icons/hi2'
import toast from 'react-hot-toast'

interface Customer {
  id: string
  name: string
  phone: string
  email: string
  points: number
  address: string
}

export default function CustomersPage() {
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<'points' | 'name'>('points')
  const [customers, setCustomers] = useState<Customer[]>([])
  const [loading, setLoading] = useState(true)

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)

  // Form states
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [points, setPoints] = useState(0)
  const [address, setAddress] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const fetchCustomers = async () => {
    try {
      const res = await fetch('/api/customers')
      const data = await res.json()
      if (res.ok) {
        setCustomers(data)
      } else {
        toast.error(data.error || 'Gagal memuat pelanggan')
      }
    } catch {
      toast.error('Kesalahan koneksi saat memuat pelanggan')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
      ; (async () => {
        try {
          const res = await fetch('/api/customers')
          const data = await res.json()
          if (!active) return
          if (res.ok) {
            setCustomers(data)
          } else {
            toast.error(data.error || 'Gagal memuat pelanggan')
          }
        } catch {
          if (active) toast.error('Kesalahan koneksi saat memuat pelanggan')
        } finally {
          if (active) setLoading(false)
        }
      })()
    return () => {
      active = false
    }
  }, [])

  const handleOpenAddModal = () => {
    setEditingCustomer(null)
    setName('')
    setPhone('')
    setEmail('')
    setPoints(0)
    setAddress('')
    setIsModalOpen(true)
  }

  const handleOpenEditModal = (c: Customer) => {
    setEditingCustomer(c)
    setName(c.name)
    setPhone(c.phone || '')
    setEmail(c.email || '')
    setPoints(c.points || 0)
    setAddress(c.address || '')
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name) {
      toast.error('Nama member wajib diisi')
      return
    }

    try {
      setSubmitting(true)
      const method = editingCustomer ? 'PUT' : 'POST'
      const url = editingCustomer ? `/api/customers/${editingCustomer.id}` : '/api/customers'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, email, points, address }),
      })

      const data = await res.json()
      if (res.ok) {
        toast.success(editingCustomer ? 'Member berhasil diupdate!' : 'Member berhasil ditambahkan!')
        setIsModalOpen(false)
        fetchCustomers()
      } else {
        toast.error(data.error || 'Gagal menyimpan data member')
      }
    } catch (err) {
      toast.error('Kesalahan koneksi saat menyimpan data')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Apakah Anda yakin ingin menghapus member ini?')) {
      return
    }

    try {
      const res = await fetch(`/api/customers/${id}`, {
        method: 'DELETE',
      })
      const data = await res.json()
      if (res.ok) {
        toast.success('Member berhasil dihapus')
        fetchCustomers()
      } else {
        toast.error(data.error || 'Gagal menghapus member')
      }
    } catch (e) {
      toast.error('Kesalahan koneksi saat menghapus member')
    }
  }

  const normalizedSearch = search.trim().toLowerCase()
  const searchDigits = search.replace(/\D/g, '')
  const normalizedSearchPhone =
    searchDigits.startsWith('0') && searchDigits.length >= 9
      ? `62${searchDigits.slice(1)}`
      : searchDigits

  const filtered = customers
    .filter((c) => {
      if (!normalizedSearch) return true
      const nameMatch = c.name.toLowerCase().includes(normalizedSearch)
      const phoneRaw = (c.phone || '').toLowerCase()
      const phoneMatch =
        phoneRaw.includes(normalizedSearch) ||
        (normalizedSearchPhone.length > 0 && phoneRaw.includes(normalizedSearchPhone))
      return nameMatch || phoneMatch
    })
    .sort((a, b) => {
      if (sortBy === 'points') {
        return (b.points || 0) - (a.points || 0) || a.name.localeCompare(b.name)
      }
      return a.name.localeCompare(b.name)
    })

  if (loading) {
    return (
      <div className="animate-fade-in" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
        <div style={{ color: 'var(--text-muted)' }}>Memuat data pelanggan...</div>
      </div>
    )
  }

  return (
    <div className="animate-fade-in">
      <div className="page-toolbar">
        <div>
          <h2 className="page-title">Manajemen Pelanggan</h2>
          <p className="page-subtitle">Kelola database member pelanggan dan poin loyalitas mereka</p>
        </div>
        <button className="btn btn-primary" onClick={handleOpenAddModal}>
          <HiOutlineUserPlus size={16} /> Tambah Member
        </button>
      </div>

      <div className="card" style={{ padding: 16, marginBottom: 20, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="search-box" style={{ flex: 1, minWidth: 220 }}>
          <HiOutlineMagnifyingGlass className="search-box-icon" />
          <input
            type="text"
            className="input"
            placeholder="Cari nama atau nomor WA/HP..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="select"
          style={{ minWidth: 180, maxWidth: 220 }}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'points' | 'name')}
          aria-label="Urutkan pelanggan"
        >
          <option value="points">🏆 Poin Tertinggi</option>
          <option value="name">🔤 Nama (A-Z)</option>
        </select>
      </div>

      <div className="table-container">
        <table className="table">
          <thead>
            <tr>
              <th>Pelanggan</th>
              <th>Telepon / Email</th>
              <th>Alamat</th>
              <th>Loyalitas Poin</th>
              <th style={{ textAlign: 'right' }}>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c, idx) => (
              <tr key={c.id}>
                <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {sortBy === 'points' && !normalizedSearch && c.points > 0 && idx < 3 && (
                      <span title={`Peringkat #${idx + 1}`}>
                        {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'}
                      </span>
                    )}
                    <span>{c.name}</span>
                  </div>
                </td>
                <td>
                  <div>{c.phone || '-'}</div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{c.email || '-'}</span>
                </td>
                <td>{c.address || '-'}</td>
                <td>
                  <span className={`badge ${c.points > 0 ? 'badge-purple' : ''}`}>{c.points} Poin</span>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button className="btn btn-icon btn-ghost" style={{ color: 'var(--accent-blue)' }} onClick={() => handleOpenEditModal(c)}>
                      <HiOutlinePencilSquare size={16} />
                    </button>
                    <button className="btn btn-icon btn-ghost" style={{ color: 'var(--accent-red)' }} onClick={() => handleDelete(c.id)}>
                      <HiOutlineTrash size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                  Tidak ada member pelanggan ditemukan.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Tambah/Edit Pelanggan */}
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content animate-slide-up" style={{ maxWidth: 500 }}>
            <div className="modal-header">
              <h3 style={{ fontSize: 18, fontWeight: 700 }}>
                {editingCustomer ? 'Ubah Member' : 'Tambah Member Baru'}
              </h3>
              <button className="btn btn-icon btn-ghost" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body form-grid">
                <div className="input-group" style={{ gridColumn: 'span 2' }}>
                  <label className="input-label">Nama Lengkap Member *</label>
                  <input type="text" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Contoh: Budi Santoso" required />
                </div>
                <div className="input-group">
                  <label className="input-label">No. Telepon / WhatsApp</label>
                  <input type="text" className="input font-mono" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Contoh: 081234567" />
                </div>
                <div className="input-group">
                  <label className="input-label">Email Member</label>
                  <input type="email" className="input font-mono" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Contoh: member@email.com" />
                </div>
                <div className="input-group" style={{ gridColumn: 'span 2' }}>
                  <label className="input-label">Poin Loyalitas Awal</label>
                  <input type="number" className="input font-mono" value={points} onChange={(e) => setPoints(parseInt(e.target.value) || 0)} />
                </div>
                <div className="input-group" style={{ gridColumn: 'span 2' }}>
                  <label className="input-label">Alamat Rumah</label>
                  <textarea className="input" style={{ minHeight: 70, resize: 'vertical' }} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Alamat lengkap..." />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setIsModalOpen(false)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Menyimpan...' : 'Simpan Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
