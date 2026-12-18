import { LITE } from './device'
import { asset } from './photos'

const RELOADED = 'isolation-reload'

/**
 * On hosts without the COOP/COEP headers, installs public/sw.js, which adds them. They only take
 * effect on a page load, so the first visit reloads once, unless the visitor has already started
 * doing something; then it waits for the next visit. Without it the app still works on one thread,
 * which is what phones always use: threads cost memory they do not have.
 */
export function enableThreads() {
  if (LITE || crossOriginIsolated || !isSecureContext || !('serviceWorker' in navigator)) return
  let busy = false
  for (const type of ['pointerdown', 'keydown', 'drop']) addEventListener(type, () => (busy = true), { once: true, capture: true })
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    try {
      if (busy || sessionStorage.getItem(RELOADED)) return
      sessionStorage.setItem(RELOADED, '1') // never more than once per tab
    } catch {
      return
    }
    location.reload()
  })
  navigator.serviceWorker.register(asset('sw.js')).catch(() => undefined)
}
