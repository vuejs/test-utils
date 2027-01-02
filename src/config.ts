import type { GlobalMountOptions, Stub } from './types'
import type { VueWrapper } from './vueWrapper'
import type { DOMWrapper } from './domWrapper'
import type { CustomCreateStub } from './vnodeTransformers/stubComponentsTransformer'
import type { VaporWrapper } from './vaporWrapper'

export interface GlobalConfigOptions {
  global: Required<Omit<GlobalMountOptions, 'stubs'>> & {
    stubs: Record<string, Stub>
  }
  plugins: {
    VueWrapper: Pluggable<VueWrapper>
    DOMWrapper: Pluggable<DOMWrapper<Node>>
    VaporWrapper: Pluggable<VaporWrapper>
    createStubs?: CustomCreateStub
  }
  /**
   * @deprecated use global.
   */
  renderStubDefaultSlot?: boolean
}

interface Plugin<Instance, O> {
  handler(instance: Instance): Record<string, any>
  handler(instance: Instance, options: O): Record<string, any>
  options: O
}

class Pluggable<Instance = DOMWrapper<Node>> {
  installedPlugins: Plugin<Instance, any>[] = []

  install<O>(handler: (instance: Instance) => Record<string, any>): void
  install<O>(
    handler: (instance: Instance, options: O) => Record<string, any>,
    options: O
  ): void
  install<O>(
    handler: (instance: Instance, options?: O) => Record<string, any>,
    options?: O
  ): void {
    if (typeof handler !== 'function') {
      console.error('plugin.install must receive a function')
      handler = () => ({})
    }
    this.installedPlugins.push({ handler, options })
  }

  extend(instance: Instance) {
    const invokeSetup = ({ handler, options }: Plugin<Instance, any>) => {
      return handler(instance, options) // invoke the setup method passed to install
    }
    const bindProperty = ([property, value]: [string, any]) => {
      ;(instance as any)[property] =
        typeof value === 'function' ? value.bind(instance) : value
    }
    const addAllPropertiesFromSetup = (setupResult: Record<string, any>) => {
      setupResult = typeof setupResult === 'object' ? setupResult : {}
      Object.entries(setupResult).forEach(bindProperty)
    }

    this.installedPlugins.map(invokeSetup).forEach(addAllPropertiesFromSetup)
  }

  /** For testing */
  reset() {
    this.installedPlugins = []
  }
}

// Different builds of Vue Test Utils can be loaded in the same JavaScript
// realm. Store config under a versioned global symbol so those builds share
// state without sharing it across incompatible major versions.
const configKey = Symbol.for('@vue/test-utils:config:v2')

function createConfig(): GlobalConfigOptions {
  return {
    global: {
      stubs: {
        transition: true,
        'transition-group': true
      },
      provide: {},
      components: {},
      config: {},
      directives: {},
      mixins: [],
      mocks: {},
      plugins: [],
      renderStubDefaultSlot: false
    },
    plugins: {
      VueWrapper: new Pluggable(),
      DOMWrapper: new Pluggable(),
      VaporWrapper: new Pluggable()
    }
  }
}

const sharedState = globalThis as Record<PropertyKey, unknown>

export const config: GlobalConfigOptions =
  (sharedState[configKey] as GlobalConfigOptions | undefined) ??
  (sharedState[configKey] = createConfig())

// An older build may have initialized the shared config without this registry.
config.plugins.VaporWrapper ??= new Pluggable()
