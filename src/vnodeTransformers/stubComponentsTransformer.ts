import type { VTUVNodeTypeTransformer } from './util'
import { isKeepAlive, isRootComponent, isTeleport } from './util'
import type {
  App,
  Component,
  ComponentOptions,
  ComponentPropsOptions,
  ConcreteComponent,
  KeepAlive,
  Teleport,
  VNodeTypes
} from 'vue'
import {
  BaseTransition,
  Transition,
  TransitionGroup,
  defineComponent,
  h
} from 'vue'
import { camelize, capitalize, hyphenate } from '../utils/vueShared'
import { matchName } from '../utils/matchName'
import { isComponent, isFunctionalComponent, isObjectComponent } from '../utils'
import { isVaporInstance } from '../utils/getRootNodes'
import { unwrapLegacyVueExtendComponent } from '../utils/vueCompatSupport'
import {
  getComponentName,
  getComponentRegisteredName
} from '../utils/componentName'
import { config } from '../config'
import {
  getOriginalComponentFromStub,
  registerStub,
  stubDefinitions
} from '../stubs'

export type CustomCreateStub = (params: {
  name: string
  component: ConcreteComponent
  registerStub: (config: { source: Component; stub: Component }) => void
}) => ConcreteComponent

interface StubOptions {
  name: string
  type?: VNodeTypes | typeof Teleport | typeof KeepAlive
  renderStubDefaultSlot?: boolean
}

export const normalizeStubProps = (props: Record<string, unknown>) => {
  return Object.keys(props).reduce((acc, key) => {
    const value = props[key]
    if (typeof value === 'symbol') {
      return { ...acc, [key]: [value?.toString()] }
    }
    if (typeof value === 'function') {
      return { ...acc, [key]: ['[Function]'] }
    }
    if (value !== null && typeof value === 'object' && !canStringify(value)) {
      // objects like component instances or `Object.create(null)`
      // can't be converted to a string by `setAttribute`
      return { ...acc, [key]: Object.prototype.toString.call(value) }
    }
    return { ...acc, [key]: value }
  }, {})
}

// The result of `String()` must be used: bundlers treat an unused `String(x)`
// call as side-effect free and remove it, together with the throw it probes for.
const canStringify = (value: object): boolean => {
  try {
    return typeof String(value) === 'string'
  } catch (e) {
    return false
  }
}

// Collect props from `extends` and `mixins` too, with the same precedence as Vue
export const resolveStubProps = (
  options: ComponentOptions,
  resolved: Record<string, unknown> = {}
): ComponentPropsOptions => {
  if (options.extends) {
    resolveStubProps(unwrapLegacyVueExtendComponent(options.extends), resolved)
  }
  options.mixins?.forEach((mixin: ComponentOptions) =>
    resolveStubProps(unwrapLegacyVueExtendComponent(mixin), resolved)
  )
  if (Array.isArray(options.props)) {
    options.props.forEach(key => (resolved[camelize(key)] = null))
  } else {
    for (const key in options.props) {
      resolved[camelize(key)] = options.props[key]
    }
  }
  return resolved as ComponentPropsOptions
}

const clearAndUpper = (text: string) => text.replace(/-/, '').toUpperCase()
const kebabToPascalCase = (tag: string) =>
  tag.replace(/(^\w|-\w)/g, clearAndUpper)

const DEFAULT_STUBS = {
  teleport: isTeleport,
  'keep-alive': isKeepAlive,
  transition: (type: any) => type === Transition || type === BaseTransition,
  'transition-group': (type: any) => type === TransitionGroup
}

type StubbedType = ReturnType<VTUVNodeTypeTransformer>
type ReuseStub = (
  type: StubbedType,
  key: Component | string | null,
  generate: () => StubbedType
) => StubbedType

export const resolveBuiltInStub = (
  kebabTag: string,
  stubs: Record<string, boolean | Component>
) => {
  const pascalTag = kebabToPascalCase(kebabTag)
  const kebab = stubs[kebabTag]
  const pascal = stubs[pascalTag]
  if (kebab === false || pascal === false) return false
  if (kebab === true || pascal === true) return true
  return pascal ?? kebab
}

