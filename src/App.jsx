import { useEffect, useMemo, useRef, useState } from 'react'
import { parseMeeshoPdf, productLabel, formatLine } from './meesho/parseLabels.js'
import './App.css'

const DEFAULT_SKU_NAMES = {
  '4i_MI0NC': 'Black avengers',
  HvN82qTv: 'White avengers',
}
const STORAGE_KEY = 'meesho-sku-names'
const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL']

function loadSkuNames() {
  try {
    return { ...DEFAULT_SKU_NAMES, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }
  } catch {
    return { ...DEFAULT_SKU_NAMES }
  }
}

let pdfjsPromise
function loadPdfjs() {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })
  return pdfjsPromise
}

const sizeRank = (s) => {
  const i = SIZE_ORDER.indexOf(String(s).toUpperCase())
  return i === -1 ? 99 : i
}

export default function App() {
  const [platform, setPlatform] = useState(null)

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <button className="brand" onClick={() => setPlatform(null)}>
            <span className="brand-mark" aria-hidden>
              <span />
              <span />
              <span />
            </span>
            <span>Label Reader</span>
          </button>
          {platform && <span className="crumb">/ {platform}</span>}
          <span className="topbar-tag">Private · offline</span>
        </div>
      </header>

      <main className="main">
        {platform === 'Meesho' ? <MeeshoReader onBack={() => setPlatform(null)} /> : <PlatformPicker onPick={setPlatform} />}
      </main>
    </div>
  )
}

function PlatformPicker({ onPick }) {
  return (
    <section className="picker">
      <div className="hero">
        <span className="eyebrow">
          <span className="dot" /> Runs in your browser · files never uploaded
        </span>
        <h1>
          Shipping labels in,
          <br />
          packing list out.
        </h1>
        <p className="lead">
          Drop the label PDF from your seller panel and get one clean line per order, ready to copy.
        </p>
        <div className="sample" aria-hidden>
          <span className="sample-k">output</span>
          <code>Black avengers - M (Vicky)</code>
        </div>
      </div>

      <div className="section-label">Choose a platform</div>
      <div className="platform-grid">
        <button className="platform-card" onClick={() => onPick('Meesho')}>
          <span className="platform-logo meesho-logo">M</span>
          <span className="platform-body">
            <span className="platform-name">Meesho</span>
            <span className="platform-hint">Sub-order labels PDF · cropped or full</span>
          </span>
          <span className="platform-arrow" aria-hidden>→</span>
        </button>
        <div className="platform-card is-soon" aria-disabled>
          <span className="platform-logo">+</span>
          <span className="platform-body">
            <span className="platform-name">More platforms</span>
            <span className="platform-hint">Coming soon</span>
          </span>
        </div>
      </div>

      <ol className="steps">
        <li>
          <span className="step-n">01</span>
          <b>Upload</b>
          <span>The Meesho label PDF, as downloaded.</span>
        </li>
        <li>
          <span className="step-n">02</span>
          <b>Read</b>
          <span>Customer, SKU, size and colour from every label, including the parts hidden by cropping.</span>
        </li>
        <li>
          <span className="step-n">03</span>
          <b>Copy</b>
          <span>The order list, plus a size count for each product to help you pack.</span>
        </li>
      </ol>
    </section>
  )
}

