import type {
  App,
  AppConfig,
  Component,
  ComponentInternalInstance,
  ComponentOptions,
  ConcreteComponent,
  DefineComponent,
  EffectScope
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
  effectScope,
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
  isVaporDirectiveStub,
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
import {
  createStubComponentsTransformer,
  resolveBuiltInStub
} from './vnodeTransformers/stubComponentsTransformer'
import {
  type DirectiveReplacement,
  createDirectiveStubPatcher,
  createStubDirectivesTransformer
} from './vnodeTransformers/stubDirectivesTransformer'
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
          'slots',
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
    Object.values(getDirectivesFromStubs(mountGlobal.stubs ?? {})).some(
      stub =>
        stub !== true &&
        typeof stub !== 'function' &&
        !isVaporDirectiveStub(stub)
    ) && 'global.stubs (object directives)'
  ].filter(Boolean)
  if (unsupported.length) {
    throw new Error(
      `Vapor mounting does not support: ${unsupported.join(', ')}`
    )
  }
}

// Lists user-set config.global defaults that Vapor mounts skip.
export function getIgnoredVaporGlobalDefaults(
  configGlobal: GlobalMountOptions
): string[] {
  return [
    configGlobal.mixins?.length && 'mixins',
    Object.keys(configGlobal.mocks ?? {}).length && 'mocks',
    Object.values(getDirectivesFromStubs(configGlobal.stubs ?? {})).some(
      stub =>
        stub !== true &&
        typeof stub !== 'function' &&
        !isVaporDirectiveStub(stub)
    ) && 'stubs (object directives)',
    configGlobal.renderStubDefaultSlot && 'renderStubDefaultSlot'
  ].filter((key): key is string => typeof key === 'string')
}

let hasWarnedIgnoredVaporGlobalDefaults = false
let hasWarnedUnavailableVaporStubs = false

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

type VaporSlot = (slotProps: object) => unknown

