import type {
  App,
  ComponentInternalInstance,
  ComponentOptions,
  ComponentPublicInstance,
  devtools
} from 'vue'
import { onBeforeUnmount, setDevtoolsHook } from 'vue'
import domEvents from './constants/dom-events'
import { getGlobalThis } from './utils'

type Events<T = unknown> = Record<number, Record<string, T[]>>

const enum DevtoolsHooks {
  // Confirms that Vue's DevTools hook is reporting events for this app.
  APP_INIT = 'app:init',
  // Reports a component's emit() call, not a native DOM event.
  COMPONENT_EMIT = 'component:emit'
}

const events: Events = {}
const recordedUidsByRoot = new Map<number, Set<number>>()
// Lookups can create several wrappers for one instance, and different
// instances can share a DOM root. Neither the wrapper nor the element owns the listeners.
// Group registrations by app root so failed unmount hooks cannot strand listeners.
const nativeListenersByRoot = new WeakMap<
  ComponentInternalInstance['root'],
  Map<
    ComponentInternalInstance,
    { element: Element | undefined; cleanup: () => void }
  >
>()

type VaporEventState = {
  // Set when the hook receives app:init for this mount. Keep it after unmount
  // so emitted() returns empty history rather than throwing.
  supported: boolean
  // Maps event names to argument lists. Unset on unmount to stop recording.
  history?: Map<string, unknown[][]>
}
const vaporEvents = new WeakMap<App, VaporEventState>()

export function emitted<T = unknown>(
  vm: ComponentPublicInstance,
  eventName?: string
): undefined | T[] | Record<string, T[]> {
  const cid = vm.$.uid

  const vmEvents: Record<string, T[]> = (events as Events<T>)[cid] || {}
  if (eventName) {
    return vmEvents ? vmEvents[eventName] : undefined
  }

  return vmEvents
}

export function emittedVapor<T>(app: App, eventName?: string) {
  const state = vaporEvents.get(app)
  if (!state?.supported) {
    throw new Error(
      'Vapor emitted() requires a Vue development build or a production build with DevTools enabled; assert against listener props instead'
    )
  }

  const { history } = state
  if (eventName !== undefined) {
    const calls = history?.get(eventName)
    return calls as T[] | undefined
  }
  const allEvents = Object.fromEntries(history ?? [])
  return allEvents as Record<string, T[]>
}

export function listenToVaporNativeEvents(app: App, roots: Node[]) {
  const state = vaporEvents.get(app)
  const element = singleElementRoot(roots)
  if (!state?.supported || !element) return

  // The app retains the root definition, even though its generic type omits emits.
  const { emits } = app._component as ComponentOptions
  const cleanup = attachNativeListeners(element, emits, (name, args) => {
    if (state.history) recordVaporEvent(state.history, name, args)
  })
  app.onUnmount(cleanup)
}

export const attachEmitListener = (vaporApp?: App) => {
  if (vaporApp) {
    const state: VaporEventState = { supported: false, history: new Map() }
    vaporEvents.set(vaporApp, state)
    vaporApp.onUnmount(() => {
      state.history = undefined
    })
  }
  setDevtoolsHook(createDevTools(), {})
}

function singleElementRoot(rootNodes: readonly Node[]) {
  const elements = rootNodes.filter(
    (node): node is Element => node instanceof Element
  )
  return elements.length === 1 ? elements[0] : undefined
}

export function listenToNativeEvents(
  vm: ComponentPublicInstance,
  rootNodes: readonly Node[]
): void {
  const instance = vm.$
  let nativeListeners = nativeListenersByRoot.get(instance.root)
  if (!nativeListeners) {
    nativeListeners = new Map()
    nativeListenersByRoot.set(instance.root, nativeListeners)
  }
  const element = singleElementRoot(rootNodes)
  const previous = nativeListeners.get(instance)
  if (previous?.element === element) return

  // A later lookup can discover that the same instance rendered a different
  // root or no longer has exactly one root element.
  previous?.cleanup()
  if (!previous) {
    // Children can unmount while the app is still mounted. Register cleanup
    // on the child once and read its latest registration when the hook runs.
    onBeforeUnmount(() => {
      nativeListeners.get(instance)?.cleanup()
      nativeListeners.delete(instance)
    }, instance)
  }

  // Keep the registration even without an eligible root so a later lookup
  // can attach listeners without registering another unmount hook.
  nativeListeners.set(instance, {
    element,
    cleanup: element
      ? attachNativeListeners(element, vm.$options.emits, (name, args) =>
          recordEvent(instance, name, args)
        )
      : () => {}
  })
}

