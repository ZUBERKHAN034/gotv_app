import { LAUNCH_SWEEP } from './launch-transition'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { icon, onRemove } from '../dom'
import { setFocus } from '../nav/focus'
import { GlassButton } from '../components/liquid-glass/glass-button'
import { GlassLayer } from '../components/liquid-glass/glass-layer'
import { GlassActionButton } from '../components/liquid-glass/glass-action-button'
import { GlassCard } from '../components/liquid-glass/glass-card'
import { GlassInput, type GlassInputProps } from '../components/liquid-glass/glass-input'
import { GlassToaster, createToaster } from '../components/liquid-glass/glass-toast'
import { GlassTabs } from '../components/liquid-glass/glass-tabs'
import { GlassPopover, GlassPopoverTrigger, GlassPopoverContent, GlassPopoverTitle, GlassPopoverClose } from '../components/liquid-glass/glass-popover'
import { GlassSelect } from '../components/liquid-glass/glass-select'
import { GlassDropdownMenu, GlassDropdownMenuTrigger, GlassDropdownMenuContent, GlassDropdownMenuItem } from '../components/liquid-glass/glass-dropdown-menu'
import { GlassMenu, GlassMenuTrigger, GlassMenuContent, GlassMenuLabel, GlassMenuRadioGroup, GlassMenuRadioItem } from '../components/liquid-glass/glass-menu'
import { GlassDialog, GlassDialogContent, GlassDialogTitle, GlassDialogDescription, GlassDialogFooter, GlassDialogClose } from '../components/liquid-glass/glass-dialog'
import { Checkbox } from '../components/liquid-glass/controls/Checkbox'
import { RangeSlider } from '../components/liquid-glass/controls/RangeSlider'
import { setGlassTempo } from '../components/liquid-glass/engine'

setGlassTempo('quick')

/** React owns each kit island. DOM screens dispose it before removing its host. */
function island(className: string) {
  const el = document.createElement('div')
  el.className = className
  el.dataset.v2Root = ''
  const root = createRoot(el)
  let disposed = false
  const dispose = () => { if (!disposed) { disposed = true; root.unmount() } }
  onRemove(el, dispose)
  return { el, dispose, render: (node: ReactNode) => { if (!disposed) flushSync(() => root.render(node)) } }
}

function symbol(name: string) {
  return <span className="v2-kit-symbol" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon(name, 20).innerHTML }} />
}
function focus(event: React.FocusEvent<HTMLElement>) {
  if (event.currentTarget.matches(':focus-visible')) {
    document.documentElement.classList.add('keyboard-nav')
    document.documentElement.classList.remove('pointer-nav')
  }
  setFocus(event.currentTarget)
}

/** Keep the screen's DOM handlers inside an actual library Card. */
function Contents({ nodes, onMount }: { nodes: Node[]; onMount?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { ref.current?.append(...nodes); onMount?.() }, [nodes])
  return <div ref={ref} className="v2-card-content" />
}
export function installLiquidSurfaces(screen: HTMLElement) {
  const intro = screen.querySelector<HTMLElement>(':scope > .lleft')
  const panel = screen.querySelector<HTMLElement>(':scope > .card2, :scope > .desktop-login-panel')
  if (intro && panel) {
    screen.classList.add('setup-screen')
    intro.classList.add('setup-intro')
    panel.prepend(intro)

  }
  for (const surface of screen.querySelectorAll<HTMLElement>('.card2, .desktop-login-panel')) {
    if (surface.dataset.kitCard) continue
    surface.dataset.kitCard = ''
    const nodes = Array.from(surface.childNodes)
    const card = island('v2-card-island')
    surface.appendChild(card.el)
    card.render(<GlassCard tint={.38} blur={3} live={screen.classList.contains('onboarding-art')} className="v2-kit-card rounded-3xl"><Contents nodes={nodes} /></GlassCard>)
  }
}

