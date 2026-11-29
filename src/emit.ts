import type {
  ComponentInternalInstance,
  ComponentPublicInstance,
  devtools
} from 'vue'
import { setDevtoolsHook } from 'vue'
import domEvents from './constants/dom-events'
import { getGlobalThis } from './utils'

type Events<T = unknown> = Record<number, Record<string, T[]>>

const enum DevtoolsHooks {
  COMPONENT_EMIT = 'component:emit'
}

const events: Events = {}
const recordedUidsByRoot = new Map<number, Set<number>>()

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
  rootNodes: readonly Node[],
  declaredEmits: ComponentPublicInstance['$options']['emits'],
  record: (event: string, args: unknown[]) => void
): Array<() => void> {
  const emits = declaredEmits
    ? // if emits is declared as an array
      Array.isArray(declaredEmits)
      ? // use it
        declaredEmits
      : // otherwise it's declared as an object
        // and we only need the keys
        Object.keys(declaredEmits)
    : []

  const elementRoots = rootNodes.filter(
    (node): node is Element => node instanceof Element
  )
  if (elementRoots.length !== 1) {
    return []
  }
  const element = elementRoots[0]!
  const cleanUpCallbacks: Array<() => void> = []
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
  return cleanUpCallbacks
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
  // Functional component wrapper creates a parent component
  let wrapperVm = vm
  while (typeof wrapperVm?.type === 'function') wrapperVm = wrapperVm.parent!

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
