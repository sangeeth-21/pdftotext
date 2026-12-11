import { useState } from 'react'

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL']
export const sizeRank = (s) => {
  const i = SIZE_ORDER.indexOf(String(s).toUpperCase())
  return i === -1 ? 99 : i
}

let pdfjsPromise
export function loadPdfjs() {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })
  return pdfjsPromise
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
export const formatRupees = (n) => rupees.format(n)

export function useStoredState(key, defaults) {
  const [value, setValue] = useState(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(key) || '{}') }
    } catch {
      return { ...defaults }
    }
  })
  const update = (fn) =>
    setValue((prev) => {
      const next = typeof fn === 'function' ? fn(prev) : fn
      localStorage.setItem(key, JSON.stringify(next))
      return next
    })
  return [value, update]
}

export function useCopy() {
  const [copied, setCopied] = useState(false)
  async function copy(text) {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return [copied, copy]
}

export function downloadText(text, filename) {
  const blob = new Blob([text + '\n'], { type: 'text/plain' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

// [{label, size, qty}] -> [{label, total, sizes: [[size, n]]}]
export function summarize(items) {
  const map = new Map()
  for (const { label, size, qty } of items) {
    const sizes = map.get(label) || new Map()
    sizes.set(size, (sizes.get(size) || 0) + qty)
    map.set(label, sizes)
  }
  return [...map.entries()].map(([label, sizes]) => ({
    label,
    total: [...sizes.values()].reduce((a, b) => a + b, 0),
    sizes: [...sizes.entries()].sort((a, b) => sizeRank(a[0]) - sizeRank(b[0])),
  }))
}

export function countBy(list, key) {
  const m = new Map()
  for (const o of list) m.set(key(o), (m.get(key(o)) || 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}