/** Static glass for the Guide dock; live streams stay in the preview tiles. */
export function glassGuideCard(nodes: Node[]) {
  const view = island('guide-glass-slot')
  view.render(<GlassCard tint={.48} blur={8} live={false} optics={{ borderAlpha: .22, refraction: .5 }} className="guide-glass-card rounded-2xl">
    <Contents nodes={nodes} />
  </GlassCard>)
  return view.el
}

/** Paired carousel chevrons share one glass surface and a quiet divider. */
export function glassHeroArrows(previous: () => void, next: () => void) {
  const view = island('hero-arrow-slot')
  view.render(<div data-glass-host="" className="hero-arrow-glass rounded-full">
    <GlassLayer material="clear" tint={.16} blur={0} live={false} pull={false} />
    <div className="hero-arrow-buttons">
      <button type="button" data-f="" aria-label="Previous featured channel" title="Previous featured channel" onFocus={focus} onClick={previous}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <span className="hero-arrow-divider" aria-hidden="true" />
      <button type="button" data-f="" aria-label="Next featured channel" title="Next featured channel" onFocus={focus} onClick={next}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
  </div>)
  return view.el
}

export function glassLaunchStatus(returning = false, name = '') {
  const view = island('launch-status-slot')
  view.render(<GlassCard tint={.5} blur={3} optics={{ cursorLight: false, light: 0, dispersion: 0 }} className="launch-glass-panel">
    <div className="launch-indicator" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => <span key={i} style={{ transform: `rotate(${i * 30}deg)`, animationDelay: `${-1.2 + i * .1}s` }} />)}
    </div>
    <div className="launch-message"><h1>{returning ? 'Welcome back' : 'Welcome'}{name ? `, ${name}` : ''}</h1><p>Getting your channels ready</p></div>
  </GlassCard>)
  view.el.setAttribute('role', 'status')
  return view.el
}

export function glassNavigation(items: Array<{ label: string; name: string; icon: string }>, active: string, navigate: (name: string) => void) {
  const view = island('nav')
  view.el.setAttribute('aria-label', 'Main navigation')
  view.el.setAttribute('role', 'navigation')
  view.render(<>{items.map(item => <button key={item.name} type="button"
    className={'pill' + (item.name === active ? ' on' : '')} data-f="" data-tab={item.name}
    aria-current={item.name === active ? 'page' : undefined} onFocus={focus}
    onClick={() => navigate(item.name)}>{symbol(item.icon)}<span>{item.label}</span></button>)}</>)
  return view.el
}

export function glassAction(label: string, onClick: () => void, options: { icon?: string; className?: string; primary?: boolean; watch?: boolean; graphic?: HTMLElement; quiet?: boolean; liveVideo?: boolean; iconOnly?: boolean } = {}) {
  const view = island('v2-control-slot')
  const back = options.icon === 'left' && !options.iconOnly
  let text = back ? '' : label, disabled = false, glyph = options.icon
  const render = () => view.render(options.quiet ? <button type="button" className={'v2-sidebar-action ' + (options.className || '') + (back ? ' v2-back' : '')} aria-label={back ? 'Back' : undefined} title={back ? 'Back' : undefined} data-f="" disabled={disabled} onClick={onClick} onFocus={focus}>
    {options.graphic ? <span className="v2-kit-symbol" aria-hidden="true" dangerouslySetInnerHTML={{ __html: options.graphic.outerHTML }} /> : glyph ? symbol(glyph) : undefined}<span>{text}</span>
  </button> : <GlassButton material={options.primary ? 'tinted' : 'clear'} tint={options.liveVideo ? .1 : .16} live={!!options.liveVideo && back} blur={0} size="md" pull={!!options.liveVideo}
    className={'v2-kit-action rounded-2xl ' + (options.primary ? 'v2-kit-primary ' : '') + (options.liveVideo ? 'v2-live-glass ' : '') + (options.className || '') + (back ? ' v2-back' : '')}
    aria-label={back ? 'Back' : options.iconOnly ? text : undefined} title={back ? 'Back' : options.iconOnly ? text : undefined} data-f="" data-watch={options.watch ? '' : undefined} disabled={disabled} onClick={onClick} onFocus={focus}
    icon={options.graphic ? <span className="v2-kit-symbol" aria-hidden="true" dangerouslySetInnerHTML={{ __html: options.graphic.outerHTML }} /> : glyph ? symbol(glyph) : undefined} iconPosition="start">{options.iconOnly ? null : text}</GlassButton>)
  render()
  return { el: view.el, button: view.el.querySelector('button')!, setLabel(label: string) { if (text !== label) { text = label; render() } }, setIcon(name: string) { if (glyph !== name) { glyph = name; render() } }, setDisabled(value: boolean) { disabled = value; render() } }
}
export function glassPrimaryAction(label: string, onClick: () => void, selector?: string): HTMLElement {
  return glassAction(label, onClick, { icon: 'play', primary: true, className: 'v2-primary-action', watch: selector === 'watch' }).el
}