// Give each replacement its own identity so lookup can map it to the original
// child, even when the same custom stub is used for more than one child.
export function copyStub(
  stub: ConcreteComponent,
  vapor?: boolean
): ConcreteComponent {
  const unwrapped = unwrapLegacyVueExtendComponent(stub)
  if (!isFunctionalComponent(unwrapped)) {
    const copy = { ...unwrapped }
    stubDefinitions.set(copy, stub)
    return copy
  }

  // A function stub must stay callable. A new function does not inherit
  // metadata from the original, including declared props and the Vapor marker.
  const copy: typeof unwrapped = (...args) => unwrapped(...args)
  if (vapor || '__vapor' in unwrapped) Object.assign(copy, unwrapped)
  copy.props = unwrapped.props
  stubDefinitions.set(copy, stub)
  return copy
}

const createStub = (
  { name, type, renderStubDefaultSlot }: StubOptions,
  recordStub: typeof registerStub
) => {
  const anonName = 'anonymous-stub'
  const tag = name ? `${hyphenate(name)}-stub` : anonName

  const componentOptions = type
    ? unwrapLegacyVueExtendComponent(type) || {}
    : {}

  const stub = defineComponent({
    name: name || anonName,
    props: resolveStubProps(componentOptions as ComponentOptions),
    // fix #1550 - respect old-style v-model for shallow mounted components with @vue/compat
    // @ts-expect-error
    model: componentOptions.model,
    setup(props, { slots }) {
      return () => {
        // https://github.com/vuejs/test-utils/issues/1076
        // Passing a symbol as a static prop is not legal, since Vue will try to do
        // something like `el.setAttribute('val', Symbol())` which is not valid and
        // causes an error.
        // Only a problem when shallow mounting. For this reason we iterate of the
        // props that will be passed and stringify any that are symbols.
        // Also having function text as attribute is useless and annoying so
        // we replace it with "[Function]""
        const stubProps = normalizeStubProps(props)
        // if renderStubDefaultSlot is true, we render the default slot
        if (renderStubDefaultSlot && slots.default) {
          // we explicitly call the default slot with an empty object
          // so scope slots destructuring works
          return h(tag, stubProps, slots.default({}))
        }
        return h(tag, stubProps)
      }
    }
  })

  const { __asyncLoader: asyncLoader } = type as ComponentOptions
  if (asyncLoader) {
    asyncLoader().then(() => {
      recordStub({
        source: (type as ComponentOptions).__asyncResolved,
        stub
      })
    })
  }

  return stub
}

const resolveComponentStubByName = (
  componentName: string,
  stubs: Record<string, Component | boolean>
) => {
  for (const [stubKey, value] of Object.entries(stubs)) {
    if (matchName(componentName, stubKey)) {
      return value
    }
  }
}

export function createStubMatcher(stubs: Record<string, Component | boolean>) {
  // Index configured stub keys, rather than taking the first name registered
  // for a definition: one component can have more than one app registration.
  const globalStubKeys = new WeakMap<object, Map<unknown, string>>()
  return (
    type: VNodeTypes,
    registeredName: string | null | undefined,
    registry: Record<string, Component> | undefined,
    componentName: string
  ) => {
    if (registeredName) {
      const stub = resolveComponentStubByName(registeredName, stubs)
      if (stub != null) return { stub, name: registeredName }
    }

    if (registry) {
      let stubKeys = globalStubKeys.get(registry)
      if (!stubKeys) {
        stubKeys = new Map()
        for (const stubKey in stubs) {
          for (const key of [
            stubKey,
            capitalize(camelize(stubKey)),
            hyphenate(stubKey)
          ]) {
            stubKeys.set(registry[key], stubKey)
          }
        }
        globalStubKeys.set(registry, stubKeys)
      }
      const key = stubKeys.get(type)
      if (key) return { stub: stubs[key], name: key }
    }

    let stub = componentName
      ? resolveComponentStubByName(componentName, stubs)
      : undefined
    let name = componentName
    // Fall back to the name declared by the component, as `componentName` is the
    // import name when a VDOM component is imported in script setup.
    // The name inferred from its file (`__name`) is left out: it could match a
    // stub enabled by default, like `transition` for a `Transition.vue` file.
    if (stub == null && isObjectComponent(type) && type.name) {
      stub = resolveComponentStubByName(type.name, stubs)
      name = type.name
    }
    return { stub, name: (stub && name) || registeredName || componentName }
  }
}

