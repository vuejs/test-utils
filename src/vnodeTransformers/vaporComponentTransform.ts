import * as Vue from 'vue'
import type { App, ComponentOptions, ConcreteComponent } from 'vue'
import { registerStub, resolvedVaporStubs } from '../stubs'
import { isComponent } from '../utils'
import {
  getComponentName,
  getComponentNameInRegistry,
  getComponentNameInSetup
} from '../utils/componentName'
import { hyphenate } from '../utils/vueShared'
import {
  type CreateStubComponentsTransformerConfig,
  copyStub,
  createStubMatcher,
  normalizeStubProps,
  resolveBuiltInStub,
  resolveStubProps
} from './stubComponentsTransformer'

interface VaporTemplateOwner {
  type: ComponentOptions
  setupState?: Record<string, unknown>
}

const installVaporComponentTransform = (
  'installVaporComponentTransform' in Vue
    ? Reflect.get(Vue, 'installVaporComponentTransform')
    : undefined
) as
  | ((
      app: App,
      transform: (
        type: ConcreteComponent,
        owner?: VaporTemplateOwner | null
      ) => ConcreteComponent
    ) => void)
  | undefined

export function installVaporStubs(
  app: App,
  {
    stubs = {},
    shallow,
    renderStubDefaultSlot
  }: Pick<
    CreateStubComponentsTransformerConfig,
    'stubs' | 'shallow' | 'renderStubDefaultSlot'
  >,
  mountRoot?: App['_component']
) {
  if (!installVaporComponentTransform) return false

  const defineVaporComponent = Reflect.get(
    Vue,
    'defineVaporComponent'
  ) as unknown as (options: ComponentOptions) => ConcreteComponent
  const renderEffect: (render: () => void) => void = Reflect.get(
    Vue,
    'renderEffect'
  )
  const setDynamicProps: (el: Element, sources: object[]) => void = Reflect.get(
    Vue,
    'setDynamicProps'
  )
  const setInsertionState: (el: Element) => void = Reflect.get(
    Vue,
    'setInsertionState'
  )
  const createSlot: () => void = Reflect.get(Vue, 'createSlot')
  const builtIns = new Map<unknown, string>([
    [Reflect.get(Vue, 'VaporTeleport'), 'teleport'],
    [Reflect.get(Vue, 'VaporStaticTeleport'), 'teleport'],
    [Reflect.get(Vue, 'VaporKeepAlive'), 'keep-alive'],
    [Reflect.get(Vue, 'VaporSimpleKeepAlive'), 'keep-alive'],
    // Dynamic transitions pass the imported definition from :is.
    [Vue.Transition, 'transition'],
    [Reflect.get(Vue, 'VaporTransition'), 'transition'],
    [Reflect.get(Vue, 'VaporDefaultTransition'), 'transition'],
    [Vue.TransitionGroup, 'transition-group'],
    [Reflect.get(Vue, 'VaporTransitionGroup'), 'transition-group'],
    [Reflect.get(Vue, 'VaporStaticTransitionGroup'), 'transition-group']
  ])
  const matchStub = createStubMatcher(stubs)
  function createStub(
    name: string,
    type: ConcreteComponent,
    renderSlot: boolean
  ) {
    const tag = name ? `${hyphenate(name)}-stub` : 'anonymous-stub'
    const stub = defineVaporComponent({
      name: name || tag,
      props: resolveStubProps(type as ComponentOptions),
      inheritAttrs: false,
      setup(props, { attrs }) {
        const el = document.createElement(tag)
        renderEffect(() => {
          // Fallthrough attributes can contain live event handlers.
          setDynamicProps(el, [attrs, normalizeStubProps(props)])
        })
        if (renderSlot) {
          // Vue needs the insertion parent at slot creation to unmount VDOM children.
          setInsertionState(el)
          createSlot()
        }
        return el
      }
    })
    // Resolve the definition for lookup, without mounting the real child.
    const asyncType = type as ComponentOptions
    void asyncType.__asyncLoader?.().then(
      () => {
        resolvedVaporStubs.set(stub, asyncType.__asyncResolved)
      },
      () => {}
    )
    return stub
  }

  function transform(
    type: ConcreteComponent,
    owner?: VaporTemplateOwner | null
  ) {
    const builtIn = builtIns.get(type)
    if (builtIn) {
      const stub = resolveBuiltInStub(builtIn, stubs)
      if (stub === false) return type
      if (stub === true) return createStub(builtIn, type, true)
      if (isComponent(stub)) return copyStub(stub, true)
    }

    const { stub, name } = matchStub(
      type,
      getComponentNameInRegistry(owner?.type.components, type) ??
        getComponentNameInSetup(owner, type),
      app._context.components,
      getComponentName(null, type)
    )
    if (isComponent(stub)) return copyStub(stub, true)
    if (stub === false) return type

    // Shallow mounting alone should not stub the resolved child of an async
    // wrapper that was allowed to render. An explicit child stub still wins.
    if (stub === true || (shallow && owner?.type.__asyncResolved !== type)) {
      return createStub(
        builtIn || name,
        type,
        renderStubDefaultSlot ||
          builtIn === 'transition' ||
          builtIn === 'transition-group'
      )
    }
    return type
  }

  // KeepAlive needs stable types, but different owners can use different
  // aliases for the same definition.
  const cache = new WeakMap<
    VaporTemplateOwner | App,
    WeakMap<ConcreteComponent, ConcreteComponent>
  >()
  let hasMountedComponent = false
  installVaporComponentTransform(app, (type, owner) => {
    // The synthetic mount root first renders the component under test, which
    // stays real. It also owns the mounting-option slots, whose content doesn't.
    if (!hasMountedComponent && mountRoot && owner?.type === mountRoot) {
      hasMountedComponent = true
      return type
    }
    const key = owner ?? app
    let byType = cache.get(key)
    if (!byType) cache.set(key, (byType = new WeakMap()))
    const cached = byType.get(type)
    if (cached) return cached
    const replacement = transform(type, owner)
    byType.set(type, replacement)
    if (replacement !== type)
      registerStub({ source: type, stub: replacement }, app)
    return replacement
  })
  // Vue exports the installer in production, but does not install the hook.
  return !!Reflect.get(app._context, 'transformVaporComponent')
}