/** Draw setup into the button, pause briefly, then release the blue wave. */
export function glassGetStartedAction(accept: () => void, next: () => void): HTMLElement {
  const view = island('v2-control-slot')
  const gatherMs = 650, holdMs = 450
  const begin = async () => {
    accept()
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await new Promise<void>(resolve => window.setTimeout(resolve, gatherMs + holdMs))
    }
  }
  view.render(<GlassActionButton material="tinted" size="md" showIcon={false} className="setup-get-started"
    data-f="" onFocus={focus} onAction={begin} pendingLabel="Continuing" successLabel="Ready"
    errorLabel="Try again" sweep={{ ...LAUNCH_SWEEP,
      tune: { ...LAUNCH_SWEEP.tune, gather: gatherMs, hold: 1.8, strike: 1.8, beat: 0 },
      colors: ['#102c70', '#145bd7', '#0a84ff', '#a6deff'], change: next }}>
    Get started
  </GlassActionButton>)
  return view.el
}

/** The library owns the clear lens, live refraction, pull and spring response. */
export function glassPiPAction(className: string, label: string, svg: string, onClick: () => void) {
  const view = island(`v2-pip-slot ${className}-slot`)
  const render = () => view.render(<GlassButton material="clear" tint={.1} blur={0} live tempo="quick"
    optics={{ light: 1.1, rim: 1.5, fresnel: 1.15, reflection: .7, cursorLight: true }}
    className={`v2-pip-action v2-live-glass ${className}`} data-pip-control="" aria-label={label} title={label} onClick={onClick}>
    <span key={label} className="pip-glyph" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 24 24">${svg}</svg>` }} />
  </GlassButton>)
  render()
  return { el: view.el, setState(nextLabel: string, nextSvg: string) {
    if (label === nextLabel && svg === nextSvg) return
    label = nextLabel; svg = nextSvg; render()
  } }
}

export function glassPlaybackBar(nodes: Node[]) {
  const view = island('player-toolbar-slot player-actions')
  view.render(<GlassCard material="clear" tint={.12} blur={0} live
    optics={{ bendMode: 'bezel', refraction: .7, bendDepth: .22, rimShine: .8, light: 1, rim: 1.3, reflection: .5, inner: .35, cursorLight: true }}
    className="player-glass-toolbar v2-live-glass rounded-3xl"><Contents nodes={nodes} /></GlassCard>)
  return view.el
}

export function glassTextInput(props: GlassInputProps, onChange?: (value: string) => void) {
  const view = island('v2-input-slot')
  let value = String(props.defaultValue || '')
  const render = () => view.render(<GlassInput {...props} size={props.size || "lg"} start={props.start ?? (props.type === "search" ? symbol("search") : undefined)} tint={props.tint ?? .4} className={'v2-kit-input ' + (props.className || '')}
    value={value} onValueChange={next => { value = String(next); render(); onChange?.(value) }} />)
  render()
  return { el: view.el, input: view.el.querySelector('input')!, setValue(next: string) { value = next; render() } }
}
export function glassSelect(label: string, value: string, options: Array<[string, string]>, onChange: (value: string) => void) {
  const view = island('v2-select-slot')
  view.render(<GlassSelect label={label} value={value} tone="dark" options={options.map(([label, value]) => ({ label, value }))}
    onValueChange={value => { if (value !== null) onChange(value) }} className="v2-kit-select" tempo="quick" />)
  return view.el
}

