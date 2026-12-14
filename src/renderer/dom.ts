/** Tiny DOM helpers: h() builds elements, icon() inlines the SVG icons used across the app. */
export type Child = Node | string | number | null | undefined | false | Child[]

export function h(tag: string, props?: Record<string, any> | null, ...kids: Child[]): HTMLElement {
  const el = document.createElement(tag)
  if (props) {
    for (const k of Object.keys(props)) {
      const v = props[k]
      if (v == null || v === false) continue
      if (k === 'class') el.className = v
      else if (k === 'f') el.setAttribute('data-f', v === true ? '' : String(v))
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v)
      else if (k === 'html') el.innerHTML = v
      else el.setAttribute(k, v === true ? '' : String(v))
    }
  }
  const add = (c: Child) => {
    if (c == null || c === false) return
    if (Array.isArray(c)) c.forEach(add)
    else el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)))
  }
  kids.forEach(add)
  return el
}

const removalHooks = new WeakMap<Element, () => void>()
export function onRemove(el: Element, callback: () => void) { removalHooks.set(el, callback) }
export function clear(el: Element) {
  while (el.firstChild) {
    const child = el.firstChild
    if (child instanceof Element) {
      const roots = [child, ...child.querySelectorAll('[data-v2-root]')]
      for (const root of roots) { removalHooks.get(root)?.(); removalHooks.delete(root) }
    }
    el.removeChild(child)
  }
}

