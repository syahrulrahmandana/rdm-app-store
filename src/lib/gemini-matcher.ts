/**
 * Gemini AI Product Matcher
 * Uses Gemini Flash to intelligently parse customer/admin notes and match them
 * with the exact catalog product (understanding synonyms, duration, typos, and variants).
 */

export interface ProductCandidate {
  id: string
  name: string
  sellPrice: number
  category?: string | null
}

export interface MatchResult {
  matchedProduct: ProductCandidate | null
  suggestedProductName?: string | null
  durationMultiplier: number
  quantity?: number | null
  extractedUnitPrice?: number | null
  confidence: number
  reasoning: string
}

const GEMINI_MATCHER_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview',
]

function safeParseGeminiJson(rawText: string): any | null {
  if (!rawText || !rawText.trim()) return null
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
  try {
    return JSON.parse(cleaned)
  } catch {
    const objMatch = cleaned.match(/\{[\s\S]*\}/)
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0])
      } catch {}
    }
    return null
  }
}

function inferProductDurationLabel(name: string): string {
  const s = (name || '').toLowerCase()
  if (/\b(lifetime|selamanya|permanen)\b/i.test(s)) return 'Lifetime'

  const umMatch = s.match(/\b\d+\s*u\s*(\d+)\s*m\b/i)
  if (umMatch) {
    const w = parseInt(umMatch[1], 10)
    return `${w} Minggu (${w * 7} Hari) [BUKAN BULAN]`
  }

  const ubMatch = s.match(/\b\d+\s*u\s*(\d+)\s*b\b/i)
  if (ubMatch) {
    const m = parseInt(ubMatch[1], 10)
    return `${m} Bulan (${m * 30} Hari)`
  }

  const yMatch = s.match(/\b(\d+)\s*(?:tahun|thn|th|years?|y)\b/i)
  if (yMatch) return `${parseInt(yMatch[1], 10)} Tahun`

  const bMatch = s.match(/\b(\d+)\s*(?:bulan|bln|months?|mo|b)\b/i)
  if (bMatch) {
    const m = parseInt(bMatch[1], 10)
    return `${m} Bulan (${m * 30} Hari)`
  }

  const wMatch = s.match(/\b(\d+)\s*(?:minggu|mgg|mg|weeks?|wk|wks|w)\b/i)
  if (wMatch) {
    const w = parseInt(wMatch[1], 10)
    return `${w} Minggu (${w * 7} Hari)`
  }

  const dMatch = s.match(/\b(\d+)\s*(?:hari|haru|hr|days?|d)\b/i)
  if (dMatch) return `${parseInt(dMatch[1], 10)} Hari`

  return '-'
}

