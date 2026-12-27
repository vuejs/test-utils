import type {
  App,
  AppConfig,
  ComponentOptions,
  ConcreteComponent,
  DefineComponent
} from 'vue'
import * as Vue from 'vue'
import type { VNode } from 'vue'
import {
  Comment,
  Fragment,
  Text,
  cloneVNode,
  createApp,
  createVNode,
  defineComponent,
  h,
  isVNode,
  proxyRefs,
  ref,
  shallowReactive,
  withCtx
} from 'vue'

import type { GlobalMountOptions, MountingOptions, Slot } from './types'
import { config } from './config'
import {
  getComponentsFromStubs,
  getDirectivesFromStubs,
  isFunctionalComponent,
  isObject,
  isObjectComponent,
  isScriptSetup,
  mergeDeep,
  mergeGlobalProperties
} from './utils'
import { processSlot } from './utils/compileSlots'
import { camelize, capitalize } from './utils/vueShared'
import { attachEmitListener } from './emit'
import { registerStub, rendersVapor } from './stubs'
import {
  isLegacyFunctionalComponent,
  unwrapLegacyVueExtendComponent
} from './utils/vueCompatSupport'
import {
  createVNodeTransformer,
  installVNodeTransformer
} from './vnodeTransformers/util'
import type { CreateStubComponentsTransformerConfig } from './vnodeTransformers/stubComponentsTransformer'
import { createStubComponentsTransformer } from './vnodeTransformers/stubComponentsTransformer'
import { createStubDirectivesTransformer } from './vnodeTransformers/stubDirectivesTransformer'
import { installVaporStubs } from './vnodeTransformers/vaporComponentTransform'

const MOUNT_OPTIONS: ReadonlyArray<
  keyof MountingOptions<any> | 'experimentalVapor'
> = [
  'attachTo',
  'attrs',
  'data',
  'props',
  'slots',
  'global',
  'shallow',
  'experimentalVapor'
] as const

function getInstanceOptions(
  options: MountingOptions<any> & Record<string, any>
): Record<string, any> {
  if (options.methods) {
    console.warn(
      "Passing a `methods` option to mount was deprecated on Vue Test Utils v1, and it won't have any effect on v2. For additional info: https://vue-test-utils.vuejs.org/upgrading-to-v1/#setmethods-and-mountingoptions-methods"
    )
    delete options.methods
  }

  const resultOptions = { ...options }
  for (const key of Object.keys(options)) {
    if (MOUNT_OPTIONS.includes(key as keyof MountingOptions<any>)) {
      delete resultOptions[key]
    }
  }
  return resultOptions
}

function createMountProps(options?: MountingOptions<any>) {
  return shallowReactive<Record<string, unknown>>({
    ...options?.attrs,
    ...options?.propsData,
    ...options?.props
  })
}

function validateVaporMountOptions(
  options: MountingOptions<any> & Record<string, any>
) {
  // Validate only explicit options; Vapor ignores inherited VDOM-only defaults.
  const mountGlobal = options.global ?? {}
  const unsupported = [
    ...Object.keys(options).filter(
      key =>
        options[key] !== undefined &&
        ![
          'experimentalVapor',
          'attachTo',
          'attrs',
          'props',
          'propsData',
          'global',
          'shallow'
        ].includes(key)
    ),
    mountGlobal.mixins?.length && 'global.mixins',
    Object.keys(mountGlobal.mocks ?? {}).length && 'global.mocks',
    mountGlobal.renderStubDefaultSlot && 'global.renderStubDefaultSlot',
    // Vapor directives are functions; VDOM object directives would be skipped.
    Object.values(mountGlobal.directives ?? {}).some(
      directive => typeof directive !== 'function'
    ) && 'global.directives',
    mountGlobal.stubs &&
      Object.keys(getDirectivesFromStubs(mountGlobal.stubs)).length > 0 &&
      'global.stubs (directives)'
  ].filter(Boolean)
  if (unsupported.length) {
    throw new Error(
      `Vapor mounting does not support: ${unsupported.join(', ')}`
    )
  }
}

