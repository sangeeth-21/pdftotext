import { useMemo, useState } from 'react'
import { parseMeeshoPdf, productLabel, formatLine } from './parseLabels.js'
import { Breakdown, Dropzone, FileBar, MeeshoLogo, SizeSummary, Stat } from '../ui.jsx'
import { countBy, downloadText, formatRupees, loadPdfjs, summarize, useCopy, useStoredState } from '../lib.js'

const DEFAULT_SKU_NAMES = {
  '4i_MI0NC': 'Black avengers',
  HvN82qTv: 'White avengers',
}

function paymentShort(p = '') {
  if (/^COD/i.test(p)) return 'COD'
  if (/prepaid/i.test(p)) return 'Prepaid'
  if (/exchange/i.test(p)) return 'Exchange'
  return p.replace(/^Check the payable amount on the app$/i, 'Check app') || '—'
}

export default function MeeshoReader({ onBack }) {
  const [files, setFiles] = useState([])
  const [orders, setOrders] = useState([])
  const [status, setStatus] = useState({ state: 'idle' })
  const [skuNames, setSkuNames] = useStoredState('meesho-sku-names', DEFAULT_SKU_NAMES)
  const [copied, copy] = useCopy()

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
      if (!all.length) throw new Error('No Meesho labels found in this PDF. For Amazon invoices, go back and choose Amazon.')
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

  const summary = useMemo(
    () => summarize(rows.filter((r) => r.product).map((r) => ({ label: r.label, size: r.product.size, qty: r.product.qty }))),
    [rows],
  )

  const orderValue = orders.reduce((sum, o) => sum + (o.amount || 0), 0)
  const pieces = rows.reduce((n, r) => n + (r.product?.qty || 0), 0)
  const unknownCount = rows.filter((r) => r.product && !r.known).length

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
          <MeeshoLogo small /> Meesho labels
        </h1>
        <p className="lead">Upload the Sub-order labels PDF from the Meesho supplier panel. Nothing leaves your browser.</p>
      </div>

      {status.state !== 'done' && <Dropzone status={status} title="Drop your Meesho label PDF here" onFiles={handleFiles} />}

      {status.state === 'error' && <div className="alert alert-error">{status.message}</div>}

      {status.state === 'done' && (
        <>
          <FileBar files={files} onReset={reset} />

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
                  <button className="btn btn-primary" onClick={() => copy(outputText)}>{copied ? 'Copied ✓' : 'Copy'}</button>
                  <button
                    className="btn btn-ghost"
                    onClick={() => downloadText(outputText, (files[0]?.name.replace(/\.pdf$/i, '') || 'meesho') + '_orders.txt')}
                  >
                    Download .txt
                  </button>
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
                <SizeSummary summary={summary} />
                <Breakdown title="By courier" entries={countBy(orders, (o) => o.courier || 'Unknown')} />
                <Breakdown title="By payment" entries={countBy(orders, (o) => paymentShort(o.payment))} />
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
