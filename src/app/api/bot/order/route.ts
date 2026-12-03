import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { generateReceiptNo } from '@/lib/utils'
import {
  normalizePhone,
  buildPhoneLookup,
  findCustomerByPhone,
  calculateOrderPoints,
  isRealCustomerName,
} from '@/lib/customer-points'
import {
  predictProductWithGemini,
  analyzePaymentProofWithGemini,
  analyzePaymentProofWithAI,
  PaymentAnalysis,
} from '@/lib/gemini-matcher'

// Helper: Ekstraksi kuantitas/jumlah item dari catatan pesanan jika disebutkan
function extractQuantity(text: string): number | null {
  if (!text) return null
  const lower = text.toLowerCase()

  // 1. Pola eksplisit dengan satuan kuantitas (misal: 3x, 3 pcs, 3 akun, 3 slot, 3 paket, 3 buah, 3 biji)
  const unitMatch = lower.match(/\b(\d+)\s*(?:x|pcs|buah|biji|akun|slot|item|paket)\b/i)
  if (unitMatch) {
    const q = parseInt(unitMatch[1], 10)
    if (q >= 1 && q <= 100) return q
  }

  // 2. Pola awalan x: x3, x2, x 5
  const xMatch = lower.match(/\bx\s*(\d+)\b/i)
  if (xMatch) {
    const q = parseInt(xMatch[1], 10)
    if (q >= 1 && q <= 100) return q
  }

  // 3. Pola kata kerja pembelian: beli 3, order 3, ambil 3, pesan 3
  const verbMatch = lower.match(/\b(?:beli|order|pesan|ambil)\s+(\d+)\b/i)
  if (verbMatch) {
    const q = parseInt(verbMatch[1], 10)
    if (q >= 1 && q <= 100) return q
  }

  // 4. Pola angka langsung diikuti nama brand (misal: 3 capcut, 2 netflix, 4 spotify)
  const brandMatch = lower.match(
    /\b(\d+)\s+(?:capcut|netflix|spotify|canva|youtube|yt|alight|am|vidio|viu|wetv|chatgpt|gpt)\b/i
  )
  if (brandMatch) {
    const q = parseInt(brandMatch[1], 10)
    if (q >= 1 && q <= 50) return q
  }

  return null
}

// Helper: Ekstraksi No Faktur dari teks (jika membalas pesan TRANSAKSI PENDING dari bot)
function extractReceiptNo(text: string): string | null {
  if (!text) return null
  const labelMatch = text.match(/(?:No\.?\s*Faktur|Faktur)\s*[:\-]?\s*([A-Z0-9]+-\d{8}-\d{6}-\d{1,6})/i)
  if (labelMatch) return labelMatch[1].trim().toUpperCase()

  const directMatch = text.match(/\b([A-Z]{2,8}-\d{8}-\d{6}-\d{1,6})\b/i)
  return directMatch ? directMatch[1].trim().toUpperCase() : null
}

// Helper: Ekstraksi nominal harga dari teks jika ada (mengabaikan tanggal/tahun & nomor faktur)
function extractPrice(text: string): number | null {
  if (!text) return null

  const cleanedText = text
    .replace(/\b[A-Z]{2,8}-\d{8}-\d{6}-\d{1,6}\b/gi, ' ')
    .replace(/\b(?:tanggal|tgl|jam|waktu)\b[^\n\r]*/gi, ' ')
    .replace(/\b\d{1,2}\s+(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des)\s+\d{4}\b/gi, ' ')
    .replace(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/g, ' ')

  // Cek format k / rb / ribu, misal: 15k, 28k, 15rb, 28 ribu
  const kMatch = cleanedText.match(/\b(\d+)\s*(?:k|rb|ribu)\b/i)
  if (kMatch) {
    return parseInt(kMatch[1], 10) * 1000
  }

  // Cek angka dengan label Rp / format ribuan bertitik / angka murni >= 1000 (bukan tahun 2020-2035 tanpa Rp)
  const rpMatch = cleanedText.match(/(?:rp\.?\s*)(\d{1,3}(?:\.\d{3})+|\d{3,6})\b/i)
  if (rpMatch) {
    const val = parseInt(rpMatch[1].replace(/\./g, ''), 10)
    if (!isNaN(val) && val >= 500) return val
  }

  const numMatch = cleanedText.match(/\b(\d{1,3}(?:\.\d{3})+|\d{4,6})\b/i)
  if (numMatch) {
    const raw = numMatch[1]
    const val = parseInt(raw.replace(/\./g, ''), 10)
    // Hindari angka tahun polos (2024-2035) tanpa titik ribuan atau label Rp
    if (!raw.includes('.') && val >= 2020 && val <= 2035) {
      return null
    }
    if (!isNaN(val) && val >= 1000) return val
  }

  return null
}

// Helper: Deteksi metode pembayaran dari teks / note
function detectPaymentMethod(text: string): string {
  const lower = (text || '').toLowerCase()
  if (lower.includes('gopay')) return 'GOPAY'
  if (lower.includes('dana')) return 'DANA'
  if (lower.includes('ovo')) return 'OVO'
  if (lower.includes('shopee') || lower.includes('spay')) return 'EWALLET'
  if (lower.includes('bca') || lower.includes('bri') || lower.includes('mandiri') || lower.includes('tf') || lower.includes('transfer')) return 'TRANSFER'
  return 'QRIS'
}

