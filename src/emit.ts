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
import {
  type VaporInstance,
  getVaporRootNodes,
  isVaporInstance
} from './utils/getRootNodes'

type Events<T = unknown> = Record<number, Record<string, T[]>>

const enum DevtoolsHooks {
  // Confirms that Vue's DevTools hook is reporting events for this app.
  APP_INIT = 'app:init',
  // Supplies the mounted instance and its parent UID for discovery.
  COMPONENT_ADDED = 'component:added',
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

// Only the Vapor instance fields wrappers need; no dependency on Vue 3.6 types.
export type ObservedVaporInstance = VaporInstance & {
  uid: number
  type: object
  appContext: { app: App }
  props: Record<string, unknown>
  attrs: Record<string, unknown>
  emit: (eventName: string, ...args: unknown[]) => void
  exposed: Record<string, unknown> | null
  exposeProxy: object | null
  refs: Record<string, unknown>
  parent: ObservedChild | null
  isUnmounted: boolean
  isDeactivated?: boolean
}

// Explicit interop lets descendants and their parents belong to either renderer.
export type ObservedChild = ObservedVaporInstance | ComponentInternalInstance

export function getVaporMountRoot(app: App): ObservedVaporInstance | null {
  // The synthetic app root renders exactly the component under test.
  const instance = app._instance
  if (!isVaporInstance(instance) || !isVaporInstance(instance.block))
    return null
  return instance.block as ObservedVaporInstance
}

type VaporDevtoolsState = {
  // Set when the hook receives app:init for this mount. Keep it after unmount
  // so emitted() returns empty history rather than throwing.
  supported: boolean
  // Keep removed instances out of the app's strong references. Drop all history
  // on app unmount, even when a wrapper still holds an instance.
  history?: WeakMap<object, Map<string, unknown[][]>>
  // Descendants keyed by UID in mount-notification order. Cached instances
  // stay indexed on deactivation and are filtered during lookup.
  children: Map<number, ObservedChild>
  nativeListeners: Map<number, { element: Element; cleanup: () => void }>
}
const vaporApps = new WeakMap<App, VaporDevtoolsState>()
// Teleported Vapor DOM has no path back to its app, so keep live apps here.
const liveVaporApps = new Set<App>()
// All live VTU Vapor mounts share one global slot. Unmounting one must not
// remove the bridge while another wrapper still relies on it.
let activeVaporMounts = 0
let vaporBridge: typeof recorder | undefined
// Test cleanup can restore a bridge after VTU has released it. Keep its
// original target for as long as someone still holds the bridge.
const bridgeTargets = new WeakMap<
  object,
  {
    previous: typeof devtools | undefined
    hadOwnHook: boolean
    replacedDescriptor: PropertyDescriptor | undefined
  }
>()

export function getVaporAppDescendants(
  app: App
): ReadonlyMap<number, ObservedChild> {
  const state = vaporApps.get(app)
  if (!state?.supported) {
    throw new Error(
      'Vapor component discovery requires a Vue development build or a production build with DevTools enabled'
    )
  }
  return state.children
}

// Without DevTools support there is no index; callers decide how to degrade.
export function getObservedChildren(
  app: App
): ReadonlyMap<number, ObservedChild> | undefined {
  const state = vaporApps.get(app)
  return state?.supported ? state.children : undefined
}

// Teleported DOM can sit outside its app's container. Recover the app only
// when an indexed Vapor child's rendered root contains the queried node.
// Keep looking for a VDOM owner before falling back to a native app root.
export function findDiscoveryOwnerOfVaporNode(
  node: Node
): ObservedChild | undefined {
  let vaporRoot: ObservedChild | undefined
  for (const app of liveVaporApps) {
    for (const child of getObservedChildren(app)?.values() ?? []) {
      if (!isVaporInstance(child)) continue
      if (!getVaporRootNodes(child).some(root => root.contains(node))) continue
      let owner = child.parent as ObservedChild | null
      while (owner && isVaporInstance(owner)) {
        owner = owner.parent as ObservedChild | null
      }
      if (owner) return owner
      vaporRoot ??= getVaporMountRoot(app) ?? undefined
    }
  }
  return vaporRoot
}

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

export function emittedVapor<T>(
  app: App,
  eventName?: string,
  instance: object | null = getVaporMountRoot(app)
) {
  const state = vaporApps.get(app)
  if (!state?.supported) {
    throw new Error(
      'Vapor emitted() requires a Vue development build or a production build with DevTools enabled; assert against listener props instead'
    )
  }

  const history = instance ? state.history?.get(instance) : undefined
  if (eventName !== undefined) {
    const calls = history?.get(eventName)
    return calls as T[] | undefined
  }
  const allEvents = Object.fromEntries(history ?? [])
  return allEvents as Record<string, T[]>
}

export function listenToVaporNativeEvents(
  instance: ObservedVaporInstance,
  roots: Node[]
) {
  const state = vaporApps.get(instance.appContext.app)
  if (!state?.supported) return

  const element = singleElementRoot(roots)
  const previous = state.nativeListeners.get(instance.uid)
  if (previous?.element === element) return
  previous?.cleanup()
  if (!element) {
    state.nativeListeners.delete(instance.uid)
    return
  }

  const { emits } = instance.type as ComponentOptions
  const cleanup = attachNativeListeners(element, emits, (name, args) => {
    if (state.history) recordVaporEvent(state.history, instance, name, args)
  })
  state.nativeListeners.set(instance.uid, { element, cleanup })
}

export const attachEmitListener = () => {
  setDevtoolsHook(recorder as typeof devtools, {})
}

// Indexes the app's descendants and Vapor emits. VDOM mounts with interop
// need this too: Vapor children render blocks instead of VNodes.
export function attachVaporEmitListener(app: App) {
  const state: VaporDevtoolsState = {
    supported: false,
    history: new WeakMap(),
    children: new Map(),
    nativeListeners: new Map()
  }
  vaporApps.set(app, state)
  app.onUnmount(() => {
    state.history = undefined
    state.children.clear()
    state.nativeListeners.forEach(({ cleanup }) => cleanup())
    state.nativeListeners.clear()
  })

  const target = getGlobalThis()
  const key = '__VUE_DEVTOOLS_GLOBAL_HOOK__'
  const current = target[key]
  if (!vaporBridge || current !== vaporBridge) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key)
    // Vue DevTools can expose a configurable getter with no setter.
    const replacedDescriptor =
      descriptor?.configurable && descriptor.get && !descriptor.set
        ? descriptor
        : undefined
    // Never wrap a restored VTU bridge as if it were an external hook: both
    // bridges would use the same recorder and forward events back to it.
    const original = bridgeTargets.get(current) ?? {
      previous: current,
      hadOwnHook: !!descriptor,
      replacedDescriptor
    }
    // Vue reloads this slot on every createVaporApp(), even outside VTU.
    const bridge = { ...recorder }
    Object.setPrototypeOf(bridge, original.previous ?? null)
    if (replacedDescriptor) {
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: replacedDescriptor.enumerable,
        writable: true,
        value: bridge
      })
    } else {
      target[key] = bridge
    }
    bridgeTargets.set(bridge, original)
    vaporBridge = bridge
  }
  liveVaporApps.add(app)
  activeVaporMounts++
  // Publishing the bridge protects future app creation. Set the runtime sink
  // now as well, since Vue created this app before we published the bridge.
  attachEmitListener()

  let released = false
  const release = () => {
    if (released) return
    released = true
    // Unmounting and mount failures after setup both release the app.
    liveVaporApps.delete(app)
    if (--activeVaporMounts !== 0) return
    const bridge = vaporBridge!
    vaporBridge = undefined
    // Leave a hook installed by someone else during the mount untouched.
    const { previous, hadOwnHook, replacedDescriptor } =
      bridgeTargets.get(bridge)!
    if (replacedDescriptor) {
      if (Object.getOwnPropertyDescriptor(target, key)?.value === bridge) {
        Object.defineProperty(target, key, replacedDescriptor)
      }
    } else if (target[key] === bridge) {
      if (hadOwnHook) target[key] = previous
      else delete target[key]
    }
  }

  const unmount = app.unmount
  try {
    app.unmount = () => {
      try {
        unmount()
      } finally {
        // Vue runs onUnmount callbacks before removing child instances. Keep
        // forwarding their removal events until teardown finishes or throws.
        release()
      }
    }
  } catch (error) {
    // A plugin can make app.unmount read-only; nothing else would release.
    release()
    throw error
  }
  return release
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
  const [app] = payload
  const state = vaporApps.get(app)
  if (eventType === DevtoolsHooks.APP_INIT) {
    // Vue only sends this notification in builds that also report emits.
    if (state) state.supported = true
  } else if (eventType === DevtoolsHooks.COMPONENT_ADDED) {
    const [, uid, parentUid, instance] = payload
    // Ignore the mount root and stop indexing when the app begins unmounting.
    if (state?.history && parentUid !== undefined) {
      state.children.set(uid, instance as ObservedChild)
    }
  } else if (eventType === DevtoolsHooks.COMPONENT_EMIT) {
    const [, source, event, args] = payload
    if (!state || !('vapor' in source)) return recordEvent(source, event, args)
    const { history } = state
    // Setup may emit before the instance is registered for discovery.
    if (history) recordVaporEvent(history, source, event, args)
  }
}