export function glassStartupMenu(value: string, options: Array<[string, string]>, onChange: (value: string) => void) {
  const view = island('v2-startup-menu')
  const render = () => view.render(<GlassDropdownMenu over="center" tempo="quick">
    <GlassDropdownMenuTrigger className="startup-menu-trigger" data-glass-theme="dark" data-f="" aria-label="Open on startup" onFocus={focus}>
      {options.find(([, key]) => key === value)?.[0] || 'Home'}{symbol('down')}
    </GlassDropdownMenuTrigger>
    <GlassDropdownMenuContent align="end">
      {options.map(([label, key]) => <GlassDropdownMenuItem key={key} onSelect={() => { value = key; onChange(key); render() }}>
        {label}{key === value ? symbol('check') : null}
      </GlassDropdownMenuItem>)}
    </GlassDropdownMenuContent>
  </GlassDropdownMenu>)
  render()
  return view.el
}

export function glassPlayerMenu(label: string, glyph: string, prepare: () => void, closed: () => void) {
  const view = island('v2-control-slot')
  let open = false, disabled = false
  let items: Array<{ label: string; sub: string; checked: boolean }> = []
  let pick: (index: number) => void = () => {}
  const render = () => view.render(<GlassMenu tempo="quick" open={open} onOpenChange={next => {
    if (next) prepare()
    else { open = false; render(); closed() }
  }}>
    <GlassMenuTrigger className="btn player-toolbar-icon player-option-trigger" data-glass-theme="dark" data-glass-trigger="plain" data-f="" aria-label={label} title={label} disabled={disabled} onFocus={focus}>{symbol(glyph)}</GlassMenuTrigger>
    <GlassMenuContent side="top" align="end" className="player-option-menu">
      <GlassMenuRadioGroup value={String(items.findIndex(item => item.checked))} onValueChange={value => pick(Number(value))}>
        <GlassMenuLabel>{label}</GlassMenuLabel>
        {items.map((item, index) => <GlassMenuRadioItem key={index} value={String(index)} closeOnSelect>
          <span>{item.label}{item.sub && <small className="player-option-detail">{item.sub}</small>}</span>
        </GlassMenuRadioItem>)}
      </GlassMenuRadioGroup>
    </GlassMenuContent>
  </GlassMenu>)
  render()
  return { el: view.el, button: view.el.querySelector('button')!,
    show(options: typeof items, choose: typeof pick) { items = options; pick = choose; open = true; render() },
    close() { if (open) { open = false; render() } },
    setDisabled(value: boolean) { if (disabled !== value) { disabled = value; render() } },
  }
}

export function glassConfirm(title: string, message: string, cancel: string, confirm: string, onClose: () => void, onConfirm: () => void, destructive = false, accent?: 'blue') {
  const view = island('v2-dialog-island')
  // Native top-layer semantics, focus trapping and Escape are owned by the library.
  view.render(<GlassDialog alert open onOpenChange={open => { if (!open) onClose() }}>
    <GlassDialogContent className="v2-kit-dialog" tint={.7}>
      <GlassDialogTitle>{title}</GlassDialogTitle>
      <GlassDialogDescription>{message}</GlassDialogDescription>
      <GlassDialogFooter>
        <GlassDialogClose>{cancel}</GlassDialogClose>
        <GlassDialogClose variant={destructive ? 'destructive' : 'solid'} className={destructive ? 'confirm-delete' : accent === 'blue' ? 'confirm-clear' : ''} onClick={onConfirm}>{confirm}</GlassDialogClose>
      </GlassDialogFooter>
    </GlassDialogContent>
  </GlassDialog>)
  return view.el
}