// Helper: Normalisasi teks catatan dan durasi (Bahasa Indonesia & English)
function normalizeText(str: string): string {
  if (!str) return ''
  return str.toLowerCase()
    .replace(/[*_~`]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bse\s*tahun\b/gi, '1 tahun')
    .replace(/\bse\s*bulan\b/gi, '1 bulan')
    .replace(/\bse\s*minggu\b/gi, '1 minggu')
    .replace(/\bse\s*hari\b/gi, '1 hari')
    .replace(/\b(\d+)\s*u\s*(\d+)\s*b\b/gi, '$1u $2 bulan')
    .replace(/\b(\d+)\s*u\s*(\d+)\s*m\b/gi, '$1u $2 minggu')
    .replace(/\b(\d+)\s*(?:tahun|thn|th|years?|yr|yrs|y)\b/gi, '$1 tahun')
    .replace(/\b(\d+)\s*(?:bulan|bln|months?|mo|b)\b/gi, '$1 bulan')
    .replace(/\b(\d+)\s*(?:minggu|mgg|mg|weeks?|wk|wks|w)\b/gi, '$1 minggu')
    .replace(/\b(\d+)\s*m\b/gi, '$1 bulan')
    .replace(/\b(\d+)\s*(?:hari|hr|days?|d)\b/gi, '$1 hari')
    .replace(/\s+/g, ' ')
    .trim()
}

// Helper: Ekstraksi durasi dinamis ke dalam jumlah hari standar
function extractDurationInDays(text: string): number | null {
  if (!text) return null
  const norm = normalizeText(text)

  if (/\b(lifetime|selamanya|permanen)\b/i.test(norm)) return 99999

  const yMatch = norm.match(/\b(\d+)\s*tahun\b/i)
  if (yMatch) return parseInt(yMatch[1], 10) * 365

  const mMatch = norm.match(/\b(\d+)\s*bulan\b/i)
  if (mMatch) {
    const m = parseInt(mMatch[1], 10)
    return m === 12 ? 365 : m * 30
  }

  const wMatch = norm.match(/\b(\d+)\s*minggu\b/i)
  if (wMatch) return parseInt(wMatch[1], 10) * 7

  const dMatch = norm.match(/\b(\d+)\s*hari\b/i)
  if (dMatch) return parseInt(dMatch[1], 10)

  return null
}

const BRAND_ALIASES = [
  { key: 'spotify', aliases: ['spotify', 'spoti', 'spot'] },
  { key: 'netflix', aliases: ['netflix', 'netf', 'nf'] },
  { key: 'canva', aliases: ['canva', 'canv'] },
  { key: 'capcut', aliases: ['capcut', 'capc', 'cp'] },
  { key: 'youtube', aliases: ['youtube', 'yt'] },
  { key: 'alight', aliases: ['alight motion', 'alight', 'am'] },
  { key: 'disney', aliases: ['disney', 'hotstar'] },
  { key: 'vidio', aliases: ['vidio'] },
  { key: 'viu', aliases: ['viu'] },
  { key: 'wetv', aliases: ['wetv'] },
  { key: 'bstation', aliases: ['bstation', 'bili'] },
  { key: 'chatgpt', aliases: ['chatgpt', 'gpt'] },
  { key: 'appmusic', aliases: ['apple music', 'appmusic'] },
  { key: 'prime', aliases: ['prime video', 'amazon prime', 'prime'] },
  { key: 'zoom', aliases: ['zoom'] },
  { key: 'picsart', aliases: ['picsart'] },
  { key: 'remini', aliases: ['remini'] },
  { key: 'getcontact', aliases: ['getcontact', 'gtc'] },
  { key: 'dramabox', aliases: ['dramabox'] },
  { key: 'iqiyi', aliases: ['iqiyi'] },
  { key: 'meitu', aliases: ['meitu'] },
  { key: 'loklok', aliases: ['loklok'] },
  { key: 'hbo', aliases: ['hbo'] },
  { key: 'scribd', aliases: ['scribd'] },
  { key: 'lightroom', aliases: ['lightroom'] },
  { key: 'gemini', aliases: ['gemini'] },
]

function hasBrandMatch(pName: string, lowerNote: string): boolean {
  for (const b of BRAND_ALIASES) {
    const productHasBrand = b.aliases.some((a) =>
      a.length <= 4 ? new RegExp(`\\b${a}\\b`, 'i').test(pName) : pName.includes(a)
    )
    const noteHasBrand = b.aliases.some((a) =>
      a.length <= 4 ? new RegExp(`\\b${a}\\b`, 'i').test(lowerNote) : lowerNote.includes(a)
    )
    if (productHasBrand && noteHasBrand) return true
  }
  return false
}

function buildScaledProductName(baseName: string, targetDays: number): string {
  const unitLabel =
    targetDays >= 365 && targetDays % 365 === 0
      ? `${targetDays / 365} TAHUN`
      : targetDays >= 30 && targetDays % 30 === 0
        ? `${targetDays / 30} BULAN`
        : targetDays >= 7 && targetDays % 7 === 0 && targetDays < 30
          ? `${targetDays / 7} MINGGU`
          : `${targetDays} HARI`

  const replaced = baseName.replace(
    /\b(\d+\s*(?:bulan|bln|tahun|thn|minggu|hari|day|days)|1u1b|1u1m|2u1b|2u1m)\b/i,
    unitLabel
  )
  return replaced !== baseName ? replaced : `${baseName} (${unitLabel})`
}

// Helper: Pencocokan Cerdas Kata Kunci Produk (Mendukung Varian Reseller & Kelipatan Durasi Semua Produk)
function matchProductWithDetails(
  note: string,
  price: number | null,
  products: any[],
  isReseller: boolean = false
): { product: any; durationMultiplier: number; scaledName?: string } | null {
  if (!products || products.length === 0) return null

  const lowerNote = normalizeText(note)

  // 1. Cari produk yang namanya persis ada di note
  for (const product of products) {
    const pName = product.name.toLowerCase()
    if (product.sku === 'WA-CUSTOM' || pName.includes('pesanan whatsapp')) continue

    if (lowerNote.includes(pName) || pName.includes(lowerNote.trim())) {
      return { product, durationMultiplier: 1 }
    }
  }

  // 2. Beri skor pencocokan kata kunci merek & durasi
  let bestMatch: any = null
  let highestScore = 0
  let bestScaledCandidate: { product: any; score: number; multiplier: number; scaledName: string } | null = null

  const noteDays = extractDurationInDays(lowerNote)

  for (const product of products) {
    const pName = product.name.toLowerCase()
    if (product.sku === 'WA-CUSTOM' || pName.includes('pesanan whatsapp')) continue

    if (!hasBrandMatch(pName, lowerNote)) {
      continue
    }

    let baseScore = 50

    // Varian paket (Famplan, Individu, 1P1U, 1P2U, dsb)
    const variantTags = ['famplan', 'individu', 'indplan', '1p1u', '1p2u', 'semipriv', 'private', 'sharing', 'head', 'basic', 'standart']
    for (const vt of variantTags) {
      if (lowerNote.includes(vt) && pName.includes(vt)) {
        baseScore += 25
      }
    }

    // Tipe Perangkat (TV vs Mobile vs AllDev)
    const noteHasTv = /\b(tv|smart\s*tv|tv\s*only)\b/i.test(lowerNote)
    const prodHasTv = /\b(tv|smart\s*tv|tv\s*only)\b/i.test(pName)
    const prodHasMobile = /\b(mobile|hp)\b/i.test(pName)
    const noteHasMobile = /\b(mobile|hp|handphone)\b/i.test(lowerNote)

    if (noteHasTv && prodHasTv) {
      baseScore += 35
    } else if (noteHasTv && prodHasMobile) {
      baseScore -= 35
    }

    if (noteHasMobile && prodHasMobile) {
      baseScore += 30
    } else if (noteHasMobile && prodHasTv) {
      baseScore -= 30
    }

    // Tipe Akun (Private vs Sharing)
    const noteHasPriv = /\b(priv|private|1p1u)\b/i.test(lowerNote)
    const prodHasPriv = /\b(priv|private|1p1u)\b/i.test(pName)
    const prodHasSharing = /\b(sharing|share|2u|4u|5u|6u|8u)\b/i.test(pName)
    const noteHasSharing = /\b(sharing|share|2u|4u|5u|6u|8u)\b/i.test(lowerNote)

    if (noteHasPriv && prodHasPriv) {
      baseScore += 25
    } else if (noteHasPriv && prodHasSharing) {
      baseScore -= 35
    }

    if (noteHasSharing && prodHasSharing) {
      baseScore += 25
    } else if (noteHasSharing && prodHasPriv) {
      baseScore -= 35
    }

    if (
      (lowerNote.includes('1u') || lowerNote.includes('1u1b') || lowerNote.includes('1 user')) &&
      pName.includes('1u')
    ) {
      baseScore += 20
    }

    // Reseller preference
    const isProductReseller = pName.includes('reseller')
    if (isReseller && isProductReseller) {
      baseScore += 30
    } else if (!isReseller && isProductReseller) {
      baseScore -= 30
    }

    // Dynamic Duration Matching
    const prodDays = extractDurationInDays(pName)
    let exactScore = baseScore

    if (noteDays !== null && prodDays !== null) {
      if (noteDays === prodDays) {
        exactScore += 45
      } else {
        exactScore -= 50
      }
    } else if (noteDays !== null && prodDays === null) {
      exactScore -= 15
    } else if (noteDays === null && prodDays === 30) {
      exactScore += 2
    }

    const durationMatch = pName.match(/\b(\d+\s*(?:bulan|tahun|hari|minggu)|lifetime)\b/i)
    if (durationMatch && lowerNote.includes(durationMatch[1])) {
      exactScore += 15
    }

    if (price !== null && product.sellPrice === price) {
      exactScore += 25
    }

    if (exactScore > highestScore) {
      highestScore = exactScore
      bestMatch = product
    }

    // Simpan kandidat kelipatan durasi universal (contoh: pesan 2 bulan saat hanya ada 1 bulan)
    if (
      noteDays !== null &&
      prodDays !== null &&
      noteDays > prodDays &&
      noteDays % prodDays === 0
    ) {
      const mult = noteDays / prodDays
      if (mult >= 2 && mult <= 24) {
        let scaleScore = baseScore + (prodDays === 30 ? 15 : 10)
        if (price !== null && product.sellPrice > 0 && product.sellPrice * mult === price) {
          scaleScore += 25
        }
        if (!bestScaledCandidate || scaleScore > bestScaledCandidate.score) {
          bestScaledCandidate = {
            product,
            score: scaleScore,
            multiplier: mult,
            scaledName: buildScaledProductName(product.name, noteDays),
          }
        }
      }
    }
  }

  if (highestScore >= 45 && bestMatch) {
    return { product: bestMatch, durationMultiplier: 1 }
  }

  // Fallback universal kelipatan durasi jika varian persis tidak ada
  if (bestScaledCandidate && bestScaledCandidate.score >= 50) {
    return {
      product: bestScaledCandidate.product,
      durationMultiplier: bestScaledCandidate.multiplier,
      scaledName: bestScaledCandidate.scaledName,
    }
  }

  return null
}

// Helper: Resolusi produk, kelipatan durasi, kuantitas, dan harga (dipakai oleh proses & done direct fallback)
async function resolveOrderProduct(params: {
  note: string
  requestedPrice: number | null
  requestedProductName: string
  allProducts: any[]
  geminiApiKey: string | null
  isResellerOrder: boolean
  paymentAnalysis: PaymentAnalysis | null
  allowAutoCreateProduct: boolean
  adminManualPrice?: number
}) {
  const {
    note,
    requestedProductName,
    allProducts,
    geminiApiKey,
    isResellerOrder,
    paymentAnalysis,
    allowAutoCreateProduct,
    adminManualPrice,
  } = params
  let requestedPrice = params.requestedPrice

  let matchedProduct: any = null
  let aiSuggestedName: string | null = null
  let aiDurationMultiplier = 1
  let aiQuantity: number | null = null
  let aiUnitPrice: number | null = null
  let aiMatchedCatalog = false

  if (geminiApiKey) {
    try {
      const nominalHint = paymentAnalysis?.amount ? `, nominal struk: Rp ${paymentAnalysis.amount}` : ''
      const aiInputText = requestedProductName
        ? `${note} (kandidat: ${requestedProductName}${nominalHint})`
        : (paymentAnalysis?.amount ? `${note} (nominal struk: Rp ${paymentAnalysis.amount})` : note)

      const aiResult = await predictProductWithGemini(
        aiInputText,
        allProducts,
        geminiApiKey,
        isResellerOrder
      )

      if (aiResult && aiResult.confidence >= 0.6) {
        if (aiResult.matchedProduct) {
          matchedProduct = aiResult.matchedProduct
          aiMatchedCatalog = true
          aiDurationMultiplier = aiResult.durationMultiplier || 1
        }
        aiSuggestedName = aiResult.suggestedProductName || null
        aiQuantity = aiResult.quantity || null
        aiUnitPrice = aiResult.extractedUnitPrice || null
        console.log(
          `[Gemini AI Success] Matched: "${matchedProduct?.name || 'CUSTOM'}", Mult: ${aiDurationMultiplier}, Suggested: "${aiSuggestedName}", Qty: ${aiQuantity}, Conf: ${aiResult.confidence} | ${aiResult.reasoning}`
        )
      }
    } catch (aiErr: any) {
      console.warn('[Gemini AI Prediction Warning]:', aiErr.message)
    }
  }

  let ruleDurationMultiplier = 1
  let ruleScaledName: string | undefined

  if (!matchedProduct) {
    const ruleMatch = matchProductWithDetails(
      requestedProductName ? `${requestedProductName} ${note}` : note,
      requestedPrice,
      allProducts,
      isResellerOrder
    )
    if (ruleMatch) {
      matchedProduct = ruleMatch.product
      ruleDurationMultiplier = ruleMatch.durationMultiplier
      ruleScaledName = ruleMatch.scaledName
    }
  }

  if (!matchedProduct && requestedProductName) {
    matchedProduct = allProducts.find(
      (p) => p.name.toLowerCase() === requestedProductName.toLowerCase()
    )

    if (!matchedProduct && allowAutoCreateProduct) {
      const autoSku = 'BOT-' + Math.random().toString(36).substring(2, 8).toUpperCase()
      matchedProduct = await prisma.product.create({
        data: {
          name: requestedProductName,
          sku: autoSku,
          sellPrice: requestedPrice || 0,
          buyPrice: 0,
          unit: 'AKUN',
          stock: 999,
          manageStock: false,
          isActive: true,
        },
      })
    }
  }

  if (!matchedProduct) {
    matchedProduct = await prisma.product.findFirst({
      where: { sku: 'WA-CUSTOM' },
    })

    if (!matchedProduct && allowAutoCreateProduct) {
      matchedProduct = await prisma.product.create({
        data: {
          name: 'PESANAN WHATSAPP (CUSTOM)',
          sku: 'WA-CUSTOM',
          sellPrice: requestedPrice || 0,
          buyPrice: 0,
          unit: 'AKUN',
          stock: 999,
          manageStock: false,
          isActive: true,
        },
      })
    }
  }

  const isCustomFallback = !matchedProduct || matchedProduct.sku === 'WA-CUSTOM'
  const effectiveMultiplier = isCustomFallback
    ? 1
    : (aiMatchedCatalog ? aiDurationMultiplier : ruleDurationMultiplier)

  if (requestedPrice === null && aiUnitPrice && aiUnitPrice > 0) {
    requestedPrice = aiUnitPrice
  }

  const baseUnitPrice = (matchedProduct?.sellPrice || 0) * effectiveMultiplier
  const textQty = extractQuantity(note) || aiQuantity
  const effectiveUnitPrice =
    requestedPrice !== null && requestedPrice > 0
      ? requestedPrice
      : (baseUnitPrice > 0 ? baseUnitPrice : 0)

  let targetQuantity = textQty && textQty >= 1 ? textQty : 1
  let finalUnitPrice = effectiveUnitPrice
  let finalTotalPrice = effectiveUnitPrice * targetQuantity

  if (
    paymentAnalysis?.isValidProof &&
    paymentAnalysis.amount &&
    paymentAnalysis.amount > 0 &&
    !adminManualPrice
  ) {
    const receiptTotal = paymentAnalysis.amount

    if (textQty && textQty >= 2) {
      targetQuantity = textQty
      finalUnitPrice = Math.round(receiptTotal / textQty)
      finalTotalPrice = receiptTotal
    } else if (effectiveUnitPrice > 0) {
      const quotient = Math.floor(receiptTotal / effectiveUnitPrice)
      const remainder = receiptTotal % effectiveUnitPrice

      if (remainder === 0 && quotient >= 2) {
        targetQuantity = quotient
        finalUnitPrice = effectiveUnitPrice
        finalTotalPrice = receiptTotal
      } else {
        targetQuantity = 1
        finalUnitPrice = receiptTotal
        finalTotalPrice = receiptTotal
      }
    } else {
      targetQuantity = 1
      finalUnitPrice = receiptTotal
      finalTotalPrice = receiptTotal
    }
  }

  let finalProductName = matchedProduct?.name || 'PESANAN WHATSAPP (CUSTOM)'
  if (requestedProductName) {
    finalProductName = requestedProductName
  } else if (isCustomFallback) {
    finalProductName = aiSuggestedName || matchedProduct?.name || 'PESANAN WHATSAPP (CUSTOM)'
  } else if (effectiveMultiplier > 1) {
    finalProductName = aiSuggestedName || ruleScaledName || matchedProduct.name
  }

  const effectiveBuyPrice = (matchedProduct?.buyPrice || 0) * effectiveMultiplier

  return {
    matchedProduct,
    finalProductName,
    targetQuantity,
    finalUnitPrice,
    finalTotalPrice,
    effectiveBuyPrice,
  }
}

// Helper: Skor kecocokan transaksi pending saat terdapat beberapa pesanan aktif untuk pelanggan yang sama
function scorePendingTransaction(tx: any, note: string, price: number | null): number {
  const normNote = normalizeText(note)
  const item = tx.items?.[0]
  const txProdName = (item?.productName || '').toLowerCase()
  const txNoteNorm = normalizeText(tx.note || '')
  const txText = `${txProdName} ${txNoteNorm}`

  let score = 0

  // 1. Kecocokan merek & kata kunci produk
  if (hasBrandMatch(txText, normNote)) {
    score += 70
  }

  const stopWords = new Set(['done', 'selesai', 'proses', 'sudah', 'pesanan', 'whatsapp', 'akun', 'beli', 'order', 'reseller', 'bot', 'grup', 'group', 'cek'])
  const noteWords = normNote.split(' ').filter((w) => w.length >= 3 && !stopWords.has(w))
  for (const word of noteWords) {
    if (txProdName.includes(word)) score += 20
    else if (txNoteNorm.includes(word)) score += 10
  }

  // 2. Kecocokan durasi
  const noteDays = extractDurationInDays(normNote)
  const txDays = extractDurationInDays(txText)
  if (noteDays !== null && txDays !== null) {
    if (noteDays === txDays) score += 45
    else score -= 45
  }

  // 3. Kecocokan kuantitas
  const noteQty = extractQuantity(note)
  if (noteQty !== null && item?.quantity === noteQty) {
    score += 20
  }

  // 4. Kecocokan nominal harga
  if (price !== null && price > 0) {
    if (tx.total === price) score += 55
    else if (item?.price === price) score += 40
  }

  return score
}

// Helper: Cari transaksi target secara akurat (ReceiptNo -> WhatsApp MsgID -> Skor Konteks Pending Pelanggan)
async function findTargetTransaction(params: {
  receiptNo: string | null
  quotedMsgId: string | null
  customerId: string | null
  cleanPhone: string
  note: string
  price: number | null
  isBotReceipt: boolean
  statuses: string[]
}) {
  const { receiptNo, quotedMsgId, customerId, cleanPhone, note, price, isBotReceipt, statuses } = params

  // Prioritas 1: Nomor Faktur eksplisit (baik dari payload maupun teks quote bot TRANSAKSI PENDING)
  if (receiptNo) {
    const byReceipt = await prisma.transaction.findFirst({
      where: { receiptNo },
      include: { items: true, customer: true },
    })
    if (byReceipt) {
      return { tx: byReceipt, matchedBy: 'receiptNo' as const }
    }
  }

  // Prioritas 2: ID Pesan WhatsApp yang dibalas (menjamin urutan tepat saat 3+ bukti bayar diproses bersamaan)
  if (quotedMsgId) {
    for (const st of statuses) {
      const byMsgId = await prisma.transaction.findFirst({
        where: { waMsgId: quotedMsgId, status: st },
        orderBy: { createdAt: 'desc' },
        include: { items: true, customer: true },
      })
      if (byMsgId) {
        return { tx: byMsgId, matchedBy: 'waMsgId' as const }
      }
    }

    // Idempotensi: jika pesan WA yang sama sudah COMPLETED/VOIDED (mis. double-trigger 4 detik kemudian),
    // kembalikan transaksi tersebut agar tidak membuat transaksi ganda atau error palsu!
    const byMsgIdExisting = await prisma.transaction.findFirst({
      where: { waMsgId: quotedMsgId },
      orderBy: { createdAt: 'desc' },
      include: { items: true, customer: true },
    })
    if (byMsgIdExisting) {
      return { tx: byMsgIdExisting, matchedBy: 'waMsgId_existing' as const }
    }
  }

  // Jangan gunakan fallback nomor telepon bot saat admin membalas pesan bot TRANSAKSI PENDING
  if (isBotReceipt) {
    return null
  }

  // Prioritas 3: Cari semua kandidat transaksi milik pelanggan & beri skor bila lebih dari 1
  for (const st of statuses) {
    let candidates: any[] = []
    if (customerId) {
      candidates = await prisma.transaction.findMany({
        where: { customerId, status: st },
        orderBy: { createdAt: 'desc' },
        include: { items: true, customer: true },
      })
    }
    if (candidates.length === 0 && cleanPhone) {
      const { exactCandidates, coreDigits } = buildPhoneLookup(cleanPhone)
      if (exactCandidates.length > 0) {
        candidates = await prisma.transaction.findMany({
          where: {
            customer: {
              OR: [
                { phone: { in: exactCandidates } },
                ...(coreDigits.length >= 8 ? [{ phone: { endsWith: coreDigits } }] : []),
              ],
            },
            status: st,
          },
          orderBy: { createdAt: 'desc' },
          include: { items: true, customer: true },
        })
      }
    }

    if (candidates.length === 1) {
      return { tx: candidates[0], matchedBy: 'single_customer' as const }
    }

    if (candidates.length > 1) {
      let bestTx = candidates[0]
      let bestScore = -Infinity
      for (const tx of candidates) {
        const sc = scorePendingTransaction(tx, note, price)
        if (sc > bestScore) {
          bestScore = sc
          bestTx = tx
        }
      }
      return { tx: bestTx, matchedBy: bestScore > 0 ? ('scored_match' as const) : ('latest_customer' as const) }
    }
  }

  return null
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const apiKey =
      request.headers.get('x-api-key') || body.apiKey || body.secretKey
    const expectedKey = process.env.BOT_API_KEY || ''

    if (!expectedKey || apiKey !== expectedKey) {
      return NextResponse.json(
        { error: 'Unauthorized: Invalid API Key' },
        { status: 401 }
      )
    }

    const {
      action = 'proses',
      note = '',
      customerPhone = '',
      customerName = '',
      groupName = '',
      receiptNo = '',
      quotedMsgId: rawQuotedMsgId = '',
      isReseller = false,
      isBotReceipt: bodyIsBotReceipt = false,
    } = body

    const quotedMsgId =
      typeof rawQuotedMsgId === 'string' && rawQuotedMsgId.trim()
        ? rawQuotedMsgId.trim()
        : null
    const isBotReceipt =
      Boolean(bodyIsBotReceipt) ||
      /TRANSAKSI\s+(?:PENDING|DIUPDATE)|No\.?\s*Faktur\s*:/i.test(note || '')
    const explicitReceiptNo =
      (typeof receiptNo === 'string' && receiptNo.trim()
        ? receiptNo.trim().toUpperCase()
        : null) || extractReceiptNo(note)

    // Deteksi jika dari nama grup ada kata reseller / grosir
    const isResellerOrder =
      Boolean(isReseller) || Boolean(groupName && /reseller|grosir/i.test(groupName))

    // Normalisasi No Telepon (08xxx -> 628xxx; abaikan nomor jika reply diarahkan ke pesan struk bot)
    const cleanPhone = isBotReceipt ? '' : normalizePhone(customerPhone)

    // Ambil data penting secara paralel menggunakan Promise.all untuk kecepatan maksimal
    const [adminUser, existingCustomer, storeSetting, allProducts] = await Promise.all([
      prisma.user.findFirst({ where: { role: { in: ['ADMIN', 'OWNER'] }, isActive: true } }).then((u) => u || prisma.user.findFirst()),
      cleanPhone ? findCustomerByPhone(prisma, cleanPhone) : Promise.resolve(null),
      prisma.store.findFirst({ select: { geminiApiKey: true, receiptPrefix: true } }),
      action === 'proses' || action === 'done' || action === 'selesai'
        ? prisma.product.findMany({ where: { isActive: true } })
        : Promise.resolve([]),
    ])

    if (!adminUser) {
      return NextResponse.json(
        { error: 'No admin or user found in POS database' },
        { status: 500 }
      )
    }

    // Ambil / Buat Pelanggan (Customer) — jangan membuat pelanggan dari pesan bot / aksi batal tanpa pelanggan
    let customer: any = existingCustomer
    const rawIncomingName = typeof customerName === 'string' ? customerName.trim() : ''
    const hasRealIncomingName = isRealCustomerName(rawIncomingName)
    const formattedIncomingName = hasRealIncomingName
      ? (isResellerOrder && !/\[reseller\]/i.test(rawIncomingName)
          ? `${rawIncomingName} [Reseller]`
          : rawIncomingName)
      : ''

    if (cleanPhone && customer && !isRealCustomerName(customer.name) && formattedIncomingName) {
      customer = await prisma.customer.update({
        where: { id: customer.id },
        data: { name: formattedIncomingName },
      })
    }

    const shouldCreateCustomer =
      action === 'proses' || (action === 'done' && !isBotReceipt && !explicitReceiptNo)
    if (cleanPhone && !customer && shouldCreateCustomer) {
      const displayName =
        formattedIncomingName ||
        (isResellerOrder
          ? (cleanPhone.length >= 15 ? 'Reseller WhatsApp' : `Reseller ${cleanPhone.slice(-4)}`)
          : (cleanPhone.length >= 15 ? 'Pelanggan WhatsApp' : `Pelanggan ${cleanPhone.slice(-4)}`))

      customer = await prisma.customer.create({
        data: {
          name: displayName,
          phone: cleanPhone,
        },
      })
    }

    // =========================================================================
    // AKSI: PROSES (Catat Transaksi Pending)
    // =========================================================================
    if (action === 'proses') {
      const extractedPrice = extractPrice(note)
      let requestedPrice =
        body.price && typeof body.price === 'number' && body.price > 0
          ? body.price
          : extractedPrice !== null && extractedPrice > 0
            ? extractedPrice
            : null

      const requestedProductName =
        body.productName && typeof body.productName === 'string' && body.productName.trim()
          ? body.productName.trim()
          : ''

      // Ambil API Key Gemini & ONLym (dari setting database toko, env, atau payload request)
      const geminiApiKey =
        body.geminiApiKey ||
        storeSetting?.geminiApiKey ||
        process.env.GEMINI_API_KEY ||
        request.headers.get('x-gemini-key') ||
        null

      const onlymApiKey =
        body.onlymApiKey ||
        process.env.ONLYM_API_KEY ||
        ''

      // 0. Analisis Gambar Bukti Transfer (Gemini Flash Vision langsung, cepat < 5s)
      // Jika nama produk & harga sudah ditemukan oleh list.json bot, jalankan paralel agar super cepat!
      let paymentAnalysis: PaymentAnalysis | null = null
      let resolved: Awaited<ReturnType<typeof resolveOrderProduct>> | null = null

      if (body.imageBase64 && requestedProductName && requestedPrice !== null && requestedPrice > 0) {
        const [visRes, prodRes] = await Promise.all([
          analyzePaymentProofWithAI(body.imageBase64, geminiApiKey, onlymApiKey).catch((visErr: any) => {
            console.warn('[AI Vision Warning]:', visErr.message)
            return null
          }),
          resolveOrderProduct({
            note,
            requestedPrice,
            requestedProductName,
            allProducts,
            geminiApiKey,
            isResellerOrder,
            paymentAnalysis: null,
            allowAutoCreateProduct: true,
            adminManualPrice: body.adminManualPrice,
          }),
        ])
        paymentAnalysis = visRes
        resolved = prodRes
        if (paymentAnalysis?.isValidProof) {
          console.log(
            `[AI Vision Struk]: ${paymentAnalysis.summary} (Nominal: Rp ${paymentAnalysis.amount}, Status: ${paymentAnalysis.status})`
          )
          // Terapkan kalkulasi struk ke hasil paralel jika nominal struk valid dan bukan harga manual admin
          if (paymentAnalysis.amount && paymentAnalysis.amount > 0 && !body.adminManualPrice) {
            const receiptTotal = paymentAnalysis.amount
            const textQty = extractQuantity(note)
            if (textQty && textQty >= 2) {
              resolved.targetQuantity = textQty
              resolved.finalUnitPrice = Math.round(receiptTotal / textQty)
              resolved.finalTotalPrice = receiptTotal
            } else if (requestedPrice > 0) {
              const quotient = Math.floor(receiptTotal / requestedPrice)
              const remainder = receiptTotal % requestedPrice
              if (remainder === 0 && quotient >= 2) {
                resolved.targetQuantity = quotient
                resolved.finalUnitPrice = requestedPrice
                resolved.finalTotalPrice = receiptTotal
              } else {
                resolved.targetQuantity = 1
                resolved.finalUnitPrice = receiptTotal
                resolved.finalTotalPrice = receiptTotal
              }
            }
          }
        }
      } else {
        if (body.imageBase64) {
          try {
            paymentAnalysis = await analyzePaymentProofWithAI(
              body.imageBase64,
              geminiApiKey,
              onlymApiKey
            )
            if (paymentAnalysis?.isValidProof) {
              console.log(
                `[AI Vision Struk]: ${paymentAnalysis.summary} (Nominal: Rp ${paymentAnalysis.amount}, Status: ${paymentAnalysis.status})`
              )
              if (paymentAnalysis.amount && paymentAnalysis.amount > 0 && !body.adminManualPrice) {
                requestedPrice = paymentAnalysis.amount
              }
            }
          } catch (visErr: any) {
            console.warn('[AI Vision Warning]:', visErr.message)
          }
        }

        resolved = await resolveOrderProduct({
          note,
          requestedPrice,
          requestedProductName,
          allProducts,
          geminiApiKey,
          isResellerOrder,
          paymentAnalysis,
          allowAutoCreateProduct: true,
          adminManualPrice: body.adminManualPrice,
        })
      }

      const {
        matchedProduct,
        finalProductName,
        targetQuantity,
        finalUnitPrice,
        finalTotalPrice,
        effectiveBuyPrice,
      } = resolved

      const newReceiptNo = generateReceiptNo(storeSetting?.receiptPrefix || 'RDM')

      let paymentMethod = detectPaymentMethod(note)
      if (paymentAnalysis?.sourceMethod && paymentAnalysis.sourceMethod !== 'LAINNYA') {
        paymentMethod = paymentAnalysis.sourceMethod
      }

      const qtyBadge = targetQuantity > 1 ? ` (${targetQuantity}x)` : ''
      const paymentDetailNote = paymentAnalysis?.summary ? ` [💳 ${paymentAnalysis.summary}]` : ''
      const txNote = `[WA Bot${isResellerOrder ? ' (Reseller)' : ''}] ${groupName ? `(${groupName}) ` : ''}${note || 'Pesanan WhatsApp'}${qtyBadge}${paymentDetailNote}`

      // Hanya update transaksi PENDING yang berasal dari ID pesan WhatsApp yang SAMA persis
      // (mencegah 3 bukti bayar berbeda milik pelanggan yang sama saling menimpa!)
      let existingPendingTx: any = null
      let shouldUpdatePending = false

      if (quotedMsgId) {
        existingPendingTx = await prisma.transaction.findFirst({
          where: {
            waMsgId: quotedMsgId,
            status: 'PENDING',
          },
          orderBy: { createdAt: 'desc' },
          include: { items: true },
        })
        shouldUpdatePending = Boolean(existingPendingTx)
      } else if (customer?.id) {
        existingPendingTx = await prisma.transaction.findFirst({
          where: {
            customerId: customer.id,
            waMsgId: null,
            status: 'PENDING',
          },
          orderBy: { createdAt: 'desc' },
          include: { items: true },
        })
        shouldUpdatePending = Boolean(
          existingPendingTx &&
            (existingPendingTx.total === 0 ||
              existingPendingTx.items.some(
                (it: any) =>
                  it.productName.toUpperCase().includes('CUSTOM') ||
                  it.price === 0
              ))
        )
      }

      let transaction: any = null

      if (shouldUpdatePending && existingPendingTx) {
        // Kembalikan akun lama jika sebelumnya sempat terkunci
        await prisma.digitalAccount.updateMany({
          where: { transactionId: existingPendingTx.id },
          data: { status: 'AVAILABLE', transactionId: null, soldAt: null },
        })

        // Hapus item lama yang diperbarui
        await prisma.transactionItem.deleteMany({
          where: { transactionId: existingPendingTx.id },
        })

        transaction = await prisma.transaction.update({
          where: { id: existingPendingTx.id },
          data: {
            subtotal: finalTotalPrice,
            total: finalTotalPrice,
            paymentMethod,
            paymentAmount: finalTotalPrice,
            note: txNote,
            waMsgId: quotedMsgId || existingPendingTx.waMsgId || null,
            items: {
              create: [
                {
                  productId: matchedProduct.id,
                  productName: finalProductName,
                  quantity: targetQuantity,
                  price: finalUnitPrice,
                  buyPrice: effectiveBuyPrice,
                  subtotal: finalTotalPrice,
                },
              ],
            },
          },
          include: {
            items: true,
            customer: true,
          },
        })
      } else {
        // Buat Transaksi Baru di Database
        transaction = await prisma.transaction.create({
          data: {
            receiptNo: newReceiptNo,
            userId: adminUser.id,
            customerId: customer?.id || null,
            subtotal: finalTotalPrice,
            total: finalTotalPrice,
            paymentMethod,
            paymentAmount: finalTotalPrice,
            changeAmount: 0,
            status: 'PENDING',
            note: txNote,
            waMsgId: quotedMsgId,
            items: {
              create: [
                {
                  productId: matchedProduct.id,
                  productName: finalProductName,
                  quantity: targetQuantity,
                  price: finalUnitPrice,
                  buyPrice: effectiveBuyPrice, // Kunci HPP pada detik pesanan masuk
                  subtotal: finalTotalPrice,
                },
              ],
            },
          },
          include: {
            items: true,
            customer: true,
          },
        })
      }

      // Pengelolaan Stok Akun Digital (HANYA AKTIF JIKA manageStock === true)
      const accountInfo = {
        hasStockManagement: false,
        accountData: null as string | null,
        snk: matchedProduct?.snk || (null as string | null),
        remainingStock: matchedProduct?.stock ?? 0,
        isOutOfStock: false,
        accountCount: 0,
        requestedCount: targetQuantity,
        isPartialStock: false,
      }

      if (matchedProduct?.manageStock) {
        accountInfo.hasStockManagement = true

        const availableAccounts = await prisma.digitalAccount.findMany({
          where: {
            productId: matchedProduct.id,
            status: 'AVAILABLE',
          },
          take: targetQuantity,
          orderBy: { createdAt: 'asc' },
        })

        if (availableAccounts.length > 0) {
          const accountIds = availableAccounts.map((a) => a.id)
          await prisma.digitalAccount.updateMany({
            where: { id: { in: accountIds } },
            data: {
              status: 'SOLD',
              transactionId: transaction.id,
              soldAt: new Date(),
            },
          })

          const remaining = await prisma.digitalAccount.count({
            where: { productId: matchedProduct.id, status: 'AVAILABLE' },
          })

          await prisma.product.update({
            where: { id: matchedProduct.id },
            data: { stock: remaining },
          })

          try {
            await prisma.stockMovement.create({
              data: {
                productId: matchedProduct.id,
                type: 'SALE',
                quantity: -availableAccounts.length,
                note: `Penjualan Bot WA (${availableAccounts.length} Akun) #${transaction.receiptNo}`,
                reference: transaction.id,
                userId: adminUser.id,
              },
            })
          } catch (e) {
            console.error('Failed to log stock movement in bot order:', e)
          }

          if (availableAccounts.length === 1) {
            accountInfo.accountData = availableAccounts[0].accountData
          } else {
            accountInfo.accountData = availableAccounts
              .map((acc, idx) => `[AKUN #${idx + 1}]\n${acc.accountData}`)
              .join('\n\n')
          }

          accountInfo.remainingStock = remaining
          accountInfo.accountCount = availableAccounts.length
          accountInfo.requestedCount = targetQuantity
          accountInfo.isPartialStock = availableAccounts.length < targetQuantity
          accountInfo.isOutOfStock = false
        } else {
          accountInfo.isOutOfStock = true
          accountInfo.remainingStock = 0
          accountInfo.accountCount = 0
          accountInfo.requestedCount = targetQuantity
          accountInfo.isPartialStock = false
        }
      }

      return NextResponse.json({
        success: true,
        action: 'proses',
        isUpdated: Boolean(shouldUpdatePending),
        receiptNo: transaction.receiptNo,
        productName: finalProductName,
        price: finalTotalPrice,
        unitPrice: finalUnitPrice,
        quantity: targetQuantity,
        customerName: customer?.name || customerPhone,
        customerPhone: customer?.phone || cleanPhone,
        status: 'PENDING',
        paymentMethod,
        paymentAnalysis: paymentAnalysis
          ? {
              source: paymentAnalysis.sourceMethod,
              destination: paymentAnalysis.destinationName
                ? `${paymentAnalysis.destinationType} (${paymentAnalysis.destinationName})`
                : paymentAnalysis.destinationType,
              amount: paymentAnalysis.amount,
              status: paymentAnalysis.status,
              summary: paymentAnalysis.summary,
            }
          : null,
        hasStockManagement: accountInfo.hasStockManagement,
        accountData: accountInfo.accountData,
        snk: accountInfo.snk,
        remainingStock: accountInfo.remainingStock,
        isOutOfStock: accountInfo.isOutOfStock,
        accountCount: accountInfo.accountCount,
        requestedCount: accountInfo.requestedCount,
        isPartialStock: accountInfo.isPartialStock,
        message: 'Transaksi berhasil dicatat ke Web POS dengan status PENDING',
      })
    }

    // =========================================================================
    // AKSI: BATAL / CANCEL / REFUND (Ubah Status Menjadi VOIDED & Kembalikan Stok)
    // =========================================================================
    const isRefundAction =
      action === 'batal' ||
      action === 'cancel' ||
      action === 'void' ||
      action === 'refund' ||
      action === 'reffund' ||
      /\b(reff?und|refund|kembali\s*dana|batal)\b/i.test(note || '')

    if (isRefundAction) {
      const requestedPrice =
        body.price && typeof body.price === 'number' && body.price > 0
          ? body.price
          : extractPrice(note)

      const found = await findTargetTransaction({
        receiptNo: explicitReceiptNo,
        quotedMsgId,
        customerId: customer?.id || null,
        cleanPhone,
        note,
        price: requestedPrice,
        isBotReceipt,
        statuses: ['PENDING', 'COMPLETED'],
      })

      const targetTx = found?.tx || null

      if (!targetTx) {
        return NextResponse.json(
          {
            success: false,
            error: 'Tidak ditemukan transaksi yang dapat dibatalkan atau direfund untuk pelanggan ini.',
          },
          { status: 404 }
        )
      }

      if (targetTx.status === 'VOIDED') {
        return NextResponse.json({
          success: true,
          action: 'refund',
          alreadyVoided: true,
          receiptNo: targetTx.receiptNo,
          productName: targetTx.items[0]?.productName || 'Produk',
          total: targetTx.total,
          customerName: targetTx.customer?.name || cleanPhone,
          customerPhone: targetTx.customer?.phone || cleanPhone,
          status: 'VOIDED',
          message: 'Pesanan ini sudah berstatus dibatalkan (VOIDED)',
        })
      }

      // Kembalikan akun digital yang terkunci untuk transaksi ini jika ada
      const lockedAccounts = await prisma.digitalAccount.findMany({
        where: { transactionId: targetTx.id },
      })
      for (const acc of lockedAccounts) {
        await prisma.digitalAccount.update({
          where: { id: acc.id },
          data: {
            status: 'AVAILABLE',
            transactionId: null,
            soldAt: null,
          },
        })
        const count = await prisma.digitalAccount.count({
          where: { productId: acc.productId, status: 'AVAILABLE' },
        })
        await prisma.product.update({
          where: { id: acc.productId },
          data: { stock: count },
        })
        try {
          await prisma.stockMovement.create({
            data: {
              productId: acc.productId,
              type: 'CANCEL',
              quantity: 1,
              note: `Batal/Refund Bot WA #${targetTx.receiptNo}`,
              reference: targetTx.id,
              userId: adminUser.id,
            },
          })
        } catch (e) { }
      }

      // Kembalikan poin jika transaksi sebelumnya sudah COMPLETED
      if (targetTx.status === 'COMPLETED' && targetTx.customerId) {
        const pointsToDeduct = calculateOrderPoints(targetTx.items)
        if (pointsToDeduct > 0) {
          const cust = await prisma.customer.findUnique({
            where: { id: targetTx.customerId },
            select: { points: true },
          })
          if (cust) {
            await prisma.customer.update({
              where: { id: targetTx.customerId },
              data: { points: Math.max(0, cust.points - pointsToDeduct) },
            })
          }
        }
      }

      const updated = await prisma.transaction.update({
        where: { id: targetTx.id },
        data: { status: 'VOIDED' },
        include: { items: true, customer: true },
      })

      return NextResponse.json({
        success: true,
        action: 'refund',
        receiptNo: updated.receiptNo,
        productName: updated.items[0]?.productName || 'Produk',
        total: updated.total,
        customerName: updated.customer?.name || cleanPhone,
        customerPhone: updated.customer?.phone || cleanPhone,
        status: 'VOIDED',
        message: 'Pesanan berhasil DIREFUND / DIBATALKAN dan stok akun telah dikembalikan',
      })
    }

    // =========================================================================
    // AKSI: DONE (Ubah Status Menjadi Selesai / COMPLETED)
    // =========================================================================
    if (action === 'done' || action === 'selesai') {
      const extractedPrice = extractPrice(note)
      const requestedPrice =
        body.price && typeof body.price === 'number' && body.price > 0
          ? body.price
          : extractedPrice !== null && extractedPrice > 0
            ? extractedPrice
            : null

      const found = await findTargetTransaction({
        receiptNo: explicitReceiptNo,
        quotedMsgId,
        customerId: customer?.id || null,
        cleanPhone,
        note,
        price: requestedPrice,
        isBotReceipt,
        statuses: ['PENDING'],
      })

      const targetTx = found?.tx || null

      if (targetTx) {
        if (targetTx.status === 'COMPLETED') {
          const firstItem = targetTx.items[0]
          return NextResponse.json({
            success: true,
            action: 'done',
            alreadyCompleted: true,
            receiptNo: targetTx.receiptNo,
            productName: firstItem?.productName || 'Produk',
            total: targetTx.total,
            price: targetTx.total,
            unitPrice: firstItem?.price || targetTx.total,
            quantity: firstItem?.quantity || 1,
            customerName: targetTx.customer?.name || customerPhone,
            customerPhone: targetTx.customer?.phone || cleanPhone,
            status: 'COMPLETED',
            hasStockManagement: false,
            accountData: null,
            snk: null,
            accountCount: 0,
            message: 'Transaksi ini sudah berstatus COMPLETED sebelumnya',
          })
        }

        if (targetTx.status === 'VOIDED') {
          return NextResponse.json(
            {
              success: false,
              error: `Transaksi #${targetTx.receiptNo} sudah dibatalkan (VOIDED) dan tidak bisa diselesaikan.`,
            },
            { status: 404 }
          )
        }

        // Jika HPP saat pending masih 0 dan di master produk sekarang sudah ada HPP,
        // kunci HPP sekarang di detik transaksi dinyatakan COMPLETED
        for (const item of targetTx.items) {
          if (!item.buyPrice || item.buyPrice === 0) {
            const p = await prisma.product.findUnique({
              where: { id: item.productId },
              select: { buyPrice: true },
            })
            if (p?.buyPrice && p.buyPrice > 0) {
              await prisma.transactionItem.update({
                where: { id: item.id },
                data: { buyPrice: p.buyPrice },
              })
            }
          }
        }

        const updated = await prisma.transaction.update({
          where: { id: targetTx.id },
          data: { status: 'COMPLETED' },
          include: { items: true, customer: true },
        })

        // Tambah poin loyalitas pelanggan (Opsi B: 1 poin per item/qty produk)
        if (updated.customerId) {
          const pointsEarned = calculateOrderPoints(updated.items)
          if (pointsEarned > 0) {
            await prisma.customer.update({
              where: { id: updated.customerId },
              data: { points: { increment: pointsEarned } },
            })
          }
        }

        const assignedAccounts = await prisma.digitalAccount.findMany({
          where: { transactionId: targetTx.id },
          include: { product: true },
        })

        let formattedAccountData: string | null = null
        if (assignedAccounts.length === 1) {
          formattedAccountData = assignedAccounts[0].accountData
        } else if (assignedAccounts.length > 1) {
          formattedAccountData = assignedAccounts
            .map((a, idx) => `[AKUN #${idx + 1}]\n${a.accountData}`)
            .join('\n\n')
        }

        const firstItem = updated.items[0]
        return NextResponse.json({
          success: true,
          action: 'done',
          receiptNo: updated.receiptNo,
          productName: firstItem?.productName || 'Produk',
          total: updated.total,
          price: updated.total,
          unitPrice: firstItem?.price || updated.total,
          quantity: firstItem?.quantity || 1,
          customerName: updated.customer?.name || customerPhone,
          customerPhone: updated.customer?.phone || cleanPhone,
          status: 'COMPLETED',
          hasStockManagement: assignedAccounts.length > 0,
          accountData: formattedAccountData,
          snk: assignedAccounts[0]?.product?.snk || null,
          accountCount: assignedAccounts.length,
          message: 'Transaksi berhasil diselesaikan di Web POS',
        })
      }

      // Jangan pernah membuat transaksi baru jika pesan yang direply adalah kartu faktur bot
      if (isBotReceipt) {
        return NextResponse.json(
          {
            success: false,
            error: explicitReceiptNo
              ? `Tidak ditemukan transaksi PENDING untuk nomor faktur ${explicitReceiptNo}.`
              : 'Tidak ditemukan transaksi PENDING untuk pesan struk bot ini.',
          },
          { status: 404 }
        )
      }

      // Jika tidak ada transaksi pending sebelumnya, langsung buatkan transaksi COMPLETED
      const requestedProductName =
        body.productName && typeof body.productName === 'string' && body.productName.trim()
          ? body.productName.trim()
          : ''

      const geminiApiKey =
        body.geminiApiKey ||
        storeSetting?.geminiApiKey ||
        process.env.GEMINI_API_KEY ||
        request.headers.get('x-gemini-key') ||
        null

      const resolved = await resolveOrderProduct({
        note,
        requestedPrice,
        requestedProductName,
        allProducts,
        geminiApiKey,
        isResellerOrder,
        paymentAnalysis: null,
        allowAutoCreateProduct: true,
      })

      const {
        matchedProduct,
        finalProductName,
        targetQuantity,
        finalUnitPrice,
        finalTotalPrice,
        effectiveBuyPrice,
      } = resolved

      // JANGAN PERNAH membuat transaksi bodong Rp 0 jika tidak ada pesanan pending
      if (!matchedProduct || finalTotalPrice === 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'Tidak ditemukan transaksi pending untuk pelanggan ini.',
          },
          { status: 404 }
        )
      }

      const newReceiptNo = generateReceiptNo(storeSetting?.receiptPrefix || 'RDM')

      const directCompleted = await prisma.transaction.create({
        data: {
          receiptNo: newReceiptNo,
          userId: adminUser.id,
          customerId: customer?.id || null,
          subtotal: finalTotalPrice,
          total: finalTotalPrice,
          paymentMethod: detectPaymentMethod(note),
          paymentAmount: finalTotalPrice,
          changeAmount: 0,
          status: 'COMPLETED',
          note: `[WA Bot Langsung Selesai${isResellerOrder ? ' (Reseller)' : ''}] ${note || ''}`,
          waMsgId: quotedMsgId,
          items: {
            create: [
              {
                productId: matchedProduct.id,
                productName: finalProductName,
                quantity: targetQuantity,
                price: finalUnitPrice,
                buyPrice: effectiveBuyPrice,
                subtotal: finalTotalPrice,
              },
            ],
          },
        },
        include: { items: true, customer: true },
      })

      // Tambah poin loyalitas pelanggan (Opsi B: 1 poin per item/qty produk)
      if (directCompleted.customerId) {
        const pointsEarned = calculateOrderPoints(directCompleted.items)
        if (pointsEarned > 0) {
          await prisma.customer.update({
            where: { id: directCompleted.customerId },
            data: { points: { increment: pointsEarned } },
          })
        }
      }

      return NextResponse.json({
        success: true,
        action: 'done',
        receiptNo: directCompleted.receiptNo,
        productName: finalProductName,
        total: finalTotalPrice,
        price: finalTotalPrice,
        unitPrice: finalUnitPrice,
        quantity: targetQuantity,
        customerName: customer?.name || customerPhone,
        customerPhone: customer?.phone || cleanPhone,
        status: 'COMPLETED',
        message: 'Transaksi baru langsung dicatat sebagai COMPLETED di Web POS',
      })
    }

    return NextResponse.json(
      { error: `Action '${action}' not supported` },
      { status: 400 }
    )
  } catch (error: any) {
    console.error('API Bot Order Error:', error)
    return NextResponse.json(
      { error: error.message || 'Internal Server Error' },
      { status: 500 }
    )
  }
}
