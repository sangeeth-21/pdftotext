// Flipkart "invoice_labels" PDFs: one page per order, shipping label on top and
// the tax invoice below, both as text. The invoice's product cell carries the
// size ("... T-Shirt L ROGRE03 | Wrtdbt3 |"), the label only the SKU.
import { toLines, expandPageBoxes } from '../meesho/parseLabels.js'

const lineText = (line) => line.items.map((i) => i.str).join(' ')
const SIZE_RE = /^(XXS|XS|S|M|L|XL|XXL|XXXL|[2-6]XL|\d{2})$/i
const COLORS = ['Black', 'White', 'Grey', 'Gray', 'Blue', 'Navy', 'Red', 'Green', 'Mint', 'Maroon', 'Yellow', 'Pink', 'Purple', 'Orange', 'Brown', 'Beige', 'Olive', 'Lavender', 'Multicolor']

export function colorFrom(text = '') {
  const found = COLORS.filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(text))
  return found.join(' ')
}

function find(lines, re) {
  for (let i = 0; i < lines.length; i++) {
    const it = lines[i].items.find((x) => re.test(x.str))
    if (it) return { i, it }
  }
  return null
}

// Value printed directly under a label cell ("Order Id:" / "Invoice No:").
function below(lines, re) {
  const hit = find(lines, re)
  if (!hit) return ''
  for (const line of lines.slice(hit.i + 1, hit.i + 3)) {
    const v = line.items.find((x) => Math.abs(x.x - hit.it.x) < 6)
    if (v) return v.str.trim()
  }
  return ''
}

function parseProducts(lines) {
  const head = find(lines, /^Product$/)
  if (!head) return []
  const descX = lines[head.i].items.find((x) => x.str === 'Description')?.x ?? 200
  // The description column (HSN / tax) starts left of its centred header.
  const hsnX = Math.min(...lines.slice(head.i + 1).flatMap((l) => l.items).filter((x) => /^(HSN:|Handling Fee)/.test(x.str)).map((x) => x.x))
  const cut = Number.isFinite(hsnX) ? hsnX - 3 : descX - 30
  const qtyX = lines[head.i].items.find((x) => x.str === 'Qty')?.x ?? 277
  const text = []
  const rows = []
  for (const line of lines.slice(head.i + 1)) {
    if (/TOTAL (QTY|PRICE)/.test(lineText(line))) break
    if (line.items.some((x) => /^Handling Fee|^Shipping Charge/i.test(x.str))) continue
    const cells = line.items.filter((x) => x.x < cut).map((x) => x.str)
    if (cells.length) text.push(...cells)
    const q = line.items.find((x) => Math.abs(x.x - qtyX) < 10 && /^\d+$/.test(x.str))
    if (q) rows.push({ qty: Number(q.str), amount: Number(line.items[line.items.length - 1].str.replace(/,/g, '')) })
  }
  // Each product cell ends with "IMEI/SrNo: [[...]]".
  const blocks = text.join(' ').replace(/\s+/g, ' ').split(/IMEI\/SrNo:\s*\[\[[^\]]*\]\]/).map((s) => s.trim()).filter(Boolean)
  return blocks.map((block, k) => {
    const parts = block.split('|').map((s) => s.trim()).filter(Boolean)
    const words = (parts[0] || '').split(' ')
    const style = words.length > 2 ? words.pop() : ''
    const size = words.length && SIZE_RE.test(words[words.length - 1]) ? words.pop().toUpperCase() : ''
    const description = words.join(' ')
    return {
      sku: parts[1] || '',
      style,
      size,
      description,
      color: colorFrom(description),
      qty: rows[k]?.qty ?? 1,
      amount: Number.isFinite(rows[k]?.amount) ? rows[k].amount : null,
    }
  })
}

// Fallback when the invoice half is missing: "1 Wrtdbt3 | Wordle ... Grey T" + QTY column.
function parseLabelSkus(lines) {
  const head = find(lines, /^SKU ID \| Description/)
  if (!head) return []
  const qtyX = lines[head.i].items.find((x) => x.str === 'QTY')?.x ?? 387
  const out = []
  for (const line of lines.slice(head.i + 1, head.i + 8)) {
    const m = line.items[0] && lineText({ items: line.items.filter((x) => x.x < qtyX - 10) }).match(/^\d+\s+(\S+)\s*\|\s*(.*)$/)
    if (!m) continue
    const q = line.items.find((x) => Math.abs(x.x - qtyX) < 10 && /^\d+$/.test(x.str))
    out.push({ sku: m[1], style: '', size: '', description: m[2], color: colorFrom(m[2]), qty: q ? Number(q.str) : 1, amount: null })
  }
  return out
}

export function parseFlipkartPage(items, pageNumber) {
  const lines = toLines(items)
  const all = lines.map(lineText).join('\n')
  const nameHit = all.match(/Name:\s*(.+)/)
  if (!nameHit && !/Tax Invoice/.test(all)) return null
  const top = lines.find((l) => l.items.some((x) => /^(PREPAID|COD)$/.test(x.str)))
  const courier = lines.find((l) => l.items.some((x) => x.str === 'STD' || x.str === 'EXPRESS'))?.items.find((x) => /Logistics|Express|Delhivery|Ekart|Shadowfax|Xpress/i.test(x.str))?.str
  let products = parseProducts(lines)
  const labelSkus = parseLabelSkus(lines)
  if (!products.length) products = labelSkus
  const total = all.match(/TOTAL PRICE:\s*([\d,.]+)/)
  return {
    page: pageNumber,
    name: nameHit ? nameHit[1].replace(/\s*,\s*$/, '').trim() : '',
    payment: top?.items.find((x) => /^(PREPAID|COD)$/.test(x.str)).str === 'COD' ? 'COD' : top ? 'Prepaid' : '',
    courier: courier || '',
    awb: (all.match(/AWB No\.\s*(\S+)/) || [])[1] || '',
    orderNo: below(lines, /^Order Id:/) || (top?.items[0]?.str ?? ''),
    invoiceNo: below(lines, /^Invoice No:/),
    orderDate: ((all.match(/Order Date:\s*([\d-]+)/) || [])[1] || ''),
    amount: total ? Number(total[1].replace(/,/g, '')) : null,
    products,
  }
}

export async function parseFlipkartPdf(pdfjs, bytes, onProgress) {
  const task = pdfjs.getDocument({ data: expandPageBoxes(bytes) })
  const doc = await task.promise
  const orders = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const order = parseFlipkartPage(content.items, p)
    if (order) orders.push(order)
    onProgress?.(p, doc.numPages)
  }
  await task.destroy()
  return orders
}

export const DEFAULT_FLIPKART_SKUS = {
  Wrtdbt3: 'Grey AOP',
  Sfguih4: 'Black shorts',
  Bcdtqa5: 'Mint Green',
  lkbdst8: 'White BMW',
  Gtcdaq4: 'Blue AOP',
  Taiqud7: 'Black Avengers',
}

export function flipkartLabel(product, skuNames) {
  const name = skuNames[product.sku]?.trim()
  return { label: name || product.color || product.sku || 'Unknown item', known: Boolean(name) }
}

const itemText = (p, skuNames) =>
  `${flipkartLabel(p, skuNames).label}${p.size ? ` - ${p.size}` : ''}${p.qty > 1 ? ` x${p.qty}` : ''}`

export function formatFlipkartLine(order, skuNames) {
  if (!order.products.length) return `?? Product not found (${order.name})`
  return `${order.products.map((p) => itemText(p, skuNames)).join(', ')} (${order.name})`
}
