/* eslint-disable @typescript-eslint/no-empty-object-type */
import type {
  AppConfig,
  Component,
  ComponentInternalInstance,
  ComponentOptions,
  Directive,
  FunctionalComponent,
  Plugin,
  Ref,
  VNode,
  VNodeProps
} from 'vue'

export interface RefSelector {
  ref: string
}
export interface NameSelector {
  name: string
  length?: never
}

export type FindAllComponentsSelector =
  | DefinedComponent
  | FunctionalComponent<any>
  | ComponentOptions
  | NameSelector
  | string
export type FindComponentSelector = RefSelector | FindAllComponentsSelector

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
export type Slot = VNode | string | { render: Function } | Function | Component

type SlotDictionary = {
  [key: string]: Slot
}

// From vue next
// https://github.com/vuejs/core/blob/1f2a652a9d2e3bec472fb1786a4c16d6ccfa1fb1/packages/runtime-core/src/h.ts#L53-L58
type RawProps = VNodeProps & {
  // used to differ from a single VNode object as children
  __v_isVNode?: never
  // used to differ from Array children
  [Symbol.iterator]?: never
} & Record<string, any>

// Function values receive slots directly, unlike Vue functional components.
type MountingWrapper =
  | Exclude<Component, FunctionalComponent<any>>
  | ((slots: { default: () => VNode }) => VNode)

interface BaseMountingOptions<Props, Data = {}> {
  /**
   * Overrides component's default data. Must be a function.
   * @see https://test-utils.vuejs.org/api/#data
   */
  data?: () => {} extends Data ? any : Data extends object ? Partial<Data> : any
  /**
   * Sets component props when mounted.
   * @see https://test-utils.vuejs.org/api/#props
   */
  props?: (RawProps & Props) | ({} extends Props ? null : never)
  /**
   * @deprecated use `props` instead.
   */
  propsData?: Props
  /**
   * Sets component attributes when mounted.
   * @see https://test-utils.vuejs.org/api/#attrs
   */
  attrs?: Record<string, unknown>
  /**
   * Provide values for slots on a component.
   * @see https://test-utils.vuejs.org/api/#slots
   */
  slots?: SlotDictionary & {
    default?: Slot
  }
  /**
   * Provides global mounting options to the component.
   */
  global?: GlobalMountOptions
  /**
   * Automatically stub out all the child components.
   * @default false
   * @see https://test-utils.vuejs.org/api/#slots
   */
  shallow?: boolean
  /**
   * Renders the mounted component in a component or render function's default slot.
   * @see https://test-utils.vuejs.org/api/#wrapper
   */
  wrapper?: MountingWrapper
}

/**
 * Mounting options for `mount` and `shallowMount`
 */
export interface MountingOptions<Props, Data = {}> extends BaseMountingOptions<
  Props,
  Data
> {
  /**
   * Specify where to mount the component.
   * Can be a valid CSS selector, or an Element connected to the document.
   * @see https://test-utils.vuejs.org/api/#attachTo
   */
  attachTo?: Element | string
}

/**
 * Mounting options for `renderToString`
 */
export interface RenderMountingOptions<
  Props,
  Data = {}
> extends BaseMountingOptions<Props, Data> {
  /**
   * Attach to is not available in SSR mode
   */
  attachTo?: never
}

export type Stub = boolean | Component | Directive
export type Stubs = Record<string, Stub> | Array<string>
export type GlobalMountOptions = {
  /**
   * Installs plugins on the component.
   * @see https://test-utils.vuejs.org/api/#global-plugins
   */
  plugins?: (Plugin | [Plugin, ...any[]])[]
  /**
   * Customizes Vue application global configuration
   * @see https://v3.vuejs.org/api/application-config.html#application-config
   */
  config?: Partial<Omit<AppConfig, 'isNativeTag'>> // isNativeTag is readonly, so we omit it
  /**
   * Applies a mixin for components under testing.
   * @see https://test-utils.vuejs.org/api/#global-mixins
   */
  mixins?: ComponentOptions[]
  /**
   * Mocks a global instance property.
   * This is designed to mock variables injected by third party plugins, not
   * Vue's native properties such as $root, $children, etc.
   * @see https://test-utils.vuejs.org/api/#global-mocks
   */
  mocks?: Record<string, any>
  /**
   * Provides data to be received in a setup function via `inject`.
   * @see https://test-utils.vuejs.org/api/#global-provide
   */
  provide?: Record<any, any>
  /**
   * Registers components globally for components under testing.
   * @see https://test-utils.vuejs.org/api/#global-components
   */
  components?: Record<string, Component | object>
  /**
   * Registers a directive globally for components under testing
   * @see https://test-utils.vuejs.org/api/#global-directives
   */
  directives?: Record<string, Directive>
  /**
   * Stubs a component for components under testing.
   * @default "{ transition: true, 'transition-group': true }"
   * @see https://test-utils.vuejs.org/api/#global-stubs
   */
  stubs?: Stubs
  /**
   * Allows rendering the default slot content, even when using
   * `shallow` or `shallowMount`.
   * @default false
   * @see https://test-utils.vuejs.org/api/#global-renderstubdefaultslot
   */
  renderStubDefaultSlot?: boolean
}

export type VueNode<T extends Node = Node> = T & {
  __vue_app__?: any
  __vueParentComponent?: ComponentInternalInstance
}

export type VueElement = VueNode<Element>

export type DefinedComponent = new (...args: any[]) => any

/** A callable event handler prop, as generated for a declared `emits` entry. */
type EmitHandler = (...args: any[]) => any

/**
 * Event names a component declares via its `emits` option, derived from the
 * `onXxx` handler props Vue generates for them. Components that declare
 * nothing resolve to `string` — the runtime accepts any event name.
 */
export type EmittedEventName<P> = Uncapitalize<
  Exclude<
    Extract<keyof P, `on${Capitalize<string>}`>,
    `onVnode${string}`
  > extends `on${infer Name}`
    ? Name
    : never
>

/**
 * Argument tuple of one emitted event, taken from its `onXxx` handler prop.
 * Falls back to `unknown[]` for events without a typed payload.
 * Checks the props as a whole, without distributing over unions.
 */
export type EmittedArgs<P, N extends string> = [P] extends [
  { [K in `on${Capitalize<N>}`]?: infer Handler }
]
  ? NonNullable<Handler> extends EmitHandler
    ? Parameters<NonNullable<Handler>>
    : unknown[]
  : unknown[]

/**
 * T is a DeepRef if:
 * - It's a Ref itself
 * - It's an array containing a ref at any level
 * - It's an object containing a ref at any level
 */
export type DeepRef<T> =
  T extends Ref<T> ? T : T extends object ? DeepRef<T> : Ref<T>
