// Parses Meesho shipping-label PDFs (cropped or full) into orders.
//
// Cropped labels only hide the product table visually; its text is still in the
// page's content stream, so pdf.js returns it and we can read it.

const ROW_TOLERANCE = 2.5 // points: text items within this y-distance share a line

// Group pdf.js text items into visual lines, top to bottom, each sorted left to right.
export function toLines(items) {
  const sorted = items
    .filter((it) => it.str && it.str.trim())
    .map((it) => ({ str: it.str.trim(), x: it.transform[4], y: it.transform[5] }))
    .sort((a, b) => b.y - a.y || a.x - b.x)

  const lines = []
  for (const it of sorted) {
    const line = lines[lines.length - 1]
    if (line && Math.abs(line.y - it.y) <= ROW_TOLERANCE) line.items.push(it)
    else lines.push({ y: it.y, items: [it] })
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x)
  return lines
}

const lineText = (line) => line.items.map((i) => i.str).join(' ')

// Pick the header cell whose x is closest to the given x.
function nearestColumn(columns, x) {
  let best = null
  for (const col of columns) {
    if (!best || Math.abs(col.x - x) < Math.abs(best.x - x)) best = col
  }
  return best
}

const HEADER_KEYS = { SKU: 'sku', Size: 'size', Qty: 'qty', Color: 'color', 'Order No.': 'orderNo' }

// Parse one page's text items. A page normally holds one label, but we
// support several by starting a new order at every "Customer Address".
export function parsePage(items, pageNumber) {
  const lines = toLines(items)
  const orders = []
  let current = null

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const text = lineText(line)

    const addrCell = line.items.find((it) => /^Customer Address$/i.test(it.str))
    if (addrCell) {
      // The customer name is the next line's text in the left (address) column.
      const next = lines[i + 1]
      const nameItems = next ? next.items.filter((it) => it.x < addrCell.x + 240) : []
      current = {
        page: pageNumber,
        name: nameItems.map((it) => it.str).join(' ').trim(),
        payment: '',
        courier: '',
        products: [],
        // From the tax invoice (absent on e.g. Exchange labels)
        invoiceNo: '',
        orderDate: '',
        description: '',
        amount: null,
      }
      orders.push(current)
      const right = line.items.filter((it) => it !== addrCell).map((it) => it.str).join(' ')
      if (right) current.payment = right
      continue
    }

    if (!current) continue

    if (!current.courier) {
      const m = text.match(/\b(Valmo|Xpress Bees|Shadowfax|Delhivery|Ecom Express|Ekart|DTDC|Blue ?Dart)\b/i)
      if (m) current.courier = m[1]
    }

    // Invoice: "Invoice No." / "Order Date" labels with the value on the line below.
    for (const [label, key] of [['Invoice No.', 'invoiceNo'], ['Order Date', 'orderDate']]) {
      const cell = line.items.find((it) => it.str === label)
      // The value sits in the same column a line or two below (address lines can interleave).
      const below = cell && lines.slice(i + 1, i + 4).flatMap((l) => l.items).find((it) => Math.abs(it.x - cell.x) < 6)
      if (below && !current[key]) current[key] = below.str
    }

    // Invoice item table: Description | HSN | Qty | ... | Total, then a "Total" row.
    const descCell = line.items.find((it) => it.str === 'Description')
    const hsnCell = line.items.find((it) => it.str === 'HSN')
    if (descCell && hsnCell) {
      const desc = []
      let j = i + 1
      for (; j < lines.length; j++) {
        const first = lines[j].items[0]?.str || ''
        if (/^(Other Charges|Total)$/i.test(first) || /Customer Address/i.test(first)) break
        desc.push(...lines[j].items.filter((it) => it.x < hsnCell.x - 2).map((it) => it.str))
      }
      for (; j < lines.length; j++) {
        const items = lines[j].items
        if (/Customer Address/i.test(items[0]?.str || '')) break
        if (items[0]?.str === 'Total' && items.length > 1) {
          const amount = parseFloat(items[items.length - 1].str.replace(/^\s*Rs\.?\s*/i, '').replace(/,/g, ''))
          if (!Number.isNaN(amount)) current.amount = amount
          break
        }
      }
      // "Oversized Cotton T shirt DTF Sticker Print Pack of 1 - XL" -> drop the trailing size
      current.description = desc.join(' ').replace(/\s+-\s*[A-Z0-9]{1,4}$/i, '').replace(/\s+/g, ' ').trim()
      continue
    }

    // Product table header: SKU  Size  Qty  Color  Order No.
    const isHeader = line.items.some((it) => it.str === 'SKU') && line.items.some((it) => it.str === 'Size')
    if (!isHeader) continue

    const columns = line.items
      .filter((it) => HEADER_KEYS[it.str])
      .map((it) => ({ key: HEADER_KEYS[it.str], x: it.x }))

    // Rows follow until a line that isn't a product row.
    for (let j = i + 1; j < lines.length; j++) {
      const row = lines[j]
      const rowText = lineText(row)
      if (/TAX INVOICE|BILL TO|Customer Address|Description/i.test(rowText)) break
      const product = { sku: '', size: '', qty: 1, color: '', orderNo: '' }
      for (const cell of row.items) {
        const col = nearestColumn(columns, cell.x)
        if (!col) continue
        product[col.key] = product[col.key] && col.key !== 'qty' ? `${product[col.key]} ${cell.str}` : cell.str
      }
      if (!product.sku && !product.size) break
      product.qty = parseInt(product.qty, 10) || 1
      current.products.push(product)
      i = j
    }
  }
  return orders
}

