import type { VTUVNodeTypeTransformer } from './util'
import { isKeepAlive, isRootComponent, isTeleport } from './util'
import type {
  Component,
  ComponentObjectPropsOptions,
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
import {
  toComponentDefinition,
  unwrapLegacyVueExtendComponent
} from '../utils/vueCompatSupport'
import {
  getComponentName,
  getComponentRegisteredName
} from '../utils/componentName'
import { config } from '../config'
import { registerStub } from '../stubs'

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

const normalizeStubProps = (props: ComponentPropsOptions) => {
  // props are always normalized to object syntax
  const $props = props as unknown as ComponentObjectPropsOptions
  return Object.keys($props).reduce((acc, key) => {
    const value: unknown = $props[key]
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
const resolveStubProps = (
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

const createDefaultStub = (
  kebabTag: string,
  predicate: (type: any) => boolean,
  type: any,
  stubs: Record<string, boolean | Component>,
  reuseStub: ReuseStub
) => {
  const pascalTag = kebabToPascalCase(kebabTag)
  if (predicate(type) && (pascalTag in stubs || kebabTag in stubs)) {
    if (kebabTag in stubs && stubs[kebabTag] === false) return type
    if (pascalTag in stubs && stubs[pascalTag] === false) return type

    if (stubs[kebabTag] === true || stubs[pascalTag] === true) {
      return reuseStub(type, kebabTag, () =>
        createStub({
          name: kebabTag,
          type,
          renderStubDefaultSlot: true
        })
      )
    }

    // A custom component was provided as the stub value, e.g.
    // `stubs: { Teleport: TeleportStub }`. Return it as-is instead of a
    // copy: built-ins like Teleport bypass the transformation cache, so a
    // stable type reference is what keeps Vue from unmounting and
    // remounting the stubbed subtree on every re-render. registerStub
    // keeps `findComponent(customStub)` working.
    const customStub = stubs[pascalTag] ?? stubs[kebabTag]
    if (isComponent(customStub)) {
      registerStub({ source: type, stub: customStub })
      return customStub
    }
  }
}

export const createStub = ({
  name,
  type,
  renderStubDefaultSlot
}: StubOptions) => {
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
      registerStub({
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

export interface CreateStubComponentsTransformerConfig {
  rootComponents: {
    // Component which has been passed to mount. For functional components it contains a wrapper
    component?: Component
    // If component is functional then contains the original component otherwise empty
    functional?: Component
  }
  stubs?: Record<string, Component | boolean>
  // Stubs keyed by the component definition instead of its name
  definitionStubs?: Map<unknown, Component | boolean>
  shallow?: boolean
  renderStubDefaultSlot: boolean
}

export function createStubComponentsTransformer({
  rootComponents,
  stubs = {},
  definitionStubs = new Map(),
  shallow = false,
  renderStubDefaultSlot = false
}: CreateStubComponentsTransformerConfig): VTUVNodeTypeTransformer {
  // `app.component()` registrations (e.g. from a plugin) can use a key that
  // differs from the component name, like naive-ui's `NButton` (name `Button`)
  const globalStubKeys = new WeakMap<object, Map<unknown, string>>()
  const getGlobalStubKey = (
    registry: Record<string, Component>,
    type: VNodeTypes
  ) => {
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
    return stubKeys.get(type)
  }

  const getDefinitionStub = (
    type: VNodeTypes & object,
    instance: Parameters<VTUVNodeTypeTransformer>[1]
  ) => {
    if (!definitionStubs.size) return

    const stub = definitionStubs.get(toComponentDefinition(type))
    // a custom stub can render the component it replaces, e.g. to wrap it
    if (
      isComponent(stub) &&
      instance &&
      (instance.type === stub ||
        instance.type === generatedStubs.get(type)?.get(stub))
    ) {
      return
    }
    if (stub !== undefined) return stub

    // Transition renders BaseTransition, which is stubbed along with it
    if (type === BaseTransition) return definitionStubs.get(Transition)

    // opting out of stubbing an async component includes the one it loaded
    const parentType = instance?.type as ComponentOptions | undefined
    if (
      parentType?.__asyncResolved === type &&
      definitionStubs.get(parentType) === false
    ) {
      return false
    }
  }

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
    // A definition is more specific than any name, so it has priority over them
    const definitionStub = getDefinitionStub(type, instance)

    for (const tag in DEFAULT_STUBS) {
      const predicate = DEFAULT_STUBS[tag as keyof typeof DEFAULT_STUBS]
      const defaultStub = createDefaultStub(
        tag,
        predicate,
        type,
        definitionStub === undefined ? stubs : { [tag]: definitionStub },
        reuseStub
      )
      if (defaultStub) return defaultStub
    }

    // Don't stub root components
    if (isRootComponent(rootComponents, type, instance)) {
      return type
    }

    const registeredName = getComponentRegisteredName(instance, type)
    const componentName = getComponentName(instance, type)

    let stub = definitionStub
    let name = null

    // Prio 1 using the key in locally registered components in the parent
    if (stub == null && registeredName) {
      stub = resolveComponentStubByName(registeredName, stubs)
      if (stub) {
        name = registeredName
      }
    }

    // Prio 2 using the key in globally registered components
    // (an app context built by hand can lack the registry, which Vue tolerates)
    if (stub == null && instance?.appContext.components) {
      const globalStubKey = getGlobalStubKey(
        instance.appContext.components,
        type
      )
      if (globalStubKey) {
        stub = stubs[globalStubKey]
        name = globalStubKey
      }
    }

    // Prio 3 using the name attribute in the component
    if (stub == null && componentName) {
      stub = resolveComponentStubByName(componentName, stubs)
      if (stub) {
        name = componentName
      }
    }

    // Prio 4 using the name declared by the component, as `componentName` is the
    // import name when the component is imported in script setup.
    // The name inferred from its file (`__name`) is left out: it could match a
    // stub enabled by default, like `transition` for a `Transition.vue` file.
    if (stub == null && isObjectComponent(type) && type.name) {
      stub = resolveComponentStubByName(type.name, stubs)
      if (stub) {
        name = type.name
      }
    }

    // case 2: custom implementation
    if (isComponent(stub)) {
      const customStub = stub
      return reuseStub(type, customStub, () => {
        const unwrappedStub = unwrapLegacyVueExtendComponent(customStub)
        const stubFn = isFunctionalComponent(unwrappedStub)
          ? unwrappedStub
          : null

        // Edge case: stub is component, we will not render stub but instead will create
        // a new "copy" of stub component definition, but we want user still to be able
        // to find our component by stub definition, so we register it manually
        registerStub({ source: type, stub: customStub })

        const specializedStubComponent: ConcreteComponent = stubFn
          ? (...args) => stubFn(...args)
          : { ...unwrappedStub }
        specializedStubComponent.props = unwrappedStub.props

        return specializedStubComponent
      })
    }

    if (stub === false) {
      // we explicitly opt out of stubbing this component
      return type
    }

    // we return a stub by matching Vue's `h` function
    // where the signature is h(Component, props, slots)
    // case 1: default stub
    if (stub === true || shallow) {
      // Set name when using shallow without stub
      const stubName = name || registeredName || componentName

      return reuseStub(
        type,
        stubName,
        () =>
          config.plugins.createStubs?.({
            name: stubName,
            component: type,
            registerStub
          }) ??
          createStub({
            name: stubName,
            type,
            renderStubDefaultSlot
          })
      )
    }

    return type
  }
}