// Stubs installed by Test Utils itself, not by users: no warning for these.
const DEFAULT_CONFIG_STUBS = new Set(['transition', 'transition-group'])

// Lists user-set config.global defaults that Vapor mounts skip.
export function getIgnoredVaporGlobalDefaults(
  configGlobal: GlobalMountOptions
): string[] {
  const stubs = configGlobal.stubs ?? {}
  const stubEntries = Array.isArray(stubs)
    ? stubs.map(name => [name, true] as const)
    : Object.entries(stubs)
  return [
    configGlobal.mixins?.length && 'mixins',
    Object.keys(configGlobal.mocks ?? {}).length && 'mocks',
    stubEntries.some(
      ([name, stub]) =>
        stub && !(stub === true && DEFAULT_CONFIG_STUBS.has(name))
    ) && 'stubs',
    configGlobal.renderStubDefaultSlot && 'renderStubDefaultSlot'
  ].filter((key): key is string => typeof key === 'string')
}

let hasWarnedIgnoredVaporGlobalDefaults = false

// Shared setup files often set these for VDOM tests; say so once, not per mount.
function warnIgnoredVaporGlobalDefaults() {
  if (hasWarnedIgnoredVaporGlobalDefaults) return
  const ignored = getIgnoredVaporGlobalDefaults(config.global)
  if (!ignored.length) return
  hasWarnedIgnoredVaporGlobalDefaults = true
  console.warn(
    `Vapor mounting ignores VDOM-only defaults set in config.global: ${ignored.join(', ')}. They still apply to VDOM mounts.`
  )
}

function createVaporInstance(
  originalComponent: ConcreteComponent,
  options: MountingOptions<any> & Record<string, any>
) {
  const setup =
    typeof originalComponent === 'function'
      ? originalComponent
      : originalComponent.setup
  // Vapor crashes when mounting an async setup without <Suspense>. As for
  // VDOM, async setup must be mounted inside a <Suspense> parent instead.
  if (setup?.constructor.name === 'AsyncFunction') {
    throw new Error(
      'Async Vapor setup is not supported by mount(); mount it inside <Suspense> instead'
    )
  }
  validateVaporMountOptions(options)

  // Vue 3.5 and Node builds have no native Vapor renderer.
  const createVaporApp = Reflect.get(Vue, 'createVaporApp') as
    | ((root: object) => App)
    | undefined
  const createComponent = Reflect.get(Vue, 'createComponent') as
    | ((
        component: ConcreteComponent,
        props: () => object
      ) => {
        exposed: Record<string, unknown> | null
      })
    | undefined
  if (!createVaporApp || !createComponent)
    throw new Error(
      'experimentalVapor requires a Vue 3.6 ESM build exporting createVaporApp'
    )
  warnIgnoredVaporGlobalDefaults()

  // VDOM-only defaults (including its automatic transition stubs) do not
  // spill over into an explicitly native mount.
  const stubs = getComponentsFromStubs(options.global?.stubs ?? {})
  const usesStubs = options.shallow || Object.values(stubs).some(Boolean)

  const props = createMountProps(options)
  // Vue copies app root props once. Pass a reactive v-bind source to the
  // mounted component through a Vapor root, so setProps updates it in place.
  const root: ComponentOptions = {
    __vapor: true,
    setup(_, { expose }) {
      const child = createComponent(originalComponent, () => ({ ...props }))
      expose(child.exposed ?? {})
      return child
    }
  }
  const app = createVaporApp(root)
  attachEmitListener()
  const global = mergeGlobalProperties(options.global)
  if (usesStubs) {
    const stubOptions = {
      rootComponents: {},
      stubs,
      shallow: options.shallow,
      renderStubDefaultSlot: false
    }
    if (!installVaporStubs(app, stubOptions, app._component)) {
      throw new Error(
        'Vapor stubs and shallow mounting require a Vue development build with Vapor stubbing support'
      )
    }
    // The hook only owns native Vapor edges. VDOM descendants still create
    // VNodes, including when they render a Vapor child via interop.
    installVNodeTransformer(
      app,
      createVNodeTransformer({
        transformers: [
          createStubComponentsTransformer({ ...stubOptions, stubApp: app })
        ],
        vaporApp: app
      }),
      false
    )
  }
  configureApp(app, { ...global, mixins: [], stubs: {} })

  // Unresolved template components become plain elements before the hook runs.
  // Vue tries PascalCase last, so placeholders don't shadow other spellings.
  for (const [name, stub] of Object.entries(stubs)) {
    const key = capitalize(camelize(name))
    if (stub && !app.component(key)) app.component(key, { name })
  }
  return { app, props, componentRef: null }
}

