// Amazon "Tax Invoice" pages carry the text; the shipping-label pages between
// them are images, so every order is read from its invoice page.
import { toLines } from '../meesho/parseLabels.js'

const lineText = (line) => line.items.map((i) => i.str).join(' ')
const money = (s) => {
  const all = String(s ?? '').match(/[\d,]+(?:\.\d+)?/g)
  return all ? Number(all[all.length - 1].replace(/,/g, '')) : null
}

// The value sits right of its label on the same line, or (on narrow layouts)
// directly beneath it.
function valueAfter(lines, label) {
  for (let i = 0; i < lines.length; i++) {
    const cell = lines[i].items.find((it) => it.str.replace(/\s+/g, ' ').startsWith(label))
    if (!cell) continue
    const own = cell.str.slice(cell.str.indexOf(':') + 1).trim()
    if (own) return own
    const right = lines[i].items.find((it) => it.x > cell.x + 5 && !it.str.includes(':'))
    const below = lines.slice(i + 1, i + 3).map((l) => l.items.find((it) => Math.abs(it.x - cell.x) < 6)).find(Boolean)
    if (right) {
      // A wrapped value continues under the label ("Credit" / "Card").
      const tail = below && right.x - cell.x > 20 && /^[A-Za-z]+$/.test(below.str) && !/\d/.test(right.str) && !/\s/.test(right.str) ? ' ' + below.str : ''
      return (right.str + tail).trim()
    }
    for (const next of lines.slice(i + 1, i + 3)) {
      const below = next.items.find((it) => Math.abs(it.x - cell.x) < 6)
      if (below) return below.str.trim()
    }
    return ''
  }
  return ''
}

function shippingName(lines) {
  const at = lines.findIndex((l) => l.items.some((it) => /^Shipping Address\s*:/.test(it.str)))
  if (at === -1) return ''
  // Name lines sit in the right column; the first is the buyer, the second
  // (when present) the person the parcel is addressed to.
  const names = []
  // Seller details in the left column interleave with these lines, so only
  // the right column is read.
  for (const line of lines.slice(at + 1, at + 8)) {
    const right = line.items.filter((it) => it.x > 290)
    if (!right.length) continue
    const t = right.map((i) => i.str).join(' ').trim()
    if (names.length && /[\d,]|State\/UT/.test(t)) break
    names.push(t)
    if (names.length === 2) break
  }
  return (names[1] || names[0] || '').trim()
}

function parseItems(lines) {
  const head = lines.findIndex((l) => l.items.some((it) => it.str === 'Description'))
  if (head === -1) return []
  const qtyX = lines.slice(head - 1, head + 2).flatMap((l) => l.items).find((it) => /^Qty/.test(it.str))?.x ?? 380
  const items = []
  let cur = null
  for (const line of lines.slice(head + 1)) {
    const t = lineText(line)
    if (/^TOTAL:/.test(t)) break
    for (const it of line.items) {
      if (it.x < 55 && /^\d+$/.test(it.str)) {
        cur = { desc: [], qty: 1, amount: null, open: true }
        items.push(cur)
      } else if (cur?.open && it.x < qtyX - 30 && !it.str.startsWith('₹')) {
        if (/^HSN:/.test(it.str)) cur.open = false
        else cur.desc.push(it.str)
      }
    }
    // Price row: "₹unit qty ₹net rate type ₹tax ₹total", split into any number of items.
    const row = line.items.filter((it) => it.x >= qtyX - 45).map((i) => i.str).join(' ')
    const m = row.match(/₹\s*[\d,.]+\s+(\d+)\s+₹/)
    if (cur && m && cur.amount == null) {
      cur.qty = Number(m[1])
      cur.amount = money(row)
    }
  }
  return items.map((it) => {
    const desc = it.desc.join(' ').replace(/\s+/g, ' ').trim()
    const m = desc.match(/\|\s*([A-Z0-9]{10})\s*\(\s*([^()]+?)\s*\)\s*$/)
    return {
      sku: m ? m[2].replace(/\s+/g, '') : '',
      asin: m ? m[1] : '',
      description: (m ? desc.slice(0, m.index) : desc).replace(/\s*\|\s*$/, '').trim(),
      qty: it.qty,
      amount: it.amount,
    }
  })
}

export function parseInvoicePage(items, pageNumber) {
  const lines = toLines(items)
  const all = lines.map(lineText).join('\n')
  if (!/Tax Invoice/.test(all)) return null
  const totalLine = lines.find((l) => /^TOTAL:/.test(lineText(l)))
  let payment = valueAfter(lines, 'Mode of Payment')
  if (/replacement/i.test(all)) payment = 'Replacement'
  else if (!payment) payment = 'COD'
  return {
    page: pageNumber,
    name: shippingName(lines),
    orderNo: valueAfter(lines, 'Order Number'),
    invoiceNo: valueAfter(lines, 'Invoice Number'),
    orderDate: valueAfter(lines, 'Order Date'),
    payment,
    amount: totalLine ? money(lineText(totalLine)) : null,
    products: parseItems(lines),
  }
}

export async function parseAmazonPdf(pdfjs, bytes, onProgress) {
  const task = pdfjs.getDocument({ data: bytes })
  const doc = await task.promise
  const orders = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const order = parseInvoicePage(content.items, p)
    if (order) orders.push(order)
    onProgress?.(p, doc.numPages)
  }
  await task.destroy()
  return orders
}

export const DEFAULT_AMAZON_SKUS = {
  'P9-OSPL-S29F': { name: 'Black avengers', size: 'XL' },
  '5T-3XCA-7OXJ': { name: 'Black avengers', size: 'M' },
  'ZS-HR3C-JDK2': { name: 'Black avengers', size: 'L' },
  'M8-L9JH-TAX2': { name: 'White avengers', size: 'XL' },
  'IA-K8Z3-DGPM': { name: 'White avengers', size: 'L' },
  '57-0OIU-IPRP': { name: 'White avengers', size: 'M' },
  'TT-1YTU-UIP2': { name: 'Red avengers', size: 'XL' },
  'P5-W3FB-S2NI': { name: 'Red avengers', size: 'L' },
  'K5-3P0F-R72K': { name: 'Red avengers', size: 'M' },
}

export function amazonLabel(product, skuMap) {
  const known = skuMap[product.sku]
  return {
    label: known?.name?.trim() || product.sku || 'Unknown item',
    size: known?.size?.trim() || '',
    known: Boolean(known?.name?.trim()),
  }
}

const itemText = (product, skuMap) => {
  const { label, size } = amazonLabel(product, skuMap)
  return `${label}${size ? ` - ${size}` : ''}${product.qty > 1 ? ` x${product.qty}` : ''}`
}

// One line per order (one parcel): items joined with ", " then the recipient.
export function formatAmazonLine(order, skuMap) {
  if (!order.products.length) return `?? Product not found (${order.name})`
  return `${order.products.map((p) => itemText(p, skuMap)).join(', ')} (${order.name})`
}

export const isPrepaid = (payment) => payment !== 'COD' && payment !== 'Replacement'