// Vapor slots return blocks. Slots based on VNodes, including compiled strings,
// go through a dynamic component, which patches them in place with interop.
// Their directives and refs need an owner: the synthetic root, like VTU_ROOT in VDOM.
function createVaporSlots(
  app: App,
  slots: NonNullable<MountingOptions<any>['slots']>,
  owner: ComponentInternalInstance | null
) {
  const createComponent = Reflect.get(Vue, 'createComponent') as (
    component: Component
  ) => unknown
  const createDynamicComponent = Reflect.get(Vue, 'createDynamicComponent') as (
    getter: () => unknown,
    props: null,
    slots: null,
    flags: number
  ) => unknown
  // VaporComponentFlags.SLOT_ROOT: Vue re-evaluates the slot's fallback
  // when the content becomes empty or stops being empty. Vue doesn't export the
  // flag; it is hardcoded as its value should not change once 3.6 is stable.
  const SLOT_ROOT = 32
  const ensureValidVNode = Reflect.get(Vue, 'ensureValidVNode') as (
    vnodes: VNode[]
  ) => VNode[] | null
  const markNonStableSlot = Reflect.get(Vue, 'markNonStableSlot') as (
    slot: VaporSlot
  ) => VaporSlot

  function requireInterop(name: string) {
    if (!('vdom' in app._context)) {
      throw new Error(
        `The "${name}" slot renders VDOM content (a string, a VNode or a VDOM component). Add vaporInteropPlugin to global.plugins to use it in a Vapor mount`
      )
    }
  }

  function toVaporSlot(name: string, slot: Slot): VaporSlot {
    const isVapor = !!(slot as { __vapor?: boolean } | null)?.__vapor
    if (isVapor || (isObject(slot) && !isVNode(slot))) {
      if (!isVapor) requireInterop(name)
      return () => createComponent(slot as Component)
    }

    if (typeof slot !== 'function') requireInterop(name)
    const render = slotToFunction(slot)
    return slotProps => {
      let scope: EffectScope | undefined
      return createDynamicComponent(
        withCtx(() => {
          // Stop the effects of the content this run replaces.
          scope?.stop()
          scope = effectScope()
          const content: unknown = scope.run(() => render(slotProps))
          const values = [content]
            .flat(Infinity)
            .filter(value => value != null && typeof value !== 'boolean')
          if (!values.length) return null
          // Functions can also return native Vapor blocks, which need no interop.
          const blocks = values.filter(
            value => isObject(value) && !isVNode(value)
          )
          if (blocks.length === values.length) {
            return blocks.length === 1 ? blocks[0] : blocks
          }
          if (blocks.length) {
            throw new Error(
              `The "${name}" slot mixes DOM nodes or Vapor components with VNodes or text. Return them from separate functions: slots: { ${name}: [() => node, () => vnode] }`
            )
          }
          requireInterop(name)
          // Nested arrays become fragments, so their keys stay separate.
          const children = Array.isArray(content) ? content : [content]
          // As in VDOM, comments (including a false v-if) count as empty.
          const vnodes = ensureValidVNode(children.map(normalizeSlotChild))
          return vnodes && h(Fragment, null, vnodes)
        }, owner) as () => unknown,
        null,
        null,
        SLOT_ROOT
      )
    }
  }

  return Object.fromEntries(
    Object.entries(slots).map(([name, slot]) => {
      const contents = (Array.isArray(slot) ? slot : [slot]).map(content =>
        toVaporSlot(name, content)
      )
      // Content can be empty, in which case Vue renders the slot's fallback.
      return [
        name,
        markNonStableSlot(slotProps =>
          contents.map(content => content(slotProps))
        )
      ]
    })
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
        props: () => object,
        slots: Record<string, VaporSlot> | undefined,
        flags: number
      ) => {
        exposed: Record<string, unknown> | null
      })
    | undefined
  if (!createVaporApp || !createComponent)
    throw new Error(
      'experimentalVapor requires a Vue 3.6 ESM build exporting createVaporApp'
    )
  warnIgnoredVaporGlobalDefaults()

  const mountStubs = getComponentsFromStubs(options.global?.stubs ?? {})
  const global = mergeGlobalProperties(options.global)
  const stubs = getComponentsFromStubs(global.stubs)
  // A mount-level built-in alias takes precedence over either inherited spelling.
  for (const tag of ['transition', 'transition-group']) {
    const stub = resolveBuiltInStub(tag, mountStubs)
    if (stub === undefined) continue
    delete stubs[capitalize(camelize(tag))]
    stubs[tag] = stub
  }
  const mountDirectives = getDirectivesFromStubs(options.global?.stubs ?? {})
  const directiveEntries = Object.entries(getDirectivesFromStubs(global.stubs))
  const vaporDirectives: Record<string, DirectiveReplacement> = {}
  const vdomDirectives: Record<string, DirectiveReplacement> = {}
  const noops: Record<string, true> = {}
  // Vapor passes a getter where VDOM passes a binding object. A bare function
  // has no renderer marker, so use the mount options to disambiguate it.
  for (const [name, stub] of directiveEntries) {
    if (stub === true) {
      vaporDirectives[name] = vdomDirectives[name] = noops[name] = true
    } else if (isVaporDirectiveStub(stub)) {
      vaporDirectives[name] = stub.vapor
    } else if (Object.prototype.hasOwnProperty.call(mountDirectives, name)) {
      vaporDirectives[name] = stub
    } else {
      // Bare defaults keep their VDOM calling convention in mixed trees.
      vdomDirectives[name] = stub
    }
  }
  const patchVaporDirectives = createDirectiveStubPatcher(vaporDirectives)
  const patchVdomDirectives = createDirectiveStubPatcher(vdomDirectives)
  const requestedStubs =
    options.shallow ||
    Object.values(mountStubs).some(Boolean) ||
    Object.keys(mountDirectives).length > 0
  // Automatic transition stubs still run in development, but should not warn
  // when Vue disables the hook in production and the user configured nothing.
  const configuredStubs =
    Object.keys(vaporDirectives).length > 0 ||
    Object.entries(stubs).some(
      ([name, stub]) =>
        stub &&
        !(
          stub === true &&
          (name === 'transition' || name === 'transition-group')
        )
    )
  const usesStubs =
    requestedStubs ||
    configuredStubs ||
    Object.values(stubs).some(Boolean) ||
    Object.keys(vdomDirectives).length > 0

  const props = createMountProps(options)
  // Vue copies app root props once. Pass a reactive v-bind source to the
  // mounted component through a Vapor root, so setProps updates it in place.
  // Mark the keys as dynamic so Vue tracks fallthrough attrs added after mount.
  // Vue doesn't export VaporComponentFlags.DYNAMIC_PROPS; it is hardcoded as its
  // value should not change once 3.6 is stable.
  const root: ComponentOptions = {
    __vapor: true,
    setup(_, { expose }) {
      // getCurrentInstance() skips Vapor instances.
      const owner = Reflect.get(Vue, 'currentInstance')
      const slots = options.slots && createVaporSlots(app, options.slots, owner)
      const child = createComponent(
        originalComponent,
        () => ({ ...props }),
        slots,
        8 /* DYNAMIC_PROPS */
      )
      expose(child.exposed ?? {})
      return child
    }
  }
  const app = createVaporApp(root)
  attachEmitListener()
  const stubOptions = {
    rootComponents: {},
    stubs,
    shallow: options.shallow,
    renderStubDefaultSlot: false
  }
  // Vue calls the Vapor hook before choosing a renderer for the child. Put
  // Vapor replacements on the component so VDOM still sees the app registry.
  const stubsInstalled =
    usesStubs &&
    installVaporStubs(app, stubOptions, app._component, replacement =>
      Reflect.get(replacement, '__vapor') || !Reflect.get(app._context, 'vdom')
        ? patchVaporDirectives(replacement.directives, app._context.directives)
        : patchVdomDirectives(replacement.directives)
    )
  if (stubsInstalled) {
    // The hook only owns native Vapor edges. VDOM descendants still create
    // VNodes, including when they render a Vapor child via interop.
    installVNodeTransformer(
      app,
      createVNodeTransformer({
        transformers: [
          createStubComponentsTransformer({ ...stubOptions, stubApp: app }),
          createStubDirectivesTransformer({
            directives: vdomDirectives,
            patchVapor: directives =>
              patchVaporDirectives(directives, app._context.directives)
          })
        ],
        vaporApp: app
      }),
      false
    )
  } else if (requestedStubs) {
    throw new Error(
      'Vapor stubs and shallow mounting require a Vue development build with Vapor stubbing support'
    )
  } else if (configuredStubs && !hasWarnedUnavailableVaporStubs) {
    hasWarnedUnavailableVaporStubs = true
    console.warn(
      'Vapor mounting ignores stubs set in config.global.stubs because this Vue build does not support Vapor stubbing.'
    )
  }
  configureApp(app, { ...global, mixins: [], stubs: {} })

  if (stubsInstalled) {
    // Only a no-op can be installed in the shared registry for both renderers.
    Object.assign(
      app._context.directives,
      createDirectiveStubPatcher(noops)(app._context.directives)
    )
    // Unresolved template components become plain elements before the hook runs.
    // Vue tries PascalCase last, so placeholders don't shadow other spellings.
    for (const [name, stub] of Object.entries(stubs)) {
      const key = capitalize(camelize(name))
      if (stub && !app.component(key)) app.component(key, { name })
    }
  }
  return { app, props, componentRef: null }
}

export function createInstance(
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  inputComponent: DefineComponent<{}, {}, any, any, any, any>,
  options?: MountingOptions<any> & Record<string, any>,
  isSSR = false
) {
  const originalComponent = unwrapLegacyVueExtendComponent(inputComponent)
  const isVapor = !!(originalComponent as any).__vapor
  const useVapor = !!options?.experimentalVapor
  if (isVapor && !useVapor) {
    if (!isSSR) {
      throw new Error('Mount Vapor components with experimentalVapor: true')
    }
    // Vue uses the VDOM server renderer for both forms of Vapor SSR output.
    if (
      typeof (originalComponent as any).ssrRender !== 'function' &&
      (originalComponent as any).__ssrInlineRender !== true
    ) {
      throw new Error(
        'renderToString requires a Vapor component compiled for SSR'
      )
    }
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
  // With interop, record stubs for this app alongside its native Vapor
  // stubs, so lookups never match a stub another mount created.
  const registryApp = rendersVapor(app) ? app : undefined
  if (registryApp) {
    if (stubOptions.shallow || Object.values(stubOptions.stubs).some(Boolean)) {
      installVaporStubs(registryApp, stubOptions)
    }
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
