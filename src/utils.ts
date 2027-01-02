import type {
  GlobalMountOptions,
  RefSelector,
  Stub,
  Stubs,
  VaporDirectiveStub
} from './types'
import type {
  Component,
  ComponentOptions,
  ComponentPublicInstance,
  ConcreteComponent,
  FunctionalComponent
} from 'vue'
import { config } from './config'

function mergeStubs(target: Record<string, any>, source: GlobalMountOptions) {
  if (source.stubs) {
    if (Array.isArray(source.stubs)) {
      source.stubs.forEach(x => (target[x] = true))
    } else {
      for (const [k, v] of Object.entries(source.stubs)) {
        target[k] = v
      }
    }
  }
}

// perform 1-level-deep-pseudo-clone merge in order to prevent config leaks
// example: vue-router overwrites globalProperties.$router
function mergeAppConfig(
  configGlobalConfig: GlobalMountOptions['config'],
  mountGlobalConfig: GlobalMountOptions['config']
): Required<GlobalMountOptions>['config'] {
  return {
    ...configGlobalConfig,
    ...mountGlobalConfig,
    globalProperties: {
      ...configGlobalConfig?.globalProperties,
      ...mountGlobalConfig?.globalProperties
    } as Required<GlobalMountOptions>['config']['globalProperties']
  }
}

export function mergeGlobalProperties(
  mountGlobal: GlobalMountOptions = {}
): Required<GlobalMountOptions> {
  const stubs: Record<string, any> = {}
  const configGlobal: GlobalMountOptions = config?.global ?? {}
  mergeStubs(stubs, configGlobal)
  mergeStubs(stubs, mountGlobal)

  const renderStubDefaultSlot =
    mountGlobal.renderStubDefaultSlot ??
    (configGlobal.renderStubDefaultSlot || config?.renderStubDefaultSlot) ??
    false

  if (config.renderStubDefaultSlot === true) {
    console.warn(
      'config.renderStubDefaultSlot is deprecated, use config.global.renderStubDefaultSlot instead'
    )
  }

  return {
    mixins: [...(configGlobal.mixins || []), ...(mountGlobal.mixins || [])],
    plugins: [...(configGlobal.plugins || []), ...(mountGlobal.plugins || [])],
    stubs,
    components: { ...configGlobal.components, ...mountGlobal.components },
    provide: { ...configGlobal.provide, ...mountGlobal.provide },
    mocks: { ...configGlobal.mocks, ...mountGlobal.mocks },
    config: mergeAppConfig(configGlobal.config, mountGlobal.config),
    directives: { ...configGlobal.directives, ...mountGlobal.directives },
    renderStubDefaultSlot
  }
}

export const isObject = (obj: unknown): obj is Record<string, any> =>
  !!obj && typeof obj === 'object'

function isClass(obj: unknown) {
  if (!(obj instanceof Object)) return

  const isCtorClass =
    obj.constructor && obj.constructor.toString().substring(0, 5) === 'class'

  if (!('prototype' in obj)) {
    return isCtorClass
  }

  const prototype = obj.prototype as any
  const isPrototypeCtorClass =
    prototype.constructor &&
    prototype.constructor.toString &&
    prototype.constructor.toString().substring(0, 5) === 'class'

  return isCtorClass || isPrototypeCtorClass
}

// Map, Set, WeakMap and WeakSet keep their entries outside their own
// properties, so merging them key by key would leave an empty object
const isCollection = (obj: unknown) =>
  obj instanceof Map ||
  obj instanceof Set ||
  obj instanceof WeakMap ||
  obj instanceof WeakSet

