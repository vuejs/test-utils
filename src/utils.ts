import type { GlobalMountOptions, RefSelector, Stub } from './types'
import type {
  Component,
  ComponentOptions,
  ComponentPublicInstance,
  ConcreteComponent,
  Directive,
  FunctionalComponent
} from 'vue'
import { config } from './config'
import { toComponentDefinition } from './utils/vueCompatSupport'

type ComponentStub = Component | boolean

function mergeStubs(
  stubs: Record<string, Stub>,
  definitionStubs: Map<unknown, ComponentStub>,
  source: GlobalMountOptions
) {
  if (!source.stubs) return

  if (!Array.isArray(source.stubs)) {
    Object.assign(stubs, source.stubs)
    return
  }

  for (const entry of source.stubs) {
    if (typeof entry === 'string') {
      stubs[entry] = true
    } else if (typeof entry.component === 'string') {
      stubs[entry.component] = entry.stub
    } else {
      definitionStubs.set(toComponentDefinition(entry.component), entry.stub)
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
): Required<Omit<GlobalMountOptions, 'stubs'>> & {
  // stubs of components matched by name, and stubs of directives
  stubs: Record<string, Stub>
  // stubs of components matched by identity
  definitionStubs: Map<unknown, ComponentStub>
} {
  const stubs: Record<string, Stub> = {}
  const definitionStubs = new Map<unknown, ComponentStub>()
  const configGlobal: GlobalMountOptions = config?.global ?? {}
  mergeStubs(stubs, definitionStubs, configGlobal)
  mergeStubs(stubs, definitionStubs, mountGlobal)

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
    definitionStubs,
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

const isDirectiveKey = (key: string) => key.match(/^v[A-Z].*/)

export function getComponentsFromStubs(
  stubs: Record<string, Stub>
): Record<string, Component | boolean> {
  return Object.fromEntries(
    Object.entries(stubs).filter(([key]) => !isDirectiveKey(key))
  ) as Record<string, Component | boolean>
}

export function getDirectivesFromStubs(
  stubs: Record<string, Stub>
): Record<string, Directive | true> {
  return Object.fromEntries(
    Object.entries(stubs)
      .filter(([key, value]) => isDirectiveKey(key) && value !== false)
      .map(([key, value]) => [key.substring(1), value])
  ) as Record<string, Directive>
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