// pdf.js drops text outside a page's visible box, and "cropped" Meesho labels
// hide the product table exactly there. Widen every MediaBox/CropBox (etc.) in a
// copy of the file. Each replacement has the same byte length as the original,
// so the cross-reference offsets stay valid.
const BOX_RE = /\/(MediaBox|CropBox|BleedBox|TrimBox|ArtBox)(\s*)\[[^\]]*\]/g
const WIDE_BOXES = ['[-9999 -9999 9999 9999]', '[-999 -999 9999 9999]', '[0 0 9999 9999]', '[0 0 3000 3000]', '[0 0 999 999]']

export function expandPageBoxes(bytes) {
  const src = new Uint8Array(bytes)
  let text = ''
  for (let i = 0; i < src.length; i += 0x8000) {
    text += String.fromCharCode.apply(null, src.subarray(i, i + 0x8000))
  }
  const out = new Uint8Array(src)
  let changed = false
  for (const m of text.matchAll(BOX_RE)) {
    const arrStart = m.index + m[0].indexOf('[')
    const arrLen = m.index + m[0].length - arrStart
    const wide = WIDE_BOXES.find((w) => w.length <= arrLen)
    if (!wide) continue
    const padded = wide.slice(0, -1) + ' '.repeat(arrLen - wide.length) + ']'
    for (let k = 0; k < arrLen; k++) out[arrStart + k] = padded.charCodeAt(k)
    changed = true
  }
  return changed ? out : src
}

// Load a PDF (ArrayBuffer/Uint8Array) with the given pdf.js module and parse every page.
export async function parseMeeshoPdf(pdfjs, bytes, onProgress) {
  const data = expandPageBoxes(bytes)
  const task = pdfjs.getDocument({ data })
  const doc = await task.promise
  const orders = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    orders.push(...parsePage(content.items, p))
    onProgress?.(p, doc.numPages)
  }
  await task.destroy()
  return orders
}

const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1)

// Product label for an SKU: the user's saved name, otherwise the colour.
export function productLabel(product, skuNames) {
  const named = skuNames[product.sku]?.trim()
  if (named) return { label: named, known: true }
  return { label: titleCase(product.color || product.sku || 'Unknown'), known: false }
}

// One output line per product: "Black avengers - M (Vicky)"
export function formatLine(order, product, skuNames) {
  const { label } = productLabel(product, skuNames)
  const qty = product.qty > 1 ? ` x${product.qty}` : ''
  return `${label} - ${product.size}${qty} (${order.name})`
}