export function glassPreferenceDialog(title: string, content: HTMLElement, onClose: () => void, onMount: () => void, kind = '', showBack = false) {
  const view = island('v2-dialog-island')
  const preferenceSurface = !kind || kind.split(' ').some(name => ['utility-settings', 'utility-diagnostics', 'utility-disclaimer', 'utility-login', 'utility-playlist', 'utility-freeguide', 'utility-rename'].includes(name))
  view.render(<GlassDialog open onOpenChange={open => { if (!open) onClose() }}>
    <GlassDialogContent className={'v2-kit-dialog preference-dialog ' + kind} tint={preferenceSurface ? .65 : .94} blur={preferenceSurface ? 10.25 : 18}
      optics={preferenceSurface ? undefined : { dark: { tintColor: '#242424' } }}>
      <GlassDialogTitle className="preference-title">{title}</GlassDialogTitle>
      {showBack ? <GlassButton material="clear" tint={.16} blur={0} className="v2-kit-action v2-back utility-back" aria-label="Back" title="Back" onClick={onClose} icon={symbol('left')} />
        : kind && !kind.split(' ').includes('utility-disclaimer') && <GlassButton material="tinted" className="utility-close" aria-label="Close" title="Close" onClick={onClose} icon={symbol('close')} />}
      <Contents nodes={[content]} onMount={() => queueMicrotask(onMount)} />
    </GlassDialogContent>
  </GlassDialog>)
  return view.el
}

export interface SidebarAccount {
  inIndia: boolean; connected: boolean; guest: boolean
  phone?: string; name?: string; photo?: string; displayName?: string
}
export function glassAccountFooter(initial: SidebarAccount, actions: { connect: () => void; account: () => void; guest: () => void; signOut: () => void }) {
  const view = island('sidebar-account-slot')
  let state = initial
  const avatar = (guest = false) => <span className={'account-avatar' + (guest ? '' : ' jio-avatar')}>{symbol('account')}{!guest && state.photo &&
    <img src={state.photo} alt="" referrerPolicy="no-referrer" onError={event => { event.currentTarget.style.display = 'none' }} />}</span>
  const render = () => {
    const guest = state.guest || !state.inIndia || !state.connected
    const name = state.displayName || state.name || state.phone || 'Jio TV account'
    const guestName = state.displayName || 'Guest Mode'
    const caption = guest ? 'Browse Go TV' : 'Browse Jio TV + Go TV'
    const identity = <>{avatar(guest)}<span className="account-copy"><strong>{guest ? guestName : name}</strong><small className="account-access">{caption}</small></span></>
    view.render(!state.inIndia ? <div className="sidebar-account guest-only">{identity}</div> :
      <GlassPopover tempo="quick">
        <GlassPopoverTrigger className="sidebar-account" aria-label="Account" data-f="" onFocus={focus}>{identity}<span className="account-expand">⌃</span></GlassPopoverTrigger>
        <GlassPopoverContent over="edge" side="top" align="start" sideOffset={8} className="account-popover">
          <GlassPopoverTitle>Switch Account</GlassPopoverTitle>
          {state.connected ? <GlassPopoverClose className={'account-option' + (!guest ? ' selected' : '')} onClick={actions.account}>
            {avatar()}<span className="account-copy"><strong>{name}</strong><small className="account-access">Browse Jio TV + Go TV</small></span>{!guest && symbol('check')}
          </GlassPopoverClose> : <GlassPopoverClose className="account-option" onClick={actions.connect}>{avatar()}<span className="account-copy"><strong>Sign in to Jio TV</strong><small>Use your mobile number</small></span></GlassPopoverClose>}
          <GlassPopoverClose className={'account-option' + (guest ? ' selected' : '')} onClick={actions.guest}>
            {avatar(true)}<span className="account-copy"><strong>{guestName}</strong><small>Browse Go TV</small></span>{guest && symbol('check')}
          </GlassPopoverClose>
          {state.connected && !guest && <><div className="account-divider" />
            <GlassPopoverClose className="account-command account-signout" onClick={actions.signOut}>{symbol('logout')}Sign Out</GlassPopoverClose></>}
        </GlassPopoverContent>
      </GlassPopover>)
  }
  render()
  return { el: view.el, update(next: SidebarAccount) { if (JSON.stringify(state) !== JSON.stringify(next)) { state = next; render() } } }
}