function MeeshoReader({ onBack }) {
  const [files, setFiles] = useState([])
  const [orders, setOrders] = useState([])
  const [status, setStatus] = useState({ state: 'idle' })
  const [skuNames, setSkuNames] = useState(loadSkuNames)
  const [dragging, setDragging] = useState(false)
  const [copied, setCopied] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(skuNames))
  }, [skuNames])

  async function handleFiles(list) {
    const pdfs = [...list].filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name))
    if (!pdfs.length) {
      setStatus({ state: 'error', message: 'Please choose a PDF file.' })
      return
    }
    setFiles(pdfs)
    setOrders([])
    setStatus({ state: 'loading', done: 0, total: 0 })
    try {
      const pdfjs = await loadPdfjs()
      const all = []
      for (const file of pdfs) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const result = await parseMeeshoPdf(pdfjs, bytes, (done, total) =>
          setStatus({ state: 'loading', done, total, file: file.name }),
        )
        all.push(...result.map((o) => ({ ...o, file: file.name })))
      }
      const missing = all.filter((o) => !o.products.length).length
      if (!all.length) throw new Error('No Meesho labels found in this PDF.')
      setOrders(all)
      setStatus({ state: 'done', missing })
    } catch (err) {
      setStatus({ state: 'error', message: err.message || 'Could not read this PDF.' })
    }
  }

  const rows = useMemo(
    () =>
      orders.flatMap((order) =>
        order.products.length
          ? order.products.map((product) => ({ order, product, ...productLabel(product, skuNames) }))
          : [{ order, product: null, label: '—', known: false }],
      ),
    [orders, skuNames],
  )

  const outputText = useMemo(
    () =>
      rows
        .map(({ order, product }) => (product ? formatLine(order, product, skuNames) : `?? Product not found (${order.name})`))
        .join('\n'),
    [rows, skuNames],
  )

  const skus = useMemo(() => {
    const map = new Map()
    for (const { order, product } of rows) {
      if (!product) continue
      const entry = map.get(product.sku) || { sku: product.sku, color: product.color, count: 0, description: '' }
      entry.count += product.qty
      entry.description ||= order.description
      map.set(product.sku, entry)
    }
    return [...map.values()].sort((a, b) => b.count - a.count)
  }, [rows])

  const summary = useMemo(() => {
    const map = new Map()
    for (const { product, label } of rows) {
      if (!product) continue
      const sizes = map.get(label) || new Map()
      sizes.set(product.size, (sizes.get(product.size) || 0) + product.qty)
      map.set(label, sizes)
    }
    return [...map.entries()].map(([label, sizes]) => ({
      label,
      total: [...sizes.values()].reduce((a, b) => a + b, 0),
      sizes: [...sizes.entries()].sort((a, b) => sizeRank(a[0]) - sizeRank(b[0])),
    }))
  }, [rows])

  const breakdown = useMemo(() => {
    const count = (key) => {
      const m = new Map()
      for (const o of orders) m.set(key(o), (m.get(key(o)) || 0) + 1)
      return [...m.entries()].sort((a, b) => b[1] - a[1])
    }
    return {
      couriers: count((o) => o.courier || 'Unknown'),
      payments: count((o) => paymentShort(o.payment)),
    }
  }, [orders])

  const orderValue = orders.reduce((sum, o) => sum + (o.amount || 0), 0)
  const pieces = rows.reduce((n, r) => n + (r.product?.qty || 0), 0)
  const unknownCount = rows.filter((r) => r.product && !r.known).length

  async function copyText() {
    await navigator.clipboard.writeText(outputText)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  function downloadText() {
    const blob = new Blob([outputText + '\n'], { type: 'text/plain' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = (files[0]?.name.replace(/\.pdf$/i, '') || 'meesho') + '_orders.txt'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  function reset() {
    setFiles([])
    setOrders([])
    setStatus({ state: 'idle' })
  }

  return (
    <section className="reader">
      <div className="reader-head">
        <button className="link-btn" onClick={onBack}>← All platforms</button>
        <h1 className="page-title">
          <span className="platform-logo meesho-logo sm">M</span> Meesho labels
        </h1>
        <p className="lead">Upload the Sub-order labels PDF from the Meesho supplier panel. Nothing leaves your browser.</p>
      </div>

      {status.state !== 'done' && (
        <div
          className={`dropzone ${dragging ? 'is-dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            handleFiles(e.dataTransfer.files)
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(e) => {
              handleFiles(e.target.files)
              e.target.value = ''
            }}
          />
          {status.state === 'loading' ? (
            <div className="progress-wrap">
              <p className="drop-title">Reading {status.file || 'PDF'}…</p>
              <div className="progress">
                <div className="progress-bar" style={{ width: status.total ? `${(status.done / status.total) * 100}%` : '8%' }} />
              </div>
              <p className="muted">{status.total ? `Page ${status.done} of ${status.total}` : 'Opening file'}</p>
            </div>
          ) : (
            <>
              <div className="drop-icon" aria-hidden>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
                </svg>
              </div>
              <p className="drop-title">Drop your Meesho label PDF here</p>
              <p className="muted">or tap to choose a file</p>
              <span className="btn btn-primary">Choose PDF →</span>
            </>
          )}
        </div>
      )}

      {status.state === 'error' && <div className="alert alert-error">{status.message}</div>}

      {status.state === 'done' && (
        <>
          <div className="file-bar">
            <span className="file-name">
              <span className="file-badge">PDF</span>
              {files.map((f) => f.name).join(', ')}
            </span>
            <button className="btn btn-ghost" onClick={reset}>Upload another</button>
          </div>

          <div className="stats">
            <Stat value={orders.length} label="Labels" />
            <Stat value={pieces} label="Pieces" />
            <Stat value={orderValue ? formatRupees(orderValue) : '—'} label="Invoice value" />
            <Stat value={unknownCount} label="Unnamed SKU" tone={unknownCount ? 'warn' : 'ok'} />
          </div>

          {status.missing > 0 && (
            <div className="alert alert-error">
              {status.missing} label(s) had no product details. Upload the full or cropped PDF straight from Meesho, not a screenshot or scan.
            </div>
          )}
          {unknownCount > 0 && (
            <div className="alert alert-warn">
              {unknownCount} order(s) use an SKU with no product name, so they show the colour instead. Name it under <b>Product names</b> below.
            </div>
          )}

          <div className="layout">
            <div className="card output-card">
              <div className="card-head">
                <h2>Order list</h2>
                <div className="actions">
                  <button className="btn btn-primary" onClick={copyText}>{copied ? 'Copied ✓' : 'Copy'}</button>
                  <button className="btn btn-ghost" onClick={downloadText}>Download .txt</button>
                </div>
              </div>
              <ol className="output">
                {rows.map(({ order, product, known }, i) => (
                  <li key={i} className={!product ? 'line-error' : known ? '' : 'line-warn'}>
                    {product ? formatLine(order, product, skuNames) : `?? Product not found (${order.name})`}
                  </li>
                ))}
              </ol>
            </div>

            <aside className="side">
              <div className="card">
                <h2>Packing summary</h2>
                <div className="summary">
                  {summary.map((s) => (
                    <div key={s.label} className="summary-row">
                      <div className="summary-title">
                        <span>{s.label}</span>
                        <b>{s.total}</b>
                      </div>
                      <div className="chips">
                        {s.sizes.map(([size, n]) => (
                          <span key={size} className="chip">
                            {size} <b>{n}</b>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <Breakdown title="By courier" entries={breakdown.couriers} />
                <Breakdown title="By payment" entries={breakdown.payments} />
              </div>

              <div className="card">
                <h2>Product names</h2>
                <p className="muted small">Meesho labels only carry the SKU. Name each SKU once; it's remembered on this device.</p>
                <div className="sku-list">
                  {skus.map(({ sku, color, count, description }) => (
                    <label key={sku} className={`sku-row ${skuNames[sku]?.trim() ? '' : 'is-unknown'}`}>
                      <span className="sku-meta">
                        <code>{sku}</code>
                        <span className="muted small">
                          {color} · {count} pc
                        </span>
                      </span>
                      {description && <span className="sku-desc">{description}</span>}
                      <input
                        value={skuNames[sku] || ''}
                        placeholder={`${color} (not named)`}
                        onChange={(e) => setSkuNames((prev) => ({ ...prev, [sku]: e.target.value }))}
                      />
                    </label>
                  ))}
                </div>
              </div>
            </aside>
          </div>

          <div className="card">
            <h2>Label details</h2>
            <div className="table-wrap">
              <table className="details">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Customer</th>
                    <th>Product</th>
                    <th>Size</th>
                    <th>Color</th>
                    <th>Qty</th>
                    <th>SKU</th>
                    <th>Courier</th>
                    <th>Payment</th>
                    <th>Amount</th>
                    <th>Order date</th>
                    <th>Order no.</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ order, product, label, known }, i) => (
                    <tr key={i} className={!product ? 'line-error' : known ? '' : 'line-warn'}>
                      <td data-label="#">{order.page}</td>
                      <td data-label="Customer">{order.name}</td>
                      <td data-label="Product">{label}</td>
                      <td data-label="Size">{product?.size}</td>
                      <td data-label="Color">{product?.color}</td>
                      <td data-label="Qty">{product?.qty}</td>
                      <td data-label="SKU"><code>{product?.sku}</code></td>
                      <td data-label="Courier">{order.courier}</td>
                      <td data-label="Payment">{paymentShort(order.payment)}</td>
                      <td data-label="Amount">{order.amount != null ? formatRupees(order.amount) : '—'}</td>
                      <td data-label="Order date">{order.orderDate || '—'}</td>
                      <td data-label="Order no.">{product?.orderNo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function paymentShort(p = '') {
  if (/^COD/i.test(p)) return 'COD'
  if (/prepaid/i.test(p)) return 'Prepaid'
  if (/exchange/i.test(p)) return 'Exchange'
  return p.replace(/^Check the payable amount on the app$/i, 'Check app') || '—'
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
function formatRupees(n) {
  return rupees.format(n)
}

function Breakdown({ title, entries }) {
  if (!entries.length) return null
  return (
    <div className="breakdown">
      <div className="breakdown-title">{title}</div>
      <div className="chips">
        {entries.map(([name, n]) => (
          <span key={name} className="chip">
            {name} <b>{n}</b>
          </span>
        ))}
      </div>
    </div>
  )
}

function Stat({ value, label, tone }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  )
}