export function createInstance(
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  inputComponent: DefineComponent<{}, {}, any, any, any, any>,
  options?: MountingOptions<any> & Record<string, any>
) {
  const originalComponent = unwrapLegacyVueExtendComponent(inputComponent)
  const isVapor = !!(originalComponent as any).__vapor
  const useVapor = !!options?.experimentalVapor
  if (isVapor && !useVapor) {
    throw new Error('Mount Vapor components with experimentalVapor: true')
  }
  if (useVapor) {
    if (!isVapor) {
      throw new Error(
        'experimentalVapor: true is only supported for Vapor components'
      )
    }
    return createVaporInstance(originalComponent, options)
  }
  let component: ConcreteComponent
  const instanceOptions = getInstanceOptions(options ?? {})

  const rootComponents: CreateStubComponentsTransformerConfig['rootComponents'] =
    {}

  if (
    isFunctionalComponent(originalComponent) ||
    isLegacyFunctionalComponent(originalComponent)
  ) {
    component = defineComponent({
      compatConfig: {
        MODE: 3,
        INSTANCE_LISTENERS: false,
        INSTANCE_ATTRS_CLASS_STYLE: false,
        COMPONENT_FUNCTIONAL: isLegacyFunctionalComponent(originalComponent)
          ? 'suppress-warning'
          : false
      },
      props: originalComponent.props || {},
      setup:
        (props, { attrs, slots }) =>
        () =>
          h(originalComponent, { ...props, ...attrs }, slots),
      ...instanceOptions
    })
    rootComponents.functional = originalComponent
  } else if (isObjectComponent(originalComponent)) {
    component = { ...originalComponent, ...instanceOptions }
  } else {
    component = originalComponent
  }

  rootComponents.component = component
  // We've just replaced our component with its copy
  // Let's register it as a stub so user can find it
  registerStub({ source: originalComponent, stub: component })

  function slotToFunction(slot: Slot) {
    switch (typeof slot) {
      case 'function':
        return slot
      case 'object':
        return () => h(slot)
      case 'string':
        return processSlot(slot)
      default:
        throw Error(`Invalid slot received.`)
    }
  }

  // handle any slots passed via mounting options
  const slots =
    options?.slots &&
    Object.entries(options.slots).reduce(
      (
        // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
        acc: { [key: string]: Function },
        [name, slot]: [string, Slot]
        // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
      ): { [key: string]: Function } => {
        if (Array.isArray(slot)) {
          const normalized = slot.map(slotToFunction)
          acc[name] = (args: unknown) => normalized.map(f => f(args))
          return acc
        }

        acc[name] = slotToFunction(slot)
        return acc
      },
      {}
    )

  // override component data with mounting options data
  if (options?.data) {
    const providedData = options.data()
    if (isObjectComponent(originalComponent)) {
      // component is guaranteed to be the same type as originalComponent
      const objectComponent = component as ComponentOptions
      if (originalComponent.data) {
        const originalDataFn = originalComponent.data
        objectComponent.data = vm => ({
          ...originalDataFn.call(vm, vm),
          ...providedData
        })
      } else if (objectComponent.setup) {
        const originalSetupFn = objectComponent.setup
        objectComponent.setup = function (a, b) {
          const data = originalSetupFn(a, b)
          mergeDeep(proxyRefs(data), providedData)
          return data
        }
      } else {
        objectComponent.data = () => ({ ...providedData })
      }
    } else {
      throw new Error('data() option is not supported on functional components')
    }
  }

  const MOUNT_COMPONENT_REF = 'VTU_COMPONENT'
  const props = createMountProps(options)
  props.ref = MOUNT_COMPONENT_REF

  const global = mergeGlobalProperties(options?.global)
  if (isObjectComponent(component)) {
    component.components = { ...component.components, ...global.components }
  }

  const componentRef = ref(null)
  // create the wrapper component
  const Parent = defineComponent({
    name: 'VTU_ROOT',
    setup() {
      return {
        [MOUNT_COMPONENT_REF]: componentRef
      }
    },
    render() {
      return h(
        component as ComponentOptions,
        props,
        slots && toCompiledSlots(slots)
      )
    }
  })

  // create the app
  const app = createApp(Parent)

  // add tracking for emitted events
  // this must be done after `createApp`: https://github.com/vuejs/test-utils/issues/436
  attachEmitListener()

  // global mocks mixin
  if (Object.keys(global?.mocks ?? {}).length > 0) {
    const mixin: ComponentOptions = {
      beforeCreate() {
        // we need to differentiate components that are or not not `script setup`
        // otherwise we run into a proxy set error
        // due to https://github.com/vuejs/core/commit/f73925d76a76ee259749b8b48cb68895f539a00f#diff-ea4d1ddabb7e22e17e80ada458eef70679af4005df2a1a6b73418fec897603ceR404
        // introduced in Vue v3.2.45
        // Also ensures not to include option API components in this block
        // since they can also have setup state but need to be patched using
        // the regular method.
        if (isScriptSetup(this)) {
          // add the mocks to setupState
          for (const [k, v] of Object.entries(
            global.mocks as { [key: string]: any }
          )) {
            // we do this in a try/catch, as some properties might be read-only
            try {
              this.$.setupState[k] = v
              // eslint-disable-next-line no-empty
            } catch (e) {}
          }
          // also intercept the proxy calls to make the mocks available on the instance
          // (useful when a template access a global function like $t and the developer wants to mock it)
          ;(this.$ as any).proxy = new Proxy((this.$ as any).proxy, {
            get(target, key) {
              if (key in global.mocks) {
                return global.mocks[key as string]
              }
              return target[key]
            }
          })
        } else {
          for (const [k, v] of Object.entries(
            global.mocks as { [key: string]: any }
          )) {
            // the proxy rejects `$x` when `x` is an internal instance field
            // (e.g. `$u` from uView), so we define these directly on the context
            if (k[0] === '$' && k.slice(1) in this.$) {
              Object.defineProperty((this.$ as any).ctx, k, {
                configurable: true,
                enumerable: true,
                writable: true,
                value: v
              })
            } else {
              ;(this as any)[k] = v
            }
          }
        }
      }
    }

    app.mixin(mixin)
  }

  configureApp(app, global)

  const stubOptions = {
    rootComponents,
    stubs: getComponentsFromStubs(global.stubs),
    shallow: options?.shallow,
    renderStubDefaultSlot: global.renderStubDefaultSlot
  }
  const vaporStubs = { ...stubOptions.stubs }
  if (!stubOptions.shallow) {
    // Automatic VDOM transition stubs should not affect native Vapor children.
    const explicitStubs = getComponentsFromStubs(options?.global?.stubs ?? {})
    for (const key of ['transition', 'transition-group']) {
      if (vaporStubs[key] === true && !(key in explicitStubs)) {
        delete vaporStubs[key]
      }
    }
  }
  if (stubOptions.shallow || Object.values(vaporStubs).some(Boolean)) {
    installVaporStubs(app, { ...stubOptions, stubs: vaporStubs })
  }
  // stubs
  // even if we are using `mount`, we will still
  // stub out Transition and Transition Group by default.
  // With interop, record stubs for this app alongside its native Vapor
  // stubs, so lookups never match a stub another mount created.
  const registryApp = rendersVapor(app) ? app : undefined
  if (registryApp) {
    registerStub({ source: originalComponent, stub: component }, registryApp)
  }
  installVNodeTransformer(
    app,
    createVNodeTransformer({
      transformers: [
        createStubComponentsTransformer({ ...stubOptions, registryApp }),
        createStubDirectivesTransformer({
          directives: getDirectivesFromStubs(global.stubs)
        })
      ],
      vaporApp: registryApp
    })
  )

  // users expect stubs to work with globally registered
  // components so we register stubs as global components to avoid
  // warning about not being able to resolve component
  //
  // component implementation provided here will never be called
  // but we need name to make sure that stubComponents will
  // properly stub this later by matching stub name
  //
  // ref: https://github.com/vuejs/test-utils/issues/249
  // ref: https://github.com/vuejs/test-utils/issues/425
  if (global?.stubs) {
    for (const name of Object.keys(getComponentsFromStubs(global.stubs))) {
      if (!app.component(name)) {
        app.component(name, { name })
      }
    }
  }

  return {
    app,
    props,
    componentRef
  }
}

