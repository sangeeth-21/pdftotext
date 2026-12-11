import { useMemo, useState } from 'react'
import { parseFlipkartPdf, flipkartLabel, formatFlipkartLine, DEFAULT_FLIPKART_SKUS } from './parseFlipkart.js'
import { Breakdown, Dropzone, FileBar, FlipkartLogo, SizeSummary, Stat } from '../ui.jsx'
import { countBy, downloadText, formatRupees, loadPdfjs, summarize, useCopy, useStoredState } from '../lib.js'

export default function FlipkartReader({ onBack }) {
  const [files, setFiles] = useState([])
  const [orders, setOrders] = useState([])
  const [status, setStatus] = useState({ state: 'idle' })
  const [skuNames, setSkuNames] = useStoredState('flipkart-sku-names', DEFAULT_FLIPKART_SKUS)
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
        const result = await parseFlipkartPdf(pdfjs, bytes, (done, total) =>
          setStatus({ state: 'loading', done, total, file: file.name }),
        )
        all.push(...result.map((o) => ({ ...o, file: file.name })))
      }
      if (!all.length) throw new Error('No Flipkart labels found in this PDF. For Meesho or Amazon, go back and choose that platform.')
      setOrders(all)
      setStatus({
        state: 'done',
        missing: all.filter((o) => !o.products.length).length,
        noSize: all.filter((o) => o.products.some((p) => !p.size)).length,
      })
    } catch (err) {
      setStatus({ state: 'error', message: err.message || 'Could not read this PDF.' })
    }
  }

  const lines = useMemo(
    () =>
      orders.map((order) => {
        const items = order.products.map((p) => ({ product: p, ...flipkartLabel(p, skuNames) }))
        return {
          order,
          items,
          text: formatFlipkartLine(order, skuNames),
          known: items.length > 0 && items.every((i) => i.known && i.product.size),
          pieces: order.products.reduce((n, p) => n + p.qty, 0),
        }
      }),
    [orders, skuNames],
  )
  const outputText = lines.map((l) => l.text).join('\n')

  const skus = useMemo(() => {
    const map = new Map()
    for (const { order } of lines)
      for (const p of order.products) {
        const e = map.get(p.sku) || { sku: p.sku, color: p.color, description: p.description, count: 0 }
        e.count += p.qty
        map.set(p.sku, e)
      }
    return [...map.values()].sort((a, b) => b.count - a.count)
  }, [lines])

  const summary = useMemo(
    () => summarize(lines.flatMap((l) => l.items.map((i) => ({ label: i.label, size: i.product.size, qty: i.product.qty })))),
    [lines],
  )

  const pieces = lines.reduce((n, l) => n + l.pieces, 0)
  const value = orders.reduce((n, o) => n + (o.amount || 0), 0)
  const codCount = orders.filter((o) => o.payment === 'COD').length
  const unnamed = skus.filter((s) => !skuNames[s.sku]?.trim()).length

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
          <FlipkartLogo small /> Flipkart labels
        </h1>
        <p className="lead">
          Upload the invoice + label PDF from the Flipkart seller hub. Size is read from each invoice. Nothing leaves your browser.
        </p>
      </div>

      {status.state !== 'done' && <Dropzone status={status} title="Drop your Flipkart label PDF here" onFiles={handleFiles} />}

      {status.state === 'error' && <div className="alert alert-error">{status.message}</div>}

      {status.state === 'done' && (
        <>
          <FileBar files={files} onReset={reset} />

          <div className="stats">
            <Stat value={orders.length} label="Orders" />
            <Stat value={pieces} label="Pieces" />
            <Stat value={value ? formatRupees(value) : '—'} label="Invoice value" />
            <Stat value={codCount} label="Cash on delivery" />
            <Stat value={unnamed} label="Unnamed SKU" tone={unnamed ? 'warn' : 'ok'} />
          </div>

          {status.missing > 0 && (
            <div className="alert alert-error">{status.missing} label(s) had no product details. Upload the PDF straight from Flipkart, not a scan.</div>
          )}
          {status.noSize > 0 && (
            <div className="alert alert-warn">
              {status.noSize} order(s) have no size because the invoice half of the page is missing. Download the labels with invoices to get sizes.
            </div>
          )}
          {unnamed > 0 && (
            <div className="alert alert-warn">
              {unnamed} SKU(s) have no product name, so their orders show the colour instead. Name them under <b>Product names</b>.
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
                    onClick={() => downloadText(outputText, (files[0]?.name.replace(/\.pdf$/i, '') || 'flipkart') + '_orders.txt')}
                  >
                    Download .txt
                  </button>
                </div>
              </div>
              <ol className="output">
                {lines.map(({ order, text, known, items, pieces: n }, i) => (
                  <li key={i} className={!items.length ? 'line-error' : known ? '' : 'line-warn'}>
                    <span className="line-text">{text}</span>
                    <span className="line-tags">
                      {items.length > 1 && <span className="tag tag-multi">{items.length} items</span>}
                      {n > 1 && <span className="tag tag-qty">{n} pcs</span>}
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
                <Breakdown title="By payment" entries={countBy(orders, (o) => o.payment || '—')} />
                <Breakdown title="By courier" entries={countBy(orders, (o) => o.courier || 'Unknown')} />
              </div>

              <div className="card">
                <h2>Product names</h2>
                <p className="muted small">Flipkart labels carry the SKU; the size comes from the invoice. Name each SKU once; it's remembered on this device.</p>
                <div className="sku-list">
                  {skus.map(({ sku, color, description, count }) => (
                    <label key={sku} className={`sku-row ${skuNames[sku]?.trim() ? '' : 'is-unknown'}`}>
                      <span className="sku-meta">
                        <code>{sku}</code>
                        <span className="muted small">
                          {color || '—'} · {count} pc
                        </span>
                      </span>
                      {description && <span className="sku-desc">{description}</span>}
                      <input
                        value={skuNames[sku] || ''}
                        placeholder={`${color || sku} (not named)`}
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
                    <th>Payment</th>
                    <th>Amount</th>
                    <th>Order date</th>
                    <th>AWB</th>
                    <th>Order ID</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.flatMap(({ order, items }, i) =>
                    (items.length ? items : [null]).map((it, j) => (
                      <tr key={`${i}-${j}`} className={!it ? 'line-error' : it.known && it.product.size ? '' : 'line-warn'}>
                        <td data-label="#">{order.page}</td>
                        <td data-label="Customer">{order.name}</td>
                        <td data-label="Product">{it?.label ?? '—'}</td>
                        <td data-label="Size">{it?.product.size || '—'}</td>
                        <td data-label="Color">{it?.product.color || '—'}</td>
                        <td data-label="Qty">{it?.product.qty}</td>
                        <td data-label="SKU"><code>{it?.product.sku}</code></td>
                        <td data-label="Payment">{order.payment}</td>
                        <td data-label="Amount">{it?.product.amount != null ? formatRupees(it.product.amount) : '—'}</td>
                        <td data-label="Order date">{order.orderDate || '—'}</td>
                        <td data-label="AWB">{order.awb}</td>
                        <td data-label="Order ID">{order.orderNo}</td>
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