function attachNativeListeners(
  element: Element,
  declaredEmits: ComponentOptions['emits'],
  record: (event: string, args: unknown[]) => void
) {
  const cleanUpCallbacks: Array<() => void> = []
  const emits = declaredEmits
    ? // if emits is declared as an array
      Array.isArray(declaredEmits)
      ? // use it
        declaredEmits
      : // otherwise it's declared as an object
        // and we only need the keys
        Object.keys(declaredEmits)
    : []

  for (const eventName of Object.keys(domEvents)) {
    // if a component includes events in 'emits' with the same name as native
    // events, the native events with that name should be ignored
    // @see https://github.com/vuejs/rfcs/blob/master/active-rfcs/0030-emits-option.md#fallthrough-control
    if (emits.includes(eventName)) continue

    const eventListener: EventListener = (...args) => {
      record(eventName, args)
    }
    element.addEventListener(eventName, eventListener)
    cleanUpCallbacks.push(() => {
      element.removeEventListener(eventName, eventListener)
    })
  }
  return () => cleanUpCallbacks.forEach(cb => cb())
}

export function removeNativeEventListeners(vm: ComponentPublicInstance): void {
  const listeners = nativeListenersByRoot.get(vm.$.root)
  listeners?.forEach(({ cleanup }) => cleanup())
  listeners?.clear()
  nativeListenersByRoot.delete(vm.$.root)
}

function captureDevtoolsEvent(eventType: string, payload: any[]) {
  const [app, source, event, args] = payload
  const state = vaporEvents.get(app)
  if (eventType === DevtoolsHooks.APP_INIT) {
    // Vue only sends this notification in builds that also report emits.
    if (state) state.supported = true
  } else if (eventType === DevtoolsHooks.COMPONENT_EMIT) {
    if (!state) return recordEvent(source, event, args)
    const { history } = state
    // Ignore descendants and stop recording as soon as unmount clears history.
    if (!history || source !== source.root) return
    recordVaporEvent(history, event, args)
  }
}

function recordVaporEvent(
  history: Map<string, unknown[][]>,
  event: string,
  args: unknown[]
) {
  // Each event contributes one argument list, even if the payload is repeated.
  let calls = history.get(event)
  if (!calls) history.set(event, (calls = []))
  calls.push(args)
}

// devtools hook only catches Vue component custom events,
// and forwards to the global devtools hook if there is one
function createDevTools(): any {
  return {
    emit(eventType, ...payload) {
      captureDevtoolsEvent(eventType, payload)
      getGlobalThis().__VUE_DEVTOOLS_GLOBAL_HOOK__?.emit?.(
        eventType,
        ...payload
      )
    },
    cleanupBuffer(component) {
      const hook = getGlobalThis().__VUE_DEVTOOLS_GLOBAL_HOOK__
      // Vue only emits `component:removed` to hooks implementing cleanupBuffer
      return hook?.cleanupBuffer ? hook.cleanupBuffer(component) : true
    }
  } as Partial<typeof devtools>
}

export const recordEvent = (
  vm: ComponentInternalInstance,
  event: string,
  args: unknown[]
): void => {
  // See captureDevtoolsEvent for native Vapor root emit tracking.
  if ('vapor' in vm || 'vapor' in vm.root) return

  // Functional component wrapper creates a parent component
  let wrapperVm = vm
  while (typeof wrapperVm?.type === 'function')
    wrapperVm = wrapperVm.parent as ComponentInternalInstance

  const cid = wrapperVm.uid
  const rootCid = wrapperVm.root.uid

  if (!recordedUidsByRoot.has(rootCid)) {
    recordedUidsByRoot.set(rootCid, new Set())
  }
  recordedUidsByRoot.get(rootCid)!.add(cid)

  const vmEvents = (events[cid] ??= {})
  const eventHistory = (vmEvents[event] ??= [])

  // Record the event message sent by the emit
  eventHistory.push(args)
}

export const removeEventHistory = (vm: ComponentPublicInstance): void => {
  const rootCid = vm.$.root.uid
  const uids = recordedUidsByRoot.get(rootCid)
  if (!uids) return

  for (const uid of uids) {
    delete events[uid]
  }
  recordedUidsByRoot.delete(rootCid)
}