export function glassSegments(label: string, value: string, options: Array<[string, string, string?]>, onChange: (value: string) => void, size: 'sm' | 'md' | 'lg' = 'lg') {
  const view = island('v2-segment-slot')
  const render = () => view.render(<GlassTabs aria-label={label} value={value} options={options.map(([label, value, glyph]) => ({ label, value, icon: glyph ? symbol(glyph) : undefined }))} onValueChange={next => { value = next; render(); onChange(next) }} size={size} />)
  render()
  return view.el
}

export function glassChoice(label: string, onChange: () => void, keepChecked = false, description = '') {
  const view = island('chip v2-kit-choice')
  let checked = false, order = ''
  const render = () => view.render(<Checkbox label={label} description={order || description || undefined} checked={checked} onChange={onChange} theme="dark" color="#0a84ff" shape="rounded" size="md" />)
  render()
  view.el.dataset.f = ''
  // All is a reset choice: pressing it again must not leave the list with no checked choice.
  view.el.addEventListener('click', event => { if (keepChecked && checked) { event.preventDefault(); event.stopPropagation() } }, true)
  view.el.addEventListener('focusin', () => setFocus(view.el))
  view.el.addEventListener('click', event => { if (event.target === view.el) view.el.querySelector<HTMLElement>('[role=checkbox]')?.click() })
  return { el: view.el, setSelected(value: boolean, rank = '') { if (value !== checked || rank !== order) { checked = value; order = rank; render() }; view.el.classList.toggle('on', value) } }
}

/** A screen-local queue, rendered by the kit's Toast component. */
export function glassNotifications() {
  const view = island('player-notifications')
  const queue = createToaster({ duration: 5500 })
  view.render(<GlassToaster toaster={queue} gather={false} side="top" align="end" offset={24} maxVisible={1}
    tint={.7} blur={8} optics={{ cursorLight: false, light: 0, dispersion: 0 }} className="player-toast-region" />)
  return {
    el: view.el,
    show(title: string, description?: string) { queue.dismiss(); queue.info(title, { description }) },
    dismiss() { queue.dismiss() },
    dispose() { queue.dismiss(); view.dispose() },
  }
}

export function glassVolume(onChange: (value: number) => void) {
  const view = island('v2-volume-slot')
  let value = 100, disabled = false
  const render = () => view.render(<RangeSlider label="" theme="dark" value={value} onChange={next => { if (!disabled) { value = next; onChange(next) } }} size="sm" color="#f5f5f7" showValue={false} lensScale={.65} />)
  render()
  const thumb = view.el.querySelector<HTMLElement>('[role=slider]')!
  thumb.setAttribute('aria-label', 'Volume')
  thumb.dataset.f = ''
  thumb.addEventListener('focus', () => setFocus(thumb))
  return { el: view.el, thumb, setDisabled(next: boolean) {
    disabled = next; view.el.inert = next
    view.el.classList.toggle('disabled', next)
    thumb.setAttribute('aria-disabled', String(next))
  }, setValue(next: number) { if (value !== next) { value = next; render() } } }
}

export function glassMenu(head: HTMLElement, options: Array<{ label: string; bad?: boolean; primary?: boolean; act: () => void }>, close: () => void) {
  const view = island('v2-dialog-island')
  view.render(<GlassDialog open onOpenChange={open => { if (!open) close() }}>
    <GlassDialogContent className="v2-kit-dialog" tint={.7}>
      <GlassDialogTitle>{head.textContent}</GlassDialogTitle>
      {options.map((item, index) => item.primary
        ? <GlassButton key={index} material="tinted" tint={.16} size="md" pull={false} className="v2-kit-action v2-primary-action" icon={symbol('play')} iconPosition="start" onClick={() => { close(); item.act() }}>{item.label}</GlassButton>
        : <GlassDialogClose key={index} variant={item.bad ? 'destructive' : 'quiet'} onClick={item.act}>{item.label}</GlassDialogClose>)}
      <GlassDialogClose>Cancel</GlassDialogClose>
    </GlassDialogContent>
  </GlassDialog>)
  return view.el
}