export async function predictProductWithGemini(
  note: string,
  products: ProductCandidate[],
  apiKey?: string | null,
  isReseller: boolean = false
): Promise<MatchResult | null> {
  if (!apiKey || !apiKey.trim() || !note || !note.trim()) {
    return null
  }

  try {
    // Saring kandidat produk aktif (kecualikan WA-CUSTOM agar tidak dipilih AI)
    const candidatesList = products
      .filter((p) => !p.name.toUpperCase().includes('PESANAN WHATSAPP'))
      .map((p) => ({
        id: p.id,
        name: p.name,
        duration: inferProductDurationLabel(p.name),
        price: p.sellPrice,
        category: p.category || '-',
      }))

    const prompt = `Anda adalah asisten AI kasir cerdas toko produk digital premium (streaming, editing, AI, produktivitas, topup, voucher, dsb) bernama RDM APP STORE.
Tugas Anda: Analisis CATATAN PESANAN dari admin/pembeli di WhatsApp secara menyeluruh untuk produk APA PUN (berlaku untuk seluruh jenis produk, tidak terbatas satu merek).

CATATAN PESANAN DARI CHAT WA:
"${note}"
${isReseller ? '(Pesanan ini berasal dari grup RESELLER)' : '(Pesanan ini berasal dari grup UMUM / RETAIL)'}

DAFTAR KATALOG PRODUK TOKO:
${JSON.stringify(candidatesList, null, 2)}

ATURAN WAJIB UNTUK SEMUA PRODUK:
1. Pahamilah DURASI & KODE TOKO INDONESIA secara ketat:
   - Kode "B" = BULAN: "1b"/"1bln"/"sebulan"/"1 bulan"/"30 hari"/"30day"/"1mo"/"1month" = 1 BULAN; "2b"/"2 bulan"/"2bln" = 2 BULAN; "3b"/"3 bulan" = 3 BULAN, dst.
   - Kode "M" pada singkatan Indonesia seperti "1U1M" / "2U1M" = MINGGU (7 Hari), BUKAN 1 Bulan! Sedangkan "1U1B" / "2U1B" = 1 BULAN (30 Hari)! JANGAN PERNAH mencocokkan pesanan "1 bulan"/"1b" ke "1U1M" jika varian "1U1B"/"1 BULAN" tersedia!
   - Hari: "7day"/"7days"/"7hari"/"7 hari"/"seminggu"/"1 minggu"/"1mg"/"1mgg" = 7 Hari; "14day"/"14hari"/"2 minggu" = 14 Hari; "3day"/"3hari" = 3 Hari.
   - Tahun: "setahun"/"1 tahun"/"12 bulan"/"1th"/"1thn"/"1y"/"1year"/"365 hari" = 1 Tahun.
   - Jangan pernah tertukar antara 7 hari vs 14 hari vs 1 bulan vs 1 tahun jika varian persisnya tersedia di katalog.
2. Pahamilah SINGKATAN & VARIAN PRODUK:
   - "yt"/"yutub" = YouTube, "nf"/"netf" = Netflix, "am" = Alight Motion (JANGAN cocokkan "am" di dalam "famplan" ke Alight Motion!), "spoti"/"spot" = Spotify, "cp"/"capc" = CapCut, "gpt" = ChatGPT, "gtc" = GetContact, "appmusic" = Apple Music, "prime"/"amazon" = Prime Video, "tv"/"smart tv"/"tv only" = TV Only, "hp"/"mobile" = Mobile, "alldev" = All Device, "famplan" = Family Plan, "indplan" = Individual Plan, "1p1u"/"1u" = 1 Profile 1 User (Private), "1p2u"/"2u" = 1 Profile 2 User (Sharing), "priv" = Private, "share" = Sharing.
3. KASUS KHUSUS DURASI KELIPATAN YANG BELUM ADA DI KATALOG (BERLAKU UNTUK SEMUA PRODUK):
   - Jika pembeli/admin memesan durasi multi-satuan (misal "canva 2 bulan", "capcut 2 bulan", "youtube famplan 2 bulan", "netflix 1p1u 2 bulan", "vidio mobile 2 minggu"), sedangkan di katalog belum ada varian durasi persis tersebut tetapi ada varian dasar yang sejenis (misal "1 BULAN" atau "1 MINGGU"/"7 HARI"):
     a) Pilih \`matchedId\` ke produk dasar tersebut (contoh: "CANVA 1 BULAN", "CAPCUT 1 BULAN", "YOUTUBE FAMPLAN 1 BULAN").
     b) Isi \`durationMultiplier\` = angka kelipatannya (misal \`2\` untuk 2 bulan dari 1 bulan, \`4\` untuk 4 bulan dari 1 bulan). Jika durasi persis sudah ada di katalog (misal pesan "canva 3 bulan" dan tersedia "CANVA 3 BULAN"), wajib pilih produk persis tersebut dengan \`durationMultiplier: 1\`.
     c) Isi \`suggestedProductName\` dengan nama produk lengkap beserta durasi yang dipesan (contoh: "CANVA PRO 2 BULAN", "CAPCUT PRO 2 BULAN", "YOUTUBE FAMPLAN 2 BULAN").
4. JIKA PRODUK ATAU DURASI TIDAK ADA DI KATALOG & TIDAK BISA DIKELIPATKAN (misal "duolingo super 1 bulan", "canva 7 hari", "roblox 100 robux", "claude pro 1 bulan"):
   - Set \`matchedId: null\`, \`durationMultiplier: 1\`.
   - WAJIB isi \`suggestedProductName\` dengan nama produk yang bersih & rapi dari catatan (contoh: "DUOLINGO SUPER 1 BULAN", "CANVA PRO 7 HARI") agar tidak tercatat sebagai pesanan custom generik. Hanya set null jika catatan sama sekali tidak menyebut produk/layanan (misal hanya "Pesanan WhatsApp").
5. EKSTRAKSI KUANTITAS & HARGA:
   - \`quantity\`: jumlah akun/item yang dibeli (misal "2 akun", "4x", "beli 3", "3 org" -> 2, 4, 3; default 1). JANGAN tertukar antara durasi ("2 bulan") dengan jumlah akun ("2 akun")!
   - \`extractedUnitPrice\`: harga satuan jika tertera eksplisit di catatan, atau null.
6. NOMINAL HARGA: jika ada nominal harga/struk di catatan, prioritaskan varian katalog yang paling mendekati.
7. Kembalikan HANYA format JSON valid tanpa markdown tambahan:
{
  "matchedId": "string ID produk yang cocok atau dasar, atau null jika tidak ada di katalog",
  "durationMultiplier": 1,
  "suggestedProductName": "NAMA PRODUK LENGKAP HURUF KAPITAL atau null",
  "quantity": 1,
  "extractedUnitPrice": null,
  "confidence": 0.95,
  "reasoning": "penjelasan singkat mengapa hasil ini dipilih"
}`

    for (const modelName of GEMINI_MATCHER_MODELS) {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 5500)

      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey.trim()}`

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: prompt }],
              },
            ],
            generationConfig: {
              response_mime_type: 'application/json',
              temperature: 0.1,
            },
          }),
        })

        clearTimeout(timeoutId)

        if (!response.ok) {
          const errDetail = await response.text()
          console.warn(`[Gemini Matcher] Model ${modelName} returned HTTP ${response.status}: ${errDetail}`)
          continue // Coba model berikutnya
        }

        const data = await response.json()
        const contentText = data?.candidates?.[0]?.content?.parts?.[0]?.text
        if (!contentText) continue

        const parsed = safeParseGeminiJson(contentText)
        if (!parsed || typeof parsed !== 'object') continue

        const matched = parsed.matchedId ? products.find((p) => p.id === parsed.matchedId) || null : null
        const rawMult = Number(parsed.durationMultiplier)
        const durationMultiplier = Number.isFinite(rawMult) && rawMult >= 1 && rawMult <= 24 ? Math.round(rawMult) : 1
        const rawQty = Number(parsed.quantity)
        const quantity = Number.isFinite(rawQty) && rawQty >= 1 && rawQty <= 200 ? Math.round(rawQty) : null
        const rawUnitPrice = Number(parsed.extractedUnitPrice)
        const extractedUnitPrice = Number.isFinite(rawUnitPrice) && rawUnitPrice > 0 ? Math.round(rawUnitPrice) : null
        const suggestedProductName =
          typeof parsed.suggestedProductName === 'string' && parsed.suggestedProductName.trim()
            ? parsed.suggestedProductName.trim().toUpperCase()
            : null

        // Jika tidak ada kecocokan produk maupun nama produk yang berhasil diekstrak, coba fallback lain
        if (!matched && !suggestedProductName) {
          continue
        }

        return {
          matchedProduct: matched,
          suggestedProductName,
          durationMultiplier,
          quantity,
          extractedUnitPrice,
          confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.95,
          reasoning: parsed.reasoning || `Matched by Gemini AI (${modelName})`,
        }
      } catch (err: any) {
        clearTimeout(timeoutId)
        console.warn(`[Gemini Matcher] Failed with model ${modelName}:`, err.message || err)
      }
    }

    return null
  } catch (error: any) {
    console.warn('[Gemini Matcher Error]:', error.message || error)
    return null
  }
}

export interface PaymentAnalysis {
  isValidProof: boolean
  amount: number | null
  sourceMethod: string | null // GOPAY, DANA, BCA, BRI, MANDIRI, BNI, OVO, SHOPEEPAY, SEABANK, dsb
  destinationType: string | null // QRIS, BANK_TRANSFER, EWALLET
  destinationName: string | null
  status: string // BERHASIL, MENUNGGU, GAGAL
  senderName?: string | null
  notes?: string | null
  confidence: number
  summary: string // Misal: "GOPAY ➔ QRIS (RULLHHH DIGITAL MARKET)"
}

/**
 * Gemini Vision Payment Proof Analyzer
 * Membaca gambar bukti transfer untuk mengekstrak nominal, metode asal (DANA/BCA/GoPay),
 * dan tujuan transfer (QRIS/Rekening Toko).
 */
export async function analyzePaymentProofWithGemini(
  imageBase64: string,
  apiKey: string
): Promise<PaymentAnalysis | null> {
  if (!apiKey || !apiKey.trim() || !imageBase64 || !imageBase64.trim()) {
    return null
  }

  const prompt = `Anda adalah asisten AI kasir toko digital yang bertugas menganalisis gambar bukti transfer pembayaran.
Tolong baca dan ekstrak data dari gambar struk/bukti transfer ini dengan sangat teliti:

Ekstrak informasi dalam format JSON persis seperti ini:
{
  "isValidProof": true,
  "amount": 8500,
  "sourceMethod": "GOPAY",
  "destinationType": "QRIS",
  "destinationName": "RULLHHH DIGITAL MARKET",
  "status": "BERHASIL",
  "senderName": "nama pengirim jika ada",
  "notes": "catatan jika ada di struk",
  "confidence": 0.95
}

Keterangan aturan:
- isValidProof: true jika ini adalah gambar bukti transfer / struk pembayaran bank/e-wallet asli, false jika bukan.
- amount: angka murni nominal uang yang berhasil dibayar/ditransfer (tanpa Rp atau titik).
- sourceMethod: Bank atau E-Wallet asal pengirim (DANA, GOPAY, OVO, SHOPEEPAY, BCA, BRI, MANDIRI, BNI, SEABANK, BANK_TRANSFER, atau LAINNYA).
- destinationType: QRIS, BANK_TRANSFER, atau EWALLET.
- destinationName: Nama merchant / toko / rekening penerima (misal "RULLHHH DIGITAL MARKET").
- status: BERHASIL, MENUNGGU, atau GAGAL.`

  const visionModels = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
  const startTime = Date.now()

  for (const modelName of visionModels) {
    const remainingMs = 5200 - (Date.now() - startTime)
    if (remainingMs < 1500) break

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), Math.min(4500, remainingMs))

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey.trim()}`

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inline_data: {
                    mime_type: 'image/jpeg',
                    data: imageBase64.replace(/^data:image\/\w+;base64,/, ''),
                  },
                },
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            response_mime_type: 'application/json',
            temperature: 0.1,
          },
        }),
      })

      clearTimeout(timeoutId)

      if (!response.ok) {
        continue
      }

      const data = await response.json()
      const contentText = data?.candidates?.[0]?.content?.parts?.[0]?.text
      if (!contentText) continue

      const parsed = safeParseGeminiJson(contentText)
      if (!parsed || typeof parsed !== 'object') continue

      const source = (parsed.sourceMethod || 'LAINNYA').toUpperCase()
      const destType = (parsed.destinationType || 'QRIS').toUpperCase()
      const destName = parsed.destinationName ? ` (${parsed.destinationName})` : ''
      const summary = `${source} ➔ ${destType}${destName}`

      return {
        isValidProof: Boolean(parsed.isValidProof),
        amount: typeof parsed.amount === 'number' && parsed.amount > 0 ? parsed.amount : null,
        sourceMethod: source,
        destinationType: destType,
        destinationName: parsed.destinationName || null,
        status: parsed.status || 'BERHASIL',
        senderName: parsed.senderName || null,
        notes: parsed.notes || null,
        confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.95,
        summary,
      }
    } catch (e) {
      clearTimeout(timeoutId)
    }
  }

  return null
}

