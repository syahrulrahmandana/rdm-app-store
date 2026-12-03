'use client'

import { useState, useEffect, useCallback } from 'react'
import { formatCurrency } from '@/lib/utils'
import {
  HiOutlinePlus,
  HiOutlinePencilSquare,
  HiOutlineTrash,
  HiOutlineMagnifyingGlass,
  HiOutlineFolderOpen,
  HiOutlineFolder
} from 'react-icons/hi2'
import toast from 'react-hot-toast'

interface Product {
  id: string
  name: string
  sku: string
  barcode: string | null
  buyPrice: number
  sellPrice: number
  stock: number
  minStock: number
  unit: string
  categoryId: string | null
  category?: { id?: string; name: string; image?: string | null; icon?: string | null; color?: string | null } | null
  manageStock: boolean
  image?: string | null
  snk?: string | null
  _count?: {
    digitalAccounts: number
  }
}

interface Category {
  id: string
  name: string
  icon: string | null
  color: string | null
  image?: string | null
  description: string | null
  _count?: {
    products: number
  }
}

const EMOJI_PRESETS = ['📦', '🍔', '🥤', '🔌', '👕', '💊', '📚', '💄', '⚙️', '🎮']
const COLOR_PRESETS = [
  '#3B82F6', // Blue
  '#10B981', // Green
  '#EF4444', // Red
  '#F59E0B', // Orange
  '#8B5CF6', // Purple
  '#EC4899', // Pink
  '#64748B'  // Slate
]

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)

  // Product Form states
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [barcode, setBarcode] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [buyPrice, setBuyPrice] = useState(0)
  const [sellPrice, setSellPrice] = useState(0)
  const [stock, setStock] = useState(0)
  const [minStock, setMinStock] = useState(5)
  const [unit, setUnit] = useState('pcs')
  const [manageStock, setManageStock] = useState(true)
  const [image, setImage] = useState<string | null>(null)
  const [snk, setSnk] = useState('')

  // Digital Accounts Vault Modal states
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false)
  const [selectedProductForAccounts, setSelectedProductForAccounts] = useState<Product | null>(null)
  const [digitalAccounts, setDigitalAccounts] = useState<any[]>([])
  const [loadingAccounts, setLoadingAccounts] = useState(false)
  const [newAccountsText, setNewAccountsText] = useState('')
  const [isSavingAccounts, setIsSavingAccounts] = useState(false)

  // Category Management Modal states
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false)
  const [catName, setCatName] = useState('')
  const [catDesc, setCatDesc] = useState('')
  const [catIcon, setCatIcon] = useState('📦')
  const [catColor, setCatColor] = useState('#3B82F6')
  const [catImage, setCatImage] = useState<string | null>(null)
  const [isSubmittingCat, setIsSubmittingCat] = useState(false)
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)

  const fetchProducts = useCallback(async () => {
    try {
      const res = await fetch(`/api/products?search=${encodeURIComponent(search)}&categoryId=${selectedCategory}`)
      const data = await res.json()
      if (data.products) {
        setProducts(data.products)
      }
    } catch {
      toast.error('Gagal mengambil data produk')
    } finally {
      setLoading(false)
    }
  }, [search, selectedCategory])

  const fetchCategories = useCallback(async () => {
    try {
      const res = await fetch('/api/categories')
      const data = await res.json()
      if (Array.isArray(data)) setCategories(data)
    } catch (e) {
      console.error(e)
    }
  }, [])

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const res = await fetch(`/api/products?search=${encodeURIComponent(search)}&categoryId=${selectedCategory}`)
        const data = await res.json()
        if (active && data.products) {
          setProducts(data.products)
        }
      } catch {
        if (active) toast.error('Gagal mengambil data produk')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [search, selectedCategory])

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const res = await fetch('/api/categories')
        const data = await res.json()
        if (active && Array.isArray(data)) setCategories(data)
      } catch (e) {
        console.error(e)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const handleOpenAdd = () => {
    setEditingProduct(null)
    setName('')
    setSku(`PRD-${Math.floor(Math.random() * 90000) + 10000}`)
    setBarcode('')
    setCategoryId('')
    setBuyPrice(0)
    setSellPrice(0)
    setStock(0)
    setMinStock(5)
    setUnit('pcs')
    setManageStock(true)
    setImage(null)
    setSnk('')
    setIsModalOpen(true)
  }

  const handleOpenEdit = (product: Product) => {
    setEditingProduct(product)
    setName(product.name)
    setSku(product.sku)
    setBarcode(product.barcode || '')
    setCategoryId(product.categoryId || '')
    setBuyPrice(product.buyPrice)
    setSellPrice(product.sellPrice)
    setStock(product.stock)
    setMinStock(product.minStock)
    setUnit(product.unit)
    setManageStock(product.manageStock ?? true)
    setImage(product.image || null)
    setSnk(product.snk || '')
    setIsModalOpen(true)
  }

  const handleOpenAccountModal = async (product: Product) => {
    setSelectedProductForAccounts(product)
    setNewAccountsText('')
    setIsAccountModalOpen(true)
    fetchDigitalAccounts(product.id)
  }

  const fetchDigitalAccounts = async (productId: string) => {
    setLoadingAccounts(true)
    try {
      const res = await fetch(`/api/products/${productId}/accounts`)
      const data = await res.json()
      if (res.ok) {
        setDigitalAccounts(data.accounts || [])
      } else {
        toast.error(data.error || 'Gagal memuat akun')
      }
    } catch (err) {
      toast.error('Gagal mengambil data akun digital')
    } finally {
      setLoadingAccounts(false)
    }
  }

  const handleSaveDigitalAccounts = async () => {
    if (!selectedProductForAccounts) return
    if (!newAccountsText.trim()) {
      toast.error('Mohon masukkan minimal 1 akun')
      return
    }

    setIsSavingAccounts(true)
    try {
      const res = await fetch(`/api/products/${selectedProductForAccounts.id}/accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: newAccountsText }),
      })
      const data = await res.json()
      if (res.ok) {
        toast.success(data.message || 'Akun berhasil ditambahkan!')
        setNewAccountsText('')
        fetchDigitalAccounts(selectedProductForAccounts.id)
        fetchProducts() // refresh stock count on table
      } else {
        toast.error(data.error || 'Gagal menambahkan akun')
      }
    } catch (err) {
      toast.error('Terjadi kesalahan')
    } finally {
      setIsSavingAccounts(false)
    }
  }

  const handleDeleteDigitalAccount = async (accountId: string) => {
    if (!selectedProductForAccounts) return
    if (!confirm('Hapus akun ini dari stok?')) return

    try {
      const res = await fetch(
        `/api/products/${selectedProductForAccounts.id}/accounts?accountId=${accountId}`,
        { method: 'DELETE' }
      )
      const data = await res.json()
      if (res.ok) {
        toast.success('Akun dihapus dari stok')
        fetchDigitalAccounts(selectedProductForAccounts.id)
        fetchProducts()
      } else {
        toast.error(data.error || 'Gagal menghapus akun')
      }
    } catch (err) {
      toast.error('Terjadi kesalahan')
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Apakah Anda yakin ingin menghapus produk ini?')) return

    try {
      const res = await fetch(`/api/products/${id}`, { method: 'DELETE' })
      if (res.ok) {
        toast.success('Produk berhasil dihapus')
        fetchProducts()
      } else {
        toast.error('Gagal menghapus produk')
      }
    } catch (e) {
      toast.error('Terjadi kesalahan')
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const payload = {
      name,
      sku,
      barcode: barcode || null,
      categoryId: categoryId || null,
      buyPrice,
      sellPrice,
      stock: manageStock ? stock : 0,
      minStock: manageStock ? minStock : 0,
      unit,
      manageStock,
      image,
      snk: snk ? snk.trim() : null,
    }

    try {
      const url = editingProduct ? `/api/products/${editingProduct.id}` : '/api/products'
      const method = editingProduct ? 'PUT' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await res.json()
      if (res.ok) {
        toast.success(editingProduct ? 'Produk diperbarui' : 'Produk ditambahkan')
        setIsModalOpen(false)
        fetchProducts()
      } else {
        toast.error(data.error || 'Gagal menyimpan produk')
      }
    } catch (e) {
      toast.error('Terjadi kesalahan')
    }
  }

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!catName.trim()) {
      toast.error('Nama kategori harus diisi')
      return
    }

    setIsSubmittingCat(true)
    try {
      const url = editingCategory ? `/api/categories/${editingCategory.id}` : '/api/categories'
      const method = editingCategory ? 'PUT' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: catName,
          description: catDesc || null,
          icon: catIcon,
          color: catColor,
          image: catImage || null,
        }),
      })

      const data = await res.json()
      if (res.ok) {
        toast.success(editingCategory ? 'Kategori berhasil diubah' : 'Kategori berhasil ditambahkan')
        setCatName('')
        setCatDesc('')
        setCatIcon('📦')
        setCatColor('#3B82F6')
        setCatImage(null)
        setEditingCategory(null)
        fetchCategories()
        fetchProducts() // refresh categories on products list dropdown
      } else {
        toast.error(data.error || 'Gagal menyimpan kategori')
      }
    } catch (e) {
      toast.error('Terjadi kesalahan')
    } finally {
      setIsSubmittingCat(false)
    }
  }

  const handleDeleteCategory = async (id: string, name: string, count: number) => {
    let confirmMsg = `Apakah Anda yakin ingin menghapus kategori "${name}"?`
    if (count > 0) {
      confirmMsg = `Kategori "${name}" memiliki ${count} produk. Jika dihapus, produk-produk tersebut akan dipindahkan ke kategori "Umum". Apakah Anda yakin?`
    }
    if (!confirm(confirmMsg)) return

    try {
      const res = await fetch(`/api/categories/${id}`, {
        method: 'DELETE',
      })

      const data = await res.json()
      if (res.ok) {
        toast.success('Kategori berhasil dihapus')
        if (selectedCategory === id) {
          setSelectedCategory('')
        }
        if (categoryId === id) {
          setCategoryId('')
        }
        fetchCategories()
        fetchProducts()
      } else {
        toast.error(data.error || 'Gagal menghapus kategori')
      }
    } catch (e) {
      toast.error('Terjadi kesalahan')
    }
  }

  return (
    <div className="animate-fade-in">
      <div className="page-toolbar">
        <div>
          <h2 className="page-title">Manajemen Produk</h2>
          <p className="page-subtitle">Kelola, tambah, edit, dan hapus inventori produk Anda</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-ghost"
            onClick={() => setIsCategoryModalOpen(true)}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <HiOutlineFolderOpen size={16} /> Kelola Kategori
          </button>
          <button className="btn btn-primary" onClick={handleOpenAdd}>
            <HiOutlinePlus size={16} /> Tambah Produk
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: 16, marginBottom: 20, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="search-box" style={{ flex: 1 }}>
          <HiOutlineMagnifyingGlass className="search-box-icon" />
          <input
            type="text"
            className="input"
            placeholder="Cari nama, SKU, atau barcode..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="select"
          style={{ minWidth: 150, flex: 1, maxWidth: 250 }}
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
        >
          <option value="">Semua Kategori</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.icon} {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Products Table */}
      {loading ? (
        <div className="skeleton" style={{ height: 400 }} />
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Produk</th>
                <th>SKU / Barcode</th>
                <th>Kategori</th>
                <th>Harga Beli</th>
                <th>Harga Jual</th>
                <th>Stok</th>
                <th style={{ textAlign: 'right' }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      {(() => {
                        const effectiveImg = p.image || p.category?.image
                        if (effectiveImg) {
                          return (
                            <div style={{ width: 40, height: 40, borderRadius: 'var(--radius-md)', overflow: 'hidden', border: '1px solid var(--border-color)', flexShrink: 0 }}>
                              <img src={effectiveImg} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            </div>
                          )
                        }
                        return (
                          <div style={{ width: 40, height: 40, borderRadius: 'var(--radius-md)', background: 'var(--bg-input)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, border: '1px solid var(--border-color)', flexShrink: 0 }}>
                            {p.category?.icon || '📦'}
                          </div>
                        )
                      })()}
                      <div>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{p.name}</div>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Unit: {p.unit}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="font-mono" style={{ fontSize: 13 }}>{p.sku}</div>
                    {p.barcode && <div className="font-mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.barcode}</div>}
                  </td>
                  <td>
                    <span className="badge badge-blue" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {p.category?.image ? (
                        <img src={p.category.image} alt="" style={{ width: 14, height: 14, borderRadius: 2, objectFit: 'cover' }} />
                      ) : (
                        <span>{p.category?.icon || '📦'}</span>
                      )}
                      <span>{p.category?.name || 'Umum'}</span>
                    </span>
                  </td>
                  <td className="font-mono">{formatCurrency(p.buyPrice)}</td>
                  <td className="font-mono" style={{ color: 'var(--accent-green)', fontWeight: 600 }}>
                    {formatCurrency(p.sellPrice)}
                  </td>
                  <td>
                    {p.manageStock ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                        <span className={`badge ${p.stock <= p.minStock ? 'badge-red' : 'badge-green'}`}>
                          {p.stock} {p.unit}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{
                            padding: '3px 8px',
                            fontSize: 11,
                            height: 'auto',
                            color: '#3B82F6',
                            background: 'rgba(59, 130, 246, 0.08)',
                            borderRadius: '4px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                          onClick={() => handleOpenAccountModal(p)}
                          title="Kelola daftar akun digital untuk produk ini"
                        >
                          🔑 Kelola Akun ({p._count?.digitalAccounts ?? p.stock})
                        </button>
                      </div>
                    ) : (
                      <span className="badge badge-blue">
                        Tanpa Stok
                      </span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button className="btn btn-icon btn-ghost" onClick={() => handleOpenEdit(p)}>
                        <HiOutlinePencilSquare size={16} />
                      </button>
                      <button className="btn btn-icon btn-ghost" style={{ color: 'var(--accent-red)' }} onClick={() => handleDelete(p.id)}>
                        <HiOutlineTrash size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {products.length === 0 && (
            <div className="empty-state">
              <div className="empty-state-icon">📦</div>
              <div className="empty-state-title">Produk tidak ditemukan</div>
              <div className="empty-state-desc">Silakan tambahkan produk baru</div>
            </div>
          )}
        </div>
      )}

      {/* Modal Add/Edit */}
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content animate-slide-up" style={{ maxWidth: 600 }}>
            <div className="modal-header">
              <h3 style={{ fontSize: 18, fontWeight: 700 }}>
                {editingProduct ? 'Edit Produk' : 'Tambah Produk Baru'}
              </h3>
              <button className="btn btn-icon btn-ghost" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body form-grid" style={{ gap: 16 }}>
                <div className="input-group" style={{ gridColumn: 'span 2' }}>
                  <label className="input-label">Nama Produk</label>
                  <input
                    type="text"
                    className="input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>

                <div className="input-group">
                  <label className="input-label">SKU</label>
                  <input
                    type="text"
                    className="input"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    required
                  />
                </div>

                <div className="input-group">
                  <label className="input-label">Barcode (Opsional)</label>
                  <input
                    type="text"
                    className="input"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                  />
                </div>

                <div className="input-group">
                  <label className="input-label">Kategori</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <select
                      className="select"
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      style={{ flex: 1 }}
                    >
                      <option value="">Pilih Kategori</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.icon} {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      style={{ flexShrink: 0, width: 42, height: 42 }}
                      onClick={() => setIsCategoryModalOpen(true)}
                      title="Kelola Kategori Baru"
                    >
                      <HiOutlinePlus size={16} />
                    </button>
                  </div>
                </div>

                <div className="input-group">
                  <label className="input-label">Satuan Unit</label>
                  <input
                    type="text"
                    className="input"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    required
                  />
                </div>

                <div className="input-group">
                  <label className="input-label">Harga Beli (Rp)</label>
                  <input
                    type="number"
                    className="input font-mono"
                    value={buyPrice}
                    onChange={(e) => setBuyPrice(parseFloat(e.target.value) || 0)}
                    required
                  />
                </div>

                <div className="input-group">
                  <label className="input-label">Harga Jual (Rp)</label>
                  <input
                    type="number"
                    className="input font-mono"
                    value={sellPrice}
                    onChange={(e) => setSellPrice(parseFloat(e.target.value) || 0)}
                    required
                  />
                </div>

                <div style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0' }}>
                  <input
                    id="product-manage-stock"
                    type="checkbox"
                    checked={manageStock}
                    onChange={(e) => setManageStock(e.target.checked)}
                    style={{ width: 18, height: 18, cursor: 'pointer' }}
                  />
                  <label htmlFor="product-manage-stock" style={{ fontSize: 14, fontWeight: 500, cursor: 'pointer', color: 'var(--text-primary)' }}>
                    Pakai Pengelolaan Stok (Aktifkan untuk memantau sisa stok barang)
                  </label>
                </div>

                <div className="input-group">
                  <label className="input-label" style={{ opacity: manageStock ? 1 : 0.5 }}>Stok Awal</label>
                  <input
                    type="number"
                    className="input"
                    value={manageStock ? stock : 0}
                    onChange={(e) => setStock(parseInt(e.target.value) || 0)}
                    required={manageStock}
                    disabled={!manageStock || !!editingProduct}
                    style={{ opacity: manageStock ? 1 : 0.5 }}
                  />
                </div>

                <div className="input-group">
                  <label className="input-label" style={{ opacity: manageStock ? 1 : 0.5 }}>Stok Minimum Peringatan</label>
                  <input
                    type="number"
                    className="input"
                    value={manageStock ? minStock : 0}
                    onChange={(e) => setMinStock(parseInt(e.target.value) || 0)}
                    required={manageStock}
                    disabled={!manageStock}
                    style={{ opacity: manageStock ? 1 : 0.5 }}
                  />
                </div>

                <div className="input-group" style={{ gridColumn: 'span 2' }}>
                  <label className="input-label">Syarat & Ketentuan (SnK / Aturan Garansi)</label>
                  <textarea
                    className="input"
                    rows={3}
                    value={snk}
                    onChange={(e) => setSnk(e.target.value)}
                    placeholder="Contoh:&#10;• Garansi 30 hari jika ikuti aturan&#10;• Login max 1 device&#10;• Dilarang ubah password/email"
                    style={{ resize: 'vertical', fontFamily: 'inherit', padding: '8px 12px', fontSize: 13 }}
                  />
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    Cukup diisi 1 kali per produk. SnK ini akan otomatis dikirimkan ke WhatsApp Anda saat pesanan diproses.
                  </span>
                </div>

                <div className="input-group" style={{ gridColumn: 'span 2' }}>
                  <label className="input-label">Foto / Gambar Produk</label>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    {image ? (
                      <div style={{ width: 60, height: 60, borderRadius: 'var(--radius-md)', overflow: 'hidden', border: '2px solid var(--primary-color)', flexShrink: 0 }}>
                        <img src={image} alt="Preview Khusus" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      </div>
                    ) : (() => {
                      const selCat = categories.find((c) => c.id === categoryId)
                      if (selCat?.image) {
                        return (
                          <div style={{ width: 60, height: 60, borderRadius: 'var(--radius-md)', overflow: 'hidden', border: '2px dashed var(--accent-green)', flexShrink: 0 }} title={`Mewarisi foto dari kategori ${selCat.name}`}>
                            <img src={selCat.image} alt={selCat.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          </div>
                        )
                      }
                      return null
                    })()}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            if (file) {
                              if (file.size > 2 * 1024 * 1024) {
                                toast.error('Ukuran file maksimal adalah 2MB')
                                return
                              }
                              const reader = new FileReader()
                              reader.onloadend = () => {
                                setImage(reader.result as string)
                              }
                              reader.readAsDataURL(file)
                            }
                          }}
                          className="input"
                          style={{ padding: '6px 12px' }}
                        />
                        {image && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => setImage(null)}
                            style={{ color: 'var(--accent-red)' }}
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {image
                          ? '✅ Menggunakan foto khusus untuk varian produk ini.'
                          : (() => {
                              const selCat = categories.find((c) => c.id === categoryId)
                              if (selCat?.image) {
                                return `✨ Otomatis mewarisi foto dari Kategori "${selCat.name}". Tidak perlu upload lagi kecuali ingin foto berbeda.`
                              }
                              return 'Opsional. Jika foto kategori sudah diatur, produk ini otomatis memakai foto kategorinya.'
                            })()}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setIsModalOpen(false)}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary">
                  Simpan Produk
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Kelola Kategori */}
      {isCategoryModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content animate-slide-up" style={{ maxWidth: 800 }}>
            <div className="modal-header">
              <h3 style={{ fontSize: 18, fontWeight: 700 }}>Kelola Kategori Produk</h3>
              <button className="btn btn-icon btn-ghost" onClick={() => setIsCategoryModalOpen(false)}>×</button>
            </div>
            <div className="modal-body form-grid" style={{ gap: 24 }}>
              {/* Kolom Kiri: Form Tambah Kategori */}
              <div>
                <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 16, color: 'var(--text-primary)' }}>
                  {editingCategory ? `Edit Kategori: ${editingCategory.name}` : 'Tambah Kategori Baru'}
                </h4>
                <form onSubmit={handleCreateCategory} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div className="input-group">
                    <label className="input-label">Nama Kategori</label>
                    <input
                      type="text"
                      className="input"
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                      placeholder="Contoh: Makanan, Minuman, Elektronik"
                      required
                    />
                  </div>

                  <div className="input-group">
                    <label className="input-label">Deskripsi (Opsional)</label>
                    <input
                      type="text"
                      className="input"
                      value={catDesc}
                      onChange={(e) => setCatDesc(e.target.value)}
                      placeholder="Deskripsi singkat..."
                    />
                  </div>

                  <div className="input-group">
                    <label className="input-label">Foto / Gambar Kategori</label>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                      {catImage ? (
                        <div style={{ width: 56, height: 56, borderRadius: 'var(--radius-md)', overflow: 'hidden', border: '2px solid var(--border-active)', flexShrink: 0 }}>
                          <img src={catImage} alt="Preview Kategori" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        </div>
                      ) : (
                        <div style={{ width: 56, height: 56, borderRadius: 'var(--radius-md)', background: `${catColor}20`, border: `2px dashed ${catColor}60`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, flexShrink: 0 }}>
                          {catIcon || '📦'}
                        </div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            if (file) {
                              if (file.size > 2 * 1024 * 1024) {
                                toast.error('Ukuran gambar maksimal 2MB')
                                return
                              }
                              const reader = new FileReader()
                              reader.onloadend = () => {
                                setCatImage(reader.result as string)
                              }
                              reader.readAsDataURL(file)
                            }
                          }}
                          className="input"
                          style={{ padding: '6px 12px', fontSize: 12 }}
                        />
                        {catImage && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => setCatImage(null)}
                            style={{ color: 'var(--accent-red)', alignSelf: 'flex-start', padding: '2px 8px', fontSize: 11 }}
                          >
                            Hapus Foto
                          </button>
                        )}
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          💡 Foto ini otomatis menjadi ikon kategori & foto default semua produk di kategori ini.
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="input-group">
                    <label className="input-label">Ikon / Emoji Preset</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {EMOJI_PRESETS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className="btn btn-ghost"
                          style={{
                            padding: '8px',
                            minWidth: '40px',
                            fontSize: '18px',
                            borderColor: catIcon === emoji ? 'var(--border-active)' : 'var(--border-color)',
                            background: catIcon === emoji ? 'rgba(99, 102, 241, 0.15)' : 'transparent',
                          }}
                          onClick={() => setCatIcon(emoji)}
                        >
                          {emoji}
                        </button>
                      ))}
                      <input
                        type="text"
                        className="input"
                        style={{ width: 60, textAlign: 'center', fontSize: '18px', padding: '6px' }}
                        value={catIcon}
                        onChange={(e) => setCatIcon(e.target.value.substring(0, 4))}
                        placeholder="Custom"
                        title="Masukkan Emoji Custom"
                      />
                    </div>
                  </div>

                  <div className="input-group">
                    <label className="input-label">Warna Tema</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                      {COLOR_PRESETS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '50%',
                            backgroundColor: color,
                            border: catColor === color ? '3px solid white' : '1px solid rgba(0,0,0,0.2)',
                            boxShadow: catColor === color ? '0 0 10px rgba(255,255,255,0.5)' : 'none',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease'
                          }}
                          onClick={() => setCatColor(color)}
                        />
                      ))}
                      <input
                        type="color"
                        style={{
                          width: '32px',
                          height: '32px',
                          padding: '0',
                          border: 'none',
                          borderRadius: '4px',
                          cursor: 'pointer',
                          backgroundColor: 'transparent'
                        }}
                        value={catColor}
                        onChange={(e) => setCatColor(e.target.value)}
                        title="Pilih Warna Custom"
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={isSubmittingCat}>
                      {isSubmittingCat ? 'Menyimpan...' : (editingCategory ? 'Simpan Perubahan' : 'Tambah Kategori')}
                    </button>
                    {editingCategory && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          setEditingCategory(null)
                          setCatName('')
                          setCatDesc('')
                          setCatIcon('📦')
                          setCatColor('#3B82F6')
                          setCatImage(null)
                        }}
                      >
                        Batal
                      </button>
                    )}
                  </div>
                </form>
              </div>

              {/* Kolom Kanan: Daftar Kategori Aktif */}
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 16, color: 'var(--text-primary)' }}>
                  Daftar Kategori ({categories.length})
                </h4>
                <div style={{ overflowY: 'auto', maxHeight: '380px', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }}>
                  {categories.map((c) => {
                    const productCount = c._count?.products || 0;
                    return (
                      <div
                        key={c.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          padding: 12,
                          borderRadius: 'var(--radius-md)',
                          background: 'var(--bg-card)',
                          border: `1px solid ${c.color || 'var(--border-color)'}20`,
                          position: 'relative'
                        }}
                      >
                        {/* Avatar Kategori */}
                        <div
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: '50%',
                            background: `${c.color || '#3b82f6'}20`,
                            color: c.color || '#3b82f6',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 20,
                            flexShrink: 0,
                            overflow: 'hidden'
                          }}
                        >
                          {c.image ? (
                            <img
                              src={c.image}
                              alt={c.name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          ) : (
                            c.icon || '📦'
                          )}
                        </div>

                        {/* Detail Kategori */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                            {c.name}
                            <span
                              style={{
                                fontSize: 10,
                                padding: '2px 6px',
                                borderRadius: 10,
                                background: 'rgba(255,255,255,0.06)',
                                color: 'var(--text-muted)'
                              }}
                            >
                              {productCount} Produk
                            </span>
                          </div>
                          {c.description && (
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {c.description}
                            </div>
                          )}
                        </div>

                        {/* Aksi */}
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-icon btn-ghost"
                            style={{ color: 'var(--accent-blue)' }}
                            onClick={() => {
                              setEditingCategory(c)
                              setCatName(c.name)
                              setCatDesc(c.description || '')
                              setCatIcon(c.icon || '📦')
                              setCatColor(c.color || '#3B82F6')
                              setCatImage(c.image || null)
                            }}
                            title="Edit Kategori"
                          >
                            <HiOutlinePencilSquare size={16} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-icon btn-ghost"
                            style={{ color: 'var(--accent-red)' }}
                            onClick={() => handleDeleteCategory(c.id, c.name, productCount)}
                            title="Hapus Kategori"
                          >
                            <HiOutlineTrash size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {categories.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
                      <HiOutlineFolder size={32} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
                      <div style={{ fontSize: 13 }}>Belum ada kategori. Silakan buat di sebelah kiri.</div>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setIsCategoryModalOpen(false)}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Kelola Stok Akun Digital */}
      {isAccountModalOpen && selectedProductForAccounts && (
        <div className="modal-overlay">
          <div className="modal-content animate-slide-up" style={{ maxWidth: 750 }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                  🔑 Kelola Stok Akun: {selectedProductForAccounts.name}
                </h3>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  Setiap kali ada pesanan di WA dengan command &quot;proses&quot;, 1 akun yang tersedia akan otomatis dikirim ke WA pribadi Anda.
                </p>
              </div>
              <button className="btn btn-icon btn-ghost" onClick={() => setIsAccountModalOpen(false)}>×</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {/* Form Tambah Akun Sekaligus */}
              <div style={{ background: 'var(--bg-secondary)', padding: 16, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                <label className="input-label" style={{ fontWeight: 600, marginBottom: 6 }}>
                  Tambah Stok Akun Sekaligus (1 Baris = 1 Akun)
                </label>
                <textarea
                  className="input font-mono"
                  rows={4}
                  value={newAccountsText}
                  onChange={(e) => setNewAccountsText(e.target.value)}
                  placeholder="Contoh:&#10;user1@gmail.com|pass123&#10;user2@gmail.com|pass456&#10;user3@gmail.com|pass789"
                  style={{ resize: 'vertical', fontSize: 13 }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Tip: Masukkan format login bebas (email|pass, link, kode voucher, dll).
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isSavingAccounts || !newAccountsText.trim()}
                    onClick={handleSaveDigitalAccounts}
                  >
                    {isSavingAccounts ? 'Menyimpan...' : '➕ Masukkan ke Stok'}
                  </button>
                </div>
              </div>

              {/* Daftar Akun yang Ada */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h4 style={{ fontSize: 14, fontWeight: 600 }}>
                    Daftar Akun di Brankas (
                    <span style={{ color: 'var(--accent-green)' }}>
                      {digitalAccounts.filter((a) => a.status === 'AVAILABLE').length} Tersedia
                    </span>
                    {', '}
                    <span style={{ color: 'var(--text-muted)' }}>
                      {digitalAccounts.filter((a) => a.status === 'SOLD').length} Terjual
                    </span>
                    )
                  </h4>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ fontSize: 12, padding: '4px 8px', height: 'auto' }}
                    onClick={() => fetchDigitalAccounts(selectedProductForAccounts.id)}
                  >
                    🔄 Refresh
                  </button>
                </div>

                {loadingAccounts ? (
                  <div className="skeleton" style={{ height: 150 }} />
                ) : digitalAccounts.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)', fontSize: 13 }}>
                    Belum ada akun di dalam stok. Masukkan akun baru pada form di atas.
                  </div>
                ) : (
                  <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                    <table className="table" style={{ fontSize: 13 }}>
                      <thead>
                        <tr>
                          <th>Status</th>
                          <th>Data Akun</th>
                          <th>Waktu</th>
                          <th style={{ textAlign: 'right' }}>Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {digitalAccounts.map((acc) => (
                          <tr key={acc.id} style={{ opacity: acc.status === 'SOLD' ? 0.6 : 1 }}>
                            <td>
                              {acc.status === 'AVAILABLE' ? (
                                <span className="badge badge-green">Tersedia</span>
                              ) : (
                                <span className="badge badge-blue">
                                  Terjual ({acc.transaction?.receiptNo || 'POS'})
                                </span>
                              )}
                            </td>
                            <td className="font-mono" style={{ wordBreak: 'break-all', maxWidth: 280 }}>
                              {acc.accountData}
                            </td>
                            <td style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {new Date(acc.createdAt).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              {acc.status === 'AVAILABLE' && (
                                <button
                                  type="button"
                                  className="btn btn-icon btn-ghost"
                                  style={{ color: 'var(--accent-red)' }}
                                  onClick={() => handleDeleteDigitalAccount(acc.id)}
                                  title="Hapus akun dari stok"
                                >
                                  <HiOutlineTrash size={14} />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setIsAccountModalOpen(false)}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