const P: Record<string, string> = {
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.92 6h-2.95a15.65 15.65 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.92 8zM12 4c.83 1.2 1.48 2.54 1.91 4h-3.82A14.09 14.09 0 0 1 12 4zM4.26 14a8.26 8.26 0 0 1 0-4h3.38a16.52 16.52 0 0 0 0 4H4.26zm.82 2h2.95c.32 1.25.78 2.44 1.38 3.56A8.03 8.03 0 0 1 5.08 16zm2.95-8H5.08a8.03 8.03 0 0 1 4.33-3.56A15.65 15.65 0 0 0 8.03 8zM12 20a14.09 14.09 0 0 1-1.91-4h3.82A14.09 14.09 0 0 1 12 20zm2.34-6H9.66a14.71 14.71 0 0 1 0-4h4.68a14.71 14.71 0 0 1 0 4zm.25 5.56A15.65 15.65 0 0 0 15.97 16h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14a16.52 16.52 0 0 0 0-4h3.38a8.26 8.26 0 0 1 0 4h-3.38z',
  close: 'M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z',
  sidebar: 'M5 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3H5zm0 2h3v14H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm5 0h9a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-9V5zM5 7h2v1H5V7zm0 3h2v1H5v-1zm0 3h2v1H5v-1z',
  home: 'M12 3 2 12h3v9h5v-6h4v6h5v-9h3L12 3z',
  search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  language: 'M12.87 15.07l-2.54-2.51.03-.03c1.74-1.94 2.98-4.17 3.71-6.53H17V4h-7V2H8v2H1v1.99h11.17c-.69 1.92-1.74 3.75-3.17 5.33A13.84 13.84 0 0 1 6.73 8H4.73a15.78 15.78 0 0 0 3.11 4.74L2 18.5 3.5 20l5.75-5.75 3.58 3.58.04-2.76zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7 1.62-4.33L19.12 17h-3.24z',
  categories: 'M3 3h7v7H3V3zm11 0h7v7h-7V3zM3 14h7v7H3v-7zm11 0h7v7h-7v-7z',
  refresh: 'M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
  reset: 'M12 5a7 7 0 1 1-6.93 8H3.05A9 9 0 1 0 6.1 5.1L3 2v7h7L7.53 6.53A6.96 6.96 0 0 1 12 5z',
  delete: 'M4.5 6.5h15M9 6.5V4.7c0-.7.5-1.2 1.2-1.2h3.6c.7 0 1.2.5 1.2 1.2v1.8M6.5 6.5l.7 12.2c.1 1 .7 1.8 1.8 1.8h6c1.1 0 1.7-.8 1.8-1.8l.7-12.2M10 10v6.8M14 10v6.8',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 1.5L18.5 9H13V3.5zM18 20H6V4h5v7h7v9z',
  settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1zm2 0h6V7a3 3 0 0 0-6 0v3zm-3 2v8h12v-8H6zm5 2h2v4h-2v-4z',
  crown: 'M5 16 3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zM5 18h14v2H5z',
  filter: 'M3 4h18v2H3V4zm3 7h12v2H6v-2zm4 7h4v2h-4v-2z',
  star: 'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
  starO: 'M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
  mute: 'M3 9v6h4l5 5V4L7 9H3zm13.59 3-2.83-2.83-1.41 1.41L15.17 12l-2.82 2.83 1.41 1.41L16.59 13.4l2.83 2.84 1.41-1.41L18 12l2.83-2.83-1.41-1.41z',
  up: 'M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z',
  down: 'M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z',
  left: 'M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z',
  right: 'M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
  quality: 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
  audio: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
  audioTracks: 'M4 8a1 1 0 0 1 1 1v6a1 1 0 0 1-2 0V9a1 1 0 0 1 1-1zm4-4a1 1 0 0 1 1 1v14a1 1 0 0 1-2 0V5a1 1 0 0 1 1-1zm4-3a1 1 0 0 1 1 1v20a1 1 0 0 1-2 0V2a1 1 0 0 1 1-1zm4 4a1 1 0 0 1 1 1v12a1 1 0 0 1-2 0V6a1 1 0 0 1 1-1zm4 3a1 1 0 0 1 1 1v6a1 1 0 0 1-2 0V9a1 1 0 0 1 1-1z',
  aspect: 'M19 12h-2v3h-3v2h5v-5zM7 9h3V7H5v5h2V9zm14-6H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16.01H3V4.99h18v14.02z',
  pip: 'M19 11h-8v6h8v-6zm2-8H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H3V5h18v14z',
  guide: 'M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V10h14v10zM5 8V6h14v2H5z',
  warning: 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z',
  check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  backspace: 'M22 3H7c-.69 0-1.23.35-1.59.88L0 12l5.41 8.11c.36.53.9.89 1.59.89h15c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-3 12.59L17.59 17 14 13.41 10.41 17 9 15.59 12.59 12 9 8.41 10.41 7 14 10.59 17.59 7 19 8.41 15.41 12 19 15.59z',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
  logout: 'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4.42 0-8 2.01-8 4.5V20h16v-1.5c0-2.49-3.58-4.5-8-4.5z',
  accountAdd: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4.42 0-8 2.01-8 4.5V20h11v-1.5c0-1.6.63-3.07 1.67-4.15A11.6 11.6 0 0 0 12 14zm8 1h-2v3h-3v2h3v3h2v-3h3v-2h-3v-3z',
  tv: 'M4 4.5h16a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 16V6A1.5 1.5 0 0 1 4 4.5zM12 17.5V21m-3 0h6',
  // Inner television/play glyph from Jio's service logo, without its circular badge.
  jiotv: 'M18.31,22.52h-5a1,1,0,1,0,0,1.95h5a1,1,0,0,0,1-1,1,1,0,0,0-.93-1ZM23.45,7.68H8.22A1.77,1.77,0,0,0,6.4,9.39v9.16a1.82,1.82,0,0,0,1.81,1.82H23.52a1.82,1.82,0,0,0,1.82-1.81h0V9.44A1.87,1.87,0,0,0,23.45,7.68Zm-5.27,7-3.13,2.47a.65.65,0,0,1-.92,0,.67.67,0,0,1-.18-.44V11.85a.66.66,0,0,1,.66-.65.64.64,0,0,1,.44.19l3.13,2.47a.64.64,0,0,1,0,.85Z',
  list: 'M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z',
}

export function icon(name: string, size = 24, color?: string): HTMLElement {
  const s = h('span', { class: 'ic', style: { width: size + 'px', height: size + 'px' } })
  const paint = (name === 'delete' || name === 'tv') ? `fill="none" stroke="${color || 'currentColor'}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"` : `fill="${color || 'currentColor'}"`
  s.innerHTML = `<svg viewBox="${name === 'jiotv' ? '4 4 24 24' : '0 0 24 24'}" width="${size}" height="${size}" ${paint}><path d="${P[name] || ''}"/></svg>`
  return s
}

/** GO TV desktop mark. */
export function brandMark(size = 40): HTMLElement {
  return h('span', { class: 'ic', style: { width: size + 'px', height: size + 'px' }, 'aria-hidden': 'true' },
    h('img', { src: './go-tv-icon.svg', alt: '', draggable: 'false', style: { display: 'block', width: '100%', height: '100%', objectFit: 'contain' } }))
}