/**
 * Helper: Parse teks respon AI / OCR menjadi objek PaymentAnalysis terstruktur
 */
function parseOCRText(raw: string): PaymentAnalysis | null {
  if (!raw || !raw.trim()) return null
  const text = raw.replace(/-=-n--/g, '\n')

  // 1. Coba deteksi jika respon mengandung format JSON
  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0])
      if (parsed.amount || parsed.sourceMethod) {
        const source = (parsed.sourceMethod || 'LAINNYA').toUpperCase()
        const destType = (parsed.destinationType || 'QRIS').toUpperCase()
        const destName = parsed.destinationName ? ` (${parsed.destinationName})` : ''
        const summary = `${source} ➔ ${destType}${destName} (GPT-4o)`
        return {
          isValidProof: parsed.isValidProof ?? true,
          amount:
            typeof parsed.amount === 'number'
              ? parsed.amount
              : parseInt(String(parsed.amount).replace(/\D/g, ''), 10) || null,
          sourceMethod: source,
          destinationType: destType,
          destinationName: parsed.destinationName || null,
          status: (parsed.status || 'BERHASIL').toUpperCase(),
          senderName: parsed.senderName || null,
          notes: parsed.notes || null,
          confidence: 0.95,
          summary,
        }
      }
    }
  } catch (e) {}

  // 2. Parser teks berbasis Regex (Mendukung respon point/markdown dari model AI)
  let amount: number | null = null
  const amtMatch =
    text.match(
      /(?:nominal|jumlah|total|sebesar|transfer)[^\d\n\r]*?(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d{4,8})/i
    ) || text.match(/(?:rp\.?\s*)(\d{1,3}(?:\.\d{3})+|\d{4,8})/i)
  if (amtMatch) {
    amount = parseInt(amtMatch[1].replace(/\./g, ''), 10)
  }

  let sourceMethod = 'LAINNYA'
  const lower = text.toLowerCase()
  if (lower.includes('gopay')) sourceMethod = 'GOPAY'
  else if (lower.includes('dana')) sourceMethod = 'DANA'
  else if (lower.includes('ovo')) sourceMethod = 'OVO'
  else if (lower.includes('shopeepay') || lower.includes('spay')) sourceMethod = 'SHOPEEPAY'
  else if (lower.includes('bca')) sourceMethod = 'BCA'
  else if (lower.includes('bri')) sourceMethod = 'BRI'
  else if (lower.includes('mandiri')) sourceMethod = 'MANDIRI'
  else if (lower.includes('bni')) sourceMethod = 'BNI'
  else if (lower.includes('seabank')) sourceMethod = 'SEABANK'

  let destinationName: string | null = null
  const destMatch = text.match(
    /(?:penerima|merchant|toko|rekening tujuan)[^\:\n]*?\:\s*\*?([^\*\n\r]+)/i
  )
  if (destMatch) {
    destinationName = destMatch[1].replace(/[*_~`]/g, '').trim()
  }

  let status = 'BERHASIL'
  if (/gagal|dibatalkan|kadaluarsa|failed/i.test(text)) status = 'GAGAL'
  else if (/menunggu|pending|diproses/i.test(text)) status = 'MENUNGGU'

  const destType = 'QRIS'
  const destName = destinationName ? ` (${destinationName})` : ''
  const summary = `${sourceMethod} ➔ ${destType}${destName} (GPT-4o)`

  return {
    isValidProof: Boolean(amount || sourceMethod !== 'LAINNYA'),
    amount,
    sourceMethod,
    destinationType: destType,
    destinationName: destinationName || 'RULLHHH DIGITAL MARKET',
    status,
    senderName: null,
    notes: null,
    confidence: 0.95,
    summary,
  }
}

/**
 * OpenAI GPT-4o-Mini Text & Vision AI Analyzer via ONLym-Api
 * Mengunggah gambar ke temporary host lalu menganalisis bukti struk dengan model GPT-4o-Mini
 */
export async function analyzePaymentProofWithGPT4oMini(
  imageBase64: string,
  apiKey?: string | null
): Promise<PaymentAnalysis | null> {
  const finalApiKey = apiKey?.trim() || process.env.ONLYM_API_KEY || ''
  if (!imageBase64 || !imageBase64.trim()) return null

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 7500) // Timeout 7.5 detik

  try {
    // 1. Upload buffer gambar ke tmpfiles.org untuk mendapatkan direct public URL
    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '')
    const buffer = Buffer.from(cleanBase64, 'base64')
    const formData = new FormData()
    formData.append('file', new Blob([buffer], { type: 'image/jpeg' }), 'proof.jpg')

    const uploadRes = await fetch('https://tmpfiles.org/api/v1/upload', {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    })

    if (!uploadRes.ok) {
      clearTimeout(timeoutId)
      return null
    }

    const uploadData = await uploadRes.json()
    const rawUrl = uploadData?.data?.url
    if (!rawUrl) {
      clearTimeout(timeoutId)
      return null
    }

    const directUrl = rawUrl.replace('tmpfiles.org/', 'tmpfiles.org/dl/')

    // 2. Kirim URL gambar ke endpoint GPT-4o-Mini
    const prompt =
      'Tolong analisis gambar struk bukti transfer pembayaran ini secara akurat. ' +
      'Ekstrak: 1. Nama Bank/E-Wallet asal, 2. Nominal Transfer, 3. Nama Penerima, 4. Status Transaksi.'

    const apiUrl = `https://onlym.my.id/ai/gpt-4o-mini?q=${encodeURIComponent(
      prompt
    )}&url=${encodeURIComponent(directUrl)}&apikey=${encodeURIComponent(finalApiKey)}`

    const aiRes = await fetch(apiUrl, { signal: controller.signal })
    clearTimeout(timeoutId)

    if (!aiRes.ok) return null

    const aiData = await aiRes.json()
    if (!aiData?.status || !aiData?.result) return null

    const parsed = parseOCRText(aiData.result)
    return parsed
  } catch (err: any) {
    clearTimeout(timeoutId)
    console.warn('[GPT-4o-Mini Vision Error]:', err.message || err)
    return null
  }
}

/**
 * Multi-Engine AI Payment Proof Analyzer
 * Menggunakan Google Gemini Flash Vision sebagai engine utama (~2-3 detik, tanpa hop upload pihak ketiga)
 * agar selalu aman di bawah batas timeout serverless Netlify, dengan GPT-4o-Mini sebagai fallback jika key Gemini kosong.
 */
export async function analyzePaymentProofWithAI(
  imageBase64: string,
  geminiApiKey?: string | null,
  onlymApiKey?: string | null
): Promise<PaymentAnalysis | null> {
  if (!imageBase64 || !imageBase64.trim()) return null

  // Engine 1 (Utama & Tercepat): Google Gemini Flash Vision langsung dari base64
  if (geminiApiKey && geminiApiKey.trim()) {
    try {
      const geminiResult = await analyzePaymentProofWithGemini(imageBase64, geminiApiKey)
      if (geminiResult && geminiResult.isValidProof) {
        console.log(
          `[AI Vision Engine: Gemini Flash] Sukses membaca struk: ${geminiResult.summary} (Nominal: Rp ${geminiResult.amount})`
        )
        return geminiResult
      }
    } catch (gErr: any) {
      console.warn('[Gemini Vision Failed]:', gErr.message || gErr)
    }
  }

  // Engine 2 (Fallback hanya jika tidak ada Gemini API key): GPT-4o-Mini Vision via ONLym
  if (!geminiApiKey?.trim() && onlymApiKey?.trim()) {
    try {
      const gptResult = await analyzePaymentProofWithGPT4oMini(imageBase64, onlymApiKey)
      if (gptResult && gptResult.isValidProof && gptResult.amount) {
        console.log(
          `[AI Vision Engine: GPT-4o-Mini] Sukses membaca struk: ${gptResult.summary} (Nominal: Rp ${gptResult.amount})`
        )
        return gptResult
      }
    } catch (err: any) {
      console.warn('[GPT-4o-Mini Vision Failed]:', err.message || err)
    }
  }

  return null
}
