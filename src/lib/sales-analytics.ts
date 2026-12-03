export interface AnalyticsTxItem {
  productId: string
  productName: string
  quantity: number
  price: number
  buyPrice: number
  discount: number
  subtotal: number
  product?: {
    name?: string | null
    buyPrice?: number | null
  } | null
}

export interface AnalyticsTransaction {
  total: number
  discount: number
  paymentMethod: string
  createdAt: Date | string
  items: AnalyticsTxItem[]
}

export function getItemHpp(item: AnalyticsTxItem): number {
  return typeof item.buyPrice === 'number' && item.buyPrice > 0
    ? item.buyPrice
    : item.product?.buyPrice || 0
}

export function computeTransactionMetrics(tx: AnalyticsTransaction) {
  let capital = 0
  let grossItemRevenue = 0

  for (const item of tx.items) {
    const hpp = getItemHpp(item)
    const itemRevenue =
      typeof item.subtotal === 'number' && item.subtotal >= 0
        ? item.subtotal
        : (item.price - (item.discount || 0)) * item.quantity
    capital += hpp * item.quantity
    grossItemRevenue += itemRevenue
  }

  const txDiscount = tx.discount || 0
  const profit = grossItemRevenue - capital - txDiscount

  return {
    capital,
    grossItemRevenue,
    profit,
    txDiscount,
  }
}