function configureApp(
  app: App,
  global: ReturnType<typeof mergeGlobalProperties>
) {
  // AppConfig
  if (global.config) {
    for (const [k, v] of Object.entries(global.config) as [
      keyof Omit<AppConfig, 'isNativeTag'>,
      any
    ][]) {
      // TODO should be switched to a ts-expect-error once Vue 3.5 is used
      // @ts-expect-error https://github.com/vuejs/test-utils/issues/2483
      app.config[k] = isObject(app.config[k])
        ? Object.assign(app.config[k]!, v)
        : v
    }
  }

  // provide any values passed via provides mounting option
  if (global.provide) {
    for (const key of Reflect.ownKeys(global.provide)) {
      // TODO should be switched to a ts-expect-error
      // @ts-expect-error: https://github.com/microsoft/TypeScript/issues/1863
      app.provide(key, global.provide[key])
    }
  }

  // use and plugins from mounting options
  if (global.plugins) {
    for (const plugin of global.plugins) {
      if (Array.isArray(plugin)) {
        app.use(plugin[0], ...plugin.slice(1))
        continue
      }
      app.use(plugin)
    }
  }

  // use any mixins from mounting options
  if (global.mixins) {
    for (const mixin of global.mixins) app.mixin(mixin)
  }

  if (global.components) {
    const stubs = getComponentsFromStubs(global.stubs)
    for (const [key, component] of Object.entries(global.components)) {
      // avoid registering components that are stubbed twice
      if (!stubs[key]) {
        app.component(key, component)
      }
    }
  }

  if (global.directives) {
    for (const [key, directive] of Object.entries(global.directives))
      app.directive(key, directive)
  }
}

// Same normalization Vue applies to raw slot functions (normalizeSlot in
// runtime-core/componentSlots.ts), minus the dev-only "invoked outside of the
// render function" warning. Mounting-option slots act like compiled template
// slots, which Vue never warns about (#2135).
function normalizeSlotChild(child: unknown): VNode {
  if (child == null || typeof child === 'boolean') return createVNode(Comment)
  if (Array.isArray(child)) return createVNode(Fragment, null, child.slice())
  if (isVNode(child)) {
    return (child.el === null && child.patchFlag !== -1) ||
      (child as { memo?: unknown }).memo
      ? child
      : cloneVNode(child)
  }
  return createVNode(Text, null, String(child))
}

function toCompiledSlots(
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  slots: Record<string, Function>
) {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  return Object.entries(slots).reduce<Record<string, Function>>(
    (acc, [name, fn]) => {
      const normalized = withCtx((...args: unknown[]) => {
        const value = fn(...args)
        return Array.isArray(value)
          ? value.map(normalizeSlotChild)
          : [normalizeSlotChild(value)]
      })
      ;(normalized as { _c?: boolean })._c = false
      acc[name] = normalized
      return acc
    },
    {}
  )
}
