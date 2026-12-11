import { useMemo, useState } from 'react'
import { parseAmazonPdf, amazonLabel, formatAmazonLine, DEFAULT_AMAZON_SKUS } from './parseAmazon.js'
import { AmazonLogo, Breakdown, Dropzone, FileBar, SizeSummary, Stat } from '../ui.jsx'
import { countBy, downloadText, formatRupees, loadPdfjs, summarize, useCopy, useStoredState } from '../lib.js'

const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL']

export default function AmazonReader({ onBack }) {
  const [files, setFiles] = useState([])
  const [orders, setOrders] = useState([])
  const [status, setStatus] = useState({ state: 'idle' })
  const [skuMap, setSkuMap] = useStoredState('amazon-sku-map', DEFAULT_AMAZON_SKUS)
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
        const result = await parseAmazonPdf(pdfjs, bytes, (done, total) =>
          setStatus({ state: 'loading', done, total, file: file.name }),
        )
        all.push(...result.map((o) => ({ ...o, file: file.name })))
      }
      if (!all.length) throw new Error('No Amazon tax invoices found in this PDF. For Meesho labels, go back and choose Meesho.')
      setOrders(all)
      setStatus({ state: 'done', missing: all.filter((o) => !o.products.length).length })
    } catch (err) {
      setStatus({ state: 'error', message: err.message || 'Could not read this PDF.' })
    }
  }

  const lines = useMemo(
    () =>
      orders.map((order) => {
        const items = order.products.map((p) => ({ product: p, ...amazonLabel(p, skuMap) }))
        return {
          order,
          items,
          text: formatAmazonLine(order, skuMap),
          known: items.length > 0 && items.every((i) => i.known && i.size),
          pieces: order.products.reduce((n, p) => n + p.qty, 0),
        }
      }),
    [orders, skuMap],
  )
  const outputText = lines.map((l) => l.text).join('\n')

  const skus = useMemo(() => {
    const map = new Map()
    for (const { order } of lines)
      for (const p of order.products) {
        const e = map.get(p.sku) || { sku: p.sku, asin: p.asin, description: p.description, count: 0 }
        e.count += p.qty
        map.set(p.sku, e)
      }
    return [...map.values()].sort((a, b) => b.count - a.count)
  }, [lines])

  const summary = useMemo(
    () => summarize(lines.flatMap((l) => l.items.map((i) => ({ label: i.label, size: i.size, qty: i.product.qty })))),
    [lines],
  )

  const pieces = lines.reduce((n, l) => n + l.pieces, 0)
  const value = orders.reduce((n, o) => n + (o.amount || 0), 0)
  const codCount = orders.filter((o) => o.payment === 'COD').length
  const unmapped = skus.filter((s) => !skuMap[s.sku]?.name?.trim() || !skuMap[s.sku]?.size?.trim()).length

  const setSku = (sku, field, v) => setSkuMap((prev) => ({ ...prev, [sku]: { ...prev[sku], [field]: v } }))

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
          <AmazonLogo small /> Amazon orders
        </h1>
        <p className="lead">
          Upload the labels + invoices PDF from Seller Central. Each order is read from its tax invoice page. Nothing leaves your browser.
        </p>
      </div>

      {status.state !== 'done' && <Dropzone status={status} title="Drop your Amazon label PDF here" onFiles={handleFiles} />}

      {status.state === 'error' && <div className="alert alert-error">{status.message}</div>}

      {status.state === 'done' && (
        <>
          <FileBar files={files} onReset={reset} />

          <div className="stats">
            <Stat value={orders.length} label="Orders" />
            <Stat value={pieces} label="Pieces" />
            <Stat value={value ? formatRupees(value) : '—'} label="Invoice value" />
            <Stat value={codCount} label="Cash on delivery" />
            <Stat value={unmapped} label="Unmapped SKU" tone={unmapped ? 'warn' : 'ok'} />
          </div>

          {status.missing > 0 && (
            <div className="alert alert-error">{status.missing} invoice(s) had no product lines. Check those orders in Seller Central.</div>
          )}
          {unmapped > 0 && (
            <div className="alert alert-warn">
              {unmapped} SKU(s) have no product name or size yet, so their orders show the raw SKU. Fill them in under <b>SKU names</b>.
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
                    onClick={() => downloadText(outputText, (files[0]?.name.replace(/\.pdf$/i, '') || 'amazon') + '_orders.txt')}
                  >
                    Download .txt
                  </button>
                </div>
              </div>
              <p className="muted small">
                One line per parcel. Orders with several items or quantities are tagged so they're not packed short.
              </p>
              <ol className="output">
                {lines.map(({ order, text, known, items, pieces: n }, i) => (
                  <li key={i} className={!items.length ? 'line-error' : known ? '' : 'line-warn'}>
                    <span className="line-text">{text}</span>
                    <span className="line-tags">
                      {items.length > 1 && <span className="tag tag-multi">{items.length} items</span>}
                      {n > 1 && <span className="tag tag-qty">{n} pcs</span>}
                      {order.payment === 'Replacement' && <span className="tag tag-repl">Replacement</span>}
                      {order.payment === 'COD' && <span className="tag">COD</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            <aside className="side">
              <div className="card">
                <h2>Packing summary</h2>
                <SizeSummary summary={summary} />
                <Breakdown title="By payment" entries={countBy(orders, (o) => o.payment)} />
                <Breakdown title="By order date" entries={countBy(orders, (o) => o.orderDate || '—')} />
              </div>

              <div className="card">
                <h2>SKU names</h2>
                <p className="muted small">Amazon invoices only carry the SKU. Set the name and size once; it's remembered on this device.</p>
                <div className="sku-list">
                  {skus.map(({ sku, asin, description, count }) => {
                    const v = skuMap[sku] || {}
                    return (
                      <div key={sku} className={`sku-row ${v.name?.trim() && v.size?.trim() ? '' : 'is-unknown'}`}>
                        <span className="sku-meta">
                          <code>{sku}</code>
                          <span className="muted small">
                            {asin} · {count} pc
                          </span>
                        </span>
                        {description && <span className="sku-desc">{description}</span>}
                        <div className="sku-inputs">
                          <input
                            aria-label={`Product name for ${sku}`}
                            value={v.name || ''}
                            placeholder="Product name"
                            onChange={(e) => setSku(sku, 'name', e.target.value)}
                          />
                          <input
                            aria-label={`Size for ${sku}`}
                            className="size-input"
                            list="amazon-sizes"
                            value={v.size || ''}
                            placeholder="Size"
                            onChange={(e) => setSku(sku, 'size', e.target.value.toUpperCase())}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
                <datalist id="amazon-sizes">
                  {SIZES.map((s) => <option key={s} value={s} />)}
                </datalist>
              </div>
            </aside>
          </div>

          <div className="card">
            <h2>Invoice details</h2>
            <div className="table-wrap">
              <table className="details">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Customer</th>
                    <th>Product</th>
                    <th>Size</th>
                    <th>Qty</th>
                    <th>SKU</th>
                    <th>Payment</th>
                    <th>Amount</th>
                    <th>Order date</th>
                    <th>Invoice no.</th>
                    <th>Order no.</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.flatMap(({ order, items }, i) =>
                    (items.length ? items : [null]).map((it, j) => (
                      <tr key={`${i}-${j}`} className={!it ? 'line-error' : it.known && it.size ? '' : 'line-warn'}>
                        <td data-label="#">{i + 1}</td>
                        <td data-label="Customer">{order.name}</td>
                        <td data-label="Product">{it?.label ?? '—'}</td>
                        <td data-label="Size">{it?.size || '—'}</td>
                        <td data-label="Qty">{it?.product.qty}</td>
                        <td data-label="SKU"><code>{it?.product.sku}</code></td>
                        <td data-label="Payment">{order.payment}</td>
                        <td data-label="Amount">{it?.product.amount != null ? formatRupees(it.product.amount) : '—'}</td>
                        <td data-label="Order date">{order.orderDate || '—'}</td>
                        <td data-label="Invoice no.">{order.invoiceNo}</td>
                        <td data-label="Order no.">{order.orderNo}</td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
