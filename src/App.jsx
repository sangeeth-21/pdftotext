import { useState } from 'react'
import MeeshoReader from './meesho/MeeshoReader.jsx'
import AmazonReader from './amazon/AmazonReader.jsx'
import FlipkartReader from './flipkart/FlipkartReader.jsx'
import { AmazonLogo, FlipkartLogo, MeeshoLogo } from './ui.jsx'
import './App.css'

const READERS = { Meesho: MeeshoReader, Amazon: AmazonReader, Flipkart: FlipkartReader }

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
        {platform ? (
          (() => {
            const Reader = READERS[platform]
            return <Reader onBack={() => setPlatform(null)} />
          })()
        ) : (
          <PlatformPicker onPick={setPlatform} />
        )}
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
          <MeeshoLogo />
          <span className="platform-body">
            <span className="platform-name">Meesho</span>
            <span className="platform-hint">Sub-order labels PDF · cropped or full</span>
          </span>
          <span className="platform-arrow" aria-hidden>→</span>
        </button>
        <button className="platform-card" onClick={() => onPick('Amazon')}>
          <AmazonLogo />
          <span className="platform-body">
            <span className="platform-name">Amazon</span>
            <span className="platform-hint">Labels + tax invoices PDF · multi-item orders</span>
          </span>
          <span className="platform-arrow" aria-hidden>→</span>
        </button>
        <button className="platform-card" onClick={() => onPick('Flipkart')}>
          <FlipkartLogo />
          <span className="platform-body">
            <span className="platform-name">Flipkart</span>
            <span className="platform-hint">Invoice + label PDF · size from invoice</span>
          </span>
          <span className="platform-arrow" aria-hidden>→</span>
        </button>
      </div>

      <ol className="steps">
        <li>
          <span className="step-n">01</span>
          <b>Upload</b>
          <span>The Meesho, Amazon or Flipkart label PDF, as downloaded.</span>
        </li>
        <li>
          <span className="step-n">02</span>
          <b>Read</b>
          <span>Customer, SKU, size and quantity from every label or invoice, including the parts hidden by cropping.</span>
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