export interface CreateStubComponentsTransformerConfig {
  rootComponents: {
    // Component which has been passed to mount. For functional components it contains a wrapper
    component?: Component
    // If component is functional then contains the original component otherwise empty
    functional?: Component
  }
  stubs?: Record<string, Component | boolean>
  shallow?: boolean
  renderStubDefaultSlot: boolean
  stubApp?: App
  // Records stubs for this VDOM app without native stub rendering rules.
  registryApp?: App
}

export function createStubComponentsTransformer({
  rootComponents,
  stubs = {},
  shallow = false,
  renderStubDefaultSlot = false,
  stubApp,
  registryApp
}: CreateStubComponentsTransformerConfig): VTUVNodeTypeTransformer {
  // Without an app, stubs go to the registry shared by every VDOM mount.
  const app = stubApp ?? registryApp
  const recordStub: typeof registerStub = replacement =>
    registerStub(replacement, app)
  const matchStub = createStubMatcher(stubs)

  // Vue remounts a component when its type changes, so parents resolving a
  // component to the same stub must share the generated one. The key is the
  // custom stub, or the name of a default stub.
  const generatedStubs = new WeakMap<
    object,
    Map<Component | string | null, StubbedType>
  >()
  const reuseStub: ReuseStub = (type, key, generate) => {
    let stubsOfType = generatedStubs.get(type)
    if (!stubsOfType) {
      stubsOfType = new Map()
      generatedStubs.set(type, stubsOfType)
    }
    let stub = stubsOfType.get(key)
    if (!stub) {
      stub = generate()
      stubsOfType.set(key, stub)
    }
    return stub
  }

  return function componentsTransformer(type, instance) {
    // Only skip this app's custom stub copy on the handoff from Vapor to VDOM.
    // A recursive render inside that stub has a VDOM owner and is still stubbed.
    if (
      app &&
      isVaporInstance(instance) &&
      stubDefinitions.has(type) &&
      getOriginalComponentFromStub(type, app)
    )
      return type

    let builtIn: keyof typeof DEFAULT_STUBS | undefined
    for (const key in DEFAULT_STUBS) {
      const tag = key as keyof typeof DEFAULT_STUBS
      if (!DEFAULT_STUBS[tag](type)) continue
      builtIn = tag
      const stub = resolveBuiltInStub(tag, stubs)
      if (stub === false) return type
      if (stub === true) {
        return reuseStub(type, tag, () =>
          createStub(
            { name: tag, type, renderStubDefaultSlot: true },
            recordStub
          )
        )
      }
      if (isComponent(stub)) {
        // VDOM built-ins bypass the cache. Reuse the type to avoid remounts.
        recordStub({ source: type, stub })
        return stub
      }
    }

    // Don't stub root components
    if (isRootComponent(rootComponents, type, instance)) {
      return type
    }

    const { stub, name } = matchStub(
      type,
      getComponentRegisteredName(instance, type),
      instance?.appContext.components,
      getComponentName(instance, type)
    )

    // case 2: custom implementation
    if (isComponent(stub)) {
      return reuseStub(type, stub, () => {
        // The VNode transformer records the copy for every registry. A per-app
        // registry skips the custom stub itself, so a real instance of it
        // rendered elsewhere does not match the original (see stubDefinitions).
        if (!app) recordStub({ source: type, stub })
        return copyStub(stub)
      })
    }

    if (stub === false) {
      // we explicitly opt out of stubbing this component
      return type
    }

    if (stub === true || shallow) {
      return reuseStub(
        type,
        name,
        () =>
          config.plugins.createStubs?.({
            name,
            component: type,
            registerStub: recordStub
          }) ??
          createStub(
            {
              name,
              type,
              // Native mounts don't inherit the automatic VDOM transition stubs.
              renderStubDefaultSlot:
                renderStubDefaultSlot ||
                (!!stubApp &&
                  (builtIn === 'transition' || builtIn === 'transition-group'))
            },
            recordStub
          )
      )
    }

    return type
  }
}
