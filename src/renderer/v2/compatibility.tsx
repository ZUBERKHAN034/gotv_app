import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { GlassButton } from '../components/liquid-glass/glass-button'
import { GlassSelect } from '../components/liquid-glass/glass-select'
import { RangeSlider } from '../components/liquid-glass/controls/RangeSlider'
import { GlassPopover, GlassPopoverContent, GlassPopoverTrigger } from '../components/liquid-glass/glass-popover'

function CompatibilityScreen() {
  const [country, setCountry] = useState('all')
  const [volume, setVolume] = useState(48)
  return <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-10 px-12 py-16 text-white">
    <header className="flex items-center justify-between gap-6">
      <div><p className="text-sm text-sky-300">GO TV v2 · compatibility check</p><h1 className="mt-2 text-4xl font-semibold tracking-tight">Liquid Glass in Electron</h1></div>
      <GlassButton material="tinted" className="bg-sky-600 text-white" onClick={() => { document.documentElement.classList.toggle('light') }}>Toggle appearance</GlassButton>
    </header>
    <p className="max-w-2xl text-slate-300">This local screen checks the vendored controls, keyboard focus, Electron CSP, WebGL fallback, and idle rendering before playback UI is migrated.</p>
    <section className="flex flex-wrap items-end gap-6 rounded-3xl border border-white/10 bg-[#151c28] p-8">
      <GlassSelect label="Country" options={[{ value: 'all', label: 'All countries' }, { value: 'in', label: 'India' }, { value: 'gb', label: 'United Kingdom' }]} value={country} onValueChange={value => setCountry(value ?? 'all')} />
      <GlassPopover><GlassPopoverTrigger>Playlist source</GlassPopoverTrigger><GlassPopoverContent><p className="p-6 text-sm">Validated list · IPTV-org</p></GlassPopoverContent></GlassPopover>
      <GlassButton material="tinted" className="bg-sky-600 text-white">Continue</GlassButton>
    </section>
    <section className="rounded-3xl border border-white/10 bg-[#151c28] p-8"><h2 className="mb-6 text-xl font-semibold">Volume</h2><div className="max-w-md"><RangeSlider label="Volume" value={volume} onChange={setVolume} size="sm" /></div></section>
  </main>
}

const root = document.getElementById('v2-probe')
if (root) createRoot(root).render(<CompatibilityScreen />)