function recordVaporEvent(
  history: NonNullable<VaporDevtoolsState['history']>,
  instance: object,
  event: string,
  args: unknown[]
) {
  let instanceHistory = history.get(instance)
  if (!instanceHistory) history.set(instance, (instanceHistory = new Map()))
  // Each event contributes one argument list, even if the payload is repeated.
  let calls = instanceHistory.get(event)
  if (!calls) instanceHistory.set(event, (calls = []))
  calls.push(args)
}

function getDownstreamHook(): typeof devtools | undefined {
  const hook = getGlobalThis().__VUE_DEVTOOLS_GLOBAL_HOOK__
  // Forward to a bridge's original hook, even if that hook was absent.
  const original = bridgeTargets.get(hook)
  return original ? original.previous : hook
}

const recorder = {
  emit(eventType, ...payload) {
    captureDevtoolsEvent(eventType, payload)
    getDownstreamHook()?.emit?.(eventType, ...payload)
  },
  cleanupBuffer(component) {
    // This runs even when the downstream hook suppresses component:removed.
    const { appContext, uid, root } = component as ComponentInternalInstance
    const state = vaporApps.get(appContext.app)
    if (state) {
      state.children.delete(uid)
      state.nativeListeners.get(uid)?.cleanup()
      state.nativeListeners.delete(uid)
      // Native Vapor roots don't go through VueWrapper.unmount(). A VDOM
      // root with interop keeps its history, as without interop.
      if (component === root && 'vapor' in component) {
        removeEventHistoryForRoot(uid)
      }
    }
    // Vue only emits `component:removed` to hooks implementing cleanupBuffer
    return getDownstreamHook()?.cleanupBuffer?.(component) ?? true
  }
} satisfies Pick<typeof devtools, 'emit' | 'cleanupBuffer'>

export const recordEvent = (
  vm: ComponentInternalInstance,
  event: string,
  args: unknown[]
): void => {
  // Vapor emits use their own history. Stop recording VDOM child emits when
  // the native mount starts unmounting, even if a child wrapper is still held.
  if ('vapor' in vm) return
  const hasVaporRoot = 'vapor' in vm.root
  if (hasVaporRoot && !vaporApps.get(vm.appContext.app)?.history) return

  // Functional components use the nearest stateful VDOM parent's history,
  // but never attribute their events to a Vapor parent.
  let wrapperVm = vm
  while (typeof wrapperVm?.type === 'function' && !('vapor' in wrapperVm))
    wrapperVm = wrapperVm.parent as ComponentInternalInstance
  if (!wrapperVm || 'vapor' in wrapperVm) return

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
  removeEventHistoryForRoot(vm.$.root.uid)
}

function removeEventHistoryForRoot(rootCid: number) {
  const uids = recordedUidsByRoot.get(rootCid)
  if (!uids) return

  for (const uid of uids) {
    delete events[uid]
  }
  recordedUidsByRoot.delete(rootCid)
}
