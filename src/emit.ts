import type {
  ComponentInternalInstance,
  ComponentPublicInstance,
  devtools
} from 'vue'
import { onBeforeUnmount, setDevtoolsHook } from 'vue'
import domEvents from './constants/dom-events'
import { getGlobalThis } from './utils'

type Events<T = unknown> = Record<number, Record<string, T[]>>

const enum DevtoolsHooks {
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

export const attachEmitListener = () => {
  // use devtools to capture this "emit"
  setDevtoolsHook(createDevTools(), {})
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
  const elementRoots = rootNodes.filter(
    (node): node is Element => node instanceof Element
  )
  const element = elementRoots.length === 1 ? elementRoots[0] : undefined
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

  const cleanUpCallbacks: Array<() => void> = []
  // Keep the registration even without an eligible root so a later lookup
  // can attach listeners without registering another unmount hook.
  nativeListeners.set(instance, {
    element,
    cleanup: () => cleanUpCallbacks.forEach(cb => cb())
  })
  if (!element) return

  const declaredEmits = vm.$options.emits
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
      recordEvent(instance, eventName, args)
    }
    element.addEventListener(eventName, eventListener)
    cleanUpCallbacks.push(() => {
      element.removeEventListener(eventName, eventListener)
    })
  }
}

export function removeNativeEventListeners(vm: ComponentPublicInstance): void {
  const listeners = nativeListenersByRoot.get(vm.$.root)
  listeners?.forEach(({ cleanup }) => cleanup())
  listeners?.clear()
  nativeListenersByRoot.delete(vm.$.root)
}

function captureDevtoolsVueComponentEmitEvent(
  eventType: string,
  payload: any[]
) {
  if (eventType === DevtoolsHooks.COMPONENT_EMIT) {
    const [_, componentVM, event, eventArgs] = payload
    recordEvent(componentVM, event, eventArgs)
  }
}

// devtools hook only catches Vue component custom events,
// and forwards to the global devtools hook if there is one
function createDevTools(): any {
  return {
    emit(eventType, ...payload) {
      captureDevtoolsVueComponentEmitEvent(eventType, payload)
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
  // Native Vapor mounts have no VTU event history, including VDOM children.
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
