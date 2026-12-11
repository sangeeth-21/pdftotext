import { useRef, useState } from 'react'


export function Dropzone({ status, title, onFiles }) {
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef(null)
  return (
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
        onFiles(e.dataTransfer.files)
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
          onFiles(e.target.files)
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
          <p className="drop-title">{title}</p>
          <p className="muted">or tap to choose a file</p>
          <span className="btn btn-primary">Choose PDF →</span>
        </>
      )}
    </div>
  )
}

export function FileBar({ files, onReset }) {
  return (
    <div className="file-bar">
      <span className="file-name">
        <span className="file-badge">PDF</span>
        {files.map((f) => f.name).join(', ')}
      </span>
      <button className="btn btn-ghost" onClick={onReset}>Upload another</button>
    </div>
  )
}

export function Breakdown({ title, entries }) {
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

export function Stat({ value, label, tone }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  )
}

export function SizeSummary({ summary }) {
  return (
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
                {size || '?'} <b>{n}</b>
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function MeeshoLogo({ small }) {
  return <span className={`platform-logo meesho-logo ${small ? 'sm' : ''}`}>M</span>
}

export function AmazonLogo({ small }) {
  return (
    <span className={`platform-logo amazon-logo ${small ? 'sm' : ''}`} aria-hidden>
      <svg viewBox="0 0 32 32" width="100%" height="100%">
        <text x="16" y="19" textAnchor="middle" fontFamily="Geist, system-ui, sans-serif" fontWeight="700" fontSize="17" fill="#fff">a</text>
        <path d="M8.5 21.5c4.6 2.8 10.4 2.8 15 0" fill="none" stroke="#ff9900" strokeWidth="2" strokeLinecap="round" />
        <path d="M21.2 20.2l2.6 1.1-.9 2.6" fill="none" stroke="#ff9900" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}

export function FlipkartLogo({ small }) {
  return <span className={`platform-logo flipkart-logo ${small ? 'sm' : ''}`}>F</span>
}