// https://stackoverflow.com/a/48218209
export const mergeDeep = (
  target: Record<string, unknown>,
  source: Record<string, unknown>
) => {
  if (!isObject(target) || !isObject(source)) {
    return source
  }

  Object.keys(source)
    .concat(
      isClass(source)
        ? Object.getOwnPropertyNames(Object.getPrototypeOf(source) ?? {})
        : Object.getOwnPropertyNames(source)
    )
    .forEach(key => {
      const targetValue = target[key]
      const sourceValue = source[key]

      if (Array.isArray(targetValue) && Array.isArray(sourceValue)) {
        target[key] = sourceValue
      } else if (sourceValue instanceof Date || isCollection(sourceValue)) {
        target[key] = sourceValue
      } else if (isObject(targetValue) && isObject(sourceValue)) {
        target[key] = mergeDeep(Object.assign({}, targetValue), sourceValue)
      } else {
        target[key] = sourceValue
      }
    })

  return target
}

export function isComponent(
  component: unknown
): component is ConcreteComponent {
  return Boolean(
    component &&
    (typeof component === 'object' || typeof component === 'function')
  )
}

export function isFunctionalComponent(
  component: unknown
): component is FunctionalComponent<any> {
  return typeof component === 'function'
}

export function isObjectComponent(
  component: unknown
): component is ComponentOptions {
  return Boolean(component && typeof component === 'object')
}

export function textContent(element: Node): string {
  // we check if the element is a comment first
  // to return an empty string in that case, instead of the comment content
  return element.nodeType !== Node.COMMENT_NODE
    ? (element.textContent?.trim() ?? '')
    : ''
}

export function hasOwnProperty<O extends object, P extends PropertyKey>(
  obj: O,
  prop: P
): obj is O & Record<P, unknown> {
  // eslint-disable-next-line no-prototype-builtins
  return obj.hasOwnProperty(prop)
}

export function isNotNullOrUndefined<T extends object>(
  obj: T | null | undefined
): obj is T {
  return Boolean(obj)
}

export function isRefSelector(
  selector: string | RefSelector
): selector is RefSelector {
  return typeof selector === 'object' && 'ref' in selector
}

export function convertStubsToRecord(stubs: Stubs) {
  if (Array.isArray(stubs)) {
    // ['Foo', 'Bar'] => { Foo: true, Bar: true }
    return stubs.reduce(
      (acc, current) => {
        acc[current] = true
        return acc
      },
      {} as Record<string, Stub>
    )
  }

  return stubs
}

const isDirectiveKey = (key: string) => key.match(/^v[A-Z].*/)

export function getComponentsFromStubs(
  stubs: Stubs
): Record<string, Component | boolean> {
  const normalizedStubs = convertStubsToRecord(stubs)

  return Object.fromEntries(
    Object.entries(normalizedStubs).filter(([key]) => !isDirectiveKey(key))
  ) as Record<string, Component | boolean>
}

export const isVaporDirectiveStub = (
  value: unknown
): value is VaporDirectiveStub =>
  isObject(value) && typeof value.vapor === 'function'

export function getDirectivesFromStubs(
  stubs: Stubs
): Record<string, Exclude<Stub, false>> {
  const normalizedStubs = convertStubsToRecord(stubs)

  return Object.fromEntries(
    Object.entries(normalizedStubs).flatMap(([key, value]) =>
      isDirectiveKey(key) && value !== false
        ? [[key.substring(1), value] as const]
        : []
    )
  )
}

export function hasSetupState(
  vm: ComponentPublicInstance
): vm is ComponentPublicInstance & {
  $: { setupState: Record<string, unknown> }
} {
  return (
    vm &&
    (vm.$ as unknown as { devtoolsRawSetupState: any }).devtoolsRawSetupState
  )
}

export function isScriptSetup(
  vm: ComponentPublicInstance
): vm is ComponentPublicInstance & {
  $: { setupState: Record<string, unknown> }
} {
  return (
    vm && (vm.$ as unknown as { setupState: any }).setupState.__isScriptSetup
  )
}

let _globalThis: any
export const getGlobalThis = (): any => {
  return (
    _globalThis ||
    (_globalThis =
      typeof globalThis !== 'undefined'
        ? globalThis
        : typeof self !== 'undefined'
          ? self
          : typeof window !== 'undefined'
            ? window
            : typeof global !== 'undefined'
              ? global
              : {})
  )
}
