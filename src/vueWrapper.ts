import type { App, ComponentPublicInstance, VNode } from 'vue'
import { nextTick, proxyRefs, unref } from 'vue'

import { config } from './config'
import type { EmittedArgs, EmittedEventName } from './types'
import type { VueElement, VueNode } from './types'
import { hasSetupState, mergeDeep } from './utils'
import {
  getRootNodes,
  getVaporRootElement,
  getVaporRootNodes,
  isVaporInstance
} from './utils/getRootNodes'
import {
  emitted,
  listenToNativeEvents,
  removeEventHistory,
  removeNativeEventListeners
} from './emit'
import BaseWrapper from './baseWrapper'
import {
  WrapperType,
  createDOMWrapper,
  registerFactory
} from './wrapperFactory'
import { ShapeFlags } from './utils/vueShared'

// Read model names from their update handlers, not from ordinary props.
// Remap before taking keyof: Vue's generic SFC fallback adds a string index
// signature, which would otherwise hide literal keys such as onUpdate:title.
type ModelProp<Props> = keyof {
  [
    K in keyof Props as K extends `onUpdate:${infer Prop}` ? Prop : never
  ]: unknown
}

// Props as the component's setup() receives them, read from its options
// metadata: defaulted and Boolean props are always set, while a prop declared
// with `default: undefined` keeps `undefined`.
// `$options` can intersect two setup signatures, one of them with untyped
// (`any` or index-signature) props, so both are read and the typed one is kept.
type TypedProps<P> = 0 extends 1 & P
  ? never
  : string extends keyof P
    ? never
    : P
type SetupProps<T extends ComponentPublicInstance> =
  NonNullable<T['$options']['setup']> extends {
    (this: void, props: infer P1, ...args: any[]): any
    (this: void, props: infer P2, ...args: any[]): any
  }
    ? [TypedProps<P1>] extends [never]
      ? [TypedProps<P2>] extends [never]
        ? {}
        : P2
      : P1
    : {}

// Prop types as resolved on the instance: a prop that setup() receives as
// always set (a required prop, a Boolean prop, or one with a defined default)
// is no longer optional. Props that can still be `undefined`, and public-only
// keys such as `key`, keep their original types. The narrowing comes only from
// prop metadata, never from same-named instance members such as setup
// bindings, which are independent of the prop.
export type ResolvedProps<T extends ComponentPublicInstance> = T['$props'] & {
  [
    K in Extract<
      keyof T['$props'],
      keyof SetupProps<T>
    > as undefined extends SetupProps<T>[K] ? never : K
  ]-?: SetupProps<T>[K]
}

declare const allProps: unique symbol

/**
 * Creates a proxy around the VM instance.
 * This proxy returns the value from the setupState if there is one, or the one from the VM if not.
 * See https://github.com/vuejs/core/issues/7103
 */
function createVMProxy<T extends ComponentPublicInstance>(
  vm: T,
  setupState: Record<string, any>
): T {
  return new Proxy(vm, {
    get(vm, key, receiver) {
      if (vm.$.exposeProxy && key in vm.$.exposeProxy) {
        // first if the key is exposed in exposeProxy
        return Reflect.get(vm.$.exposeProxy, key, receiver)
      } else if (vm.$.exposed && key in vm.$.exposed) {
        // Vue only creates exposeProxy lazily (template ref or directive),
        // so a component can expose an API while exposeProxy is still null.
        // See https://github.com/vuejs/test-utils/issues/2591
        return unref(Reflect.get(vm.$.exposed, key, receiver))
      } else if (key in setupState) {
        // third if the key is acccessible from the setupState
        return Reflect.get(setupState, key, receiver)
      } else if (key in vm.$.appContext.config.globalProperties) {
        // fourth if the key is a global property
        return Reflect.get(
          vm.$.appContext.config.globalProperties,
          key,
          receiver
        )
      } else if (key in vm) {
        return Reflect.get(vm, key)
      } else {
        // vm.$.ctx is the internal context of the vm
        // with all variables, methods and props
        return (vm as any).$.ctx[key]
      }
    },
    set(vm, key, value, receiver) {
      if (key in setupState) {
        return Reflect.set(setupState, key, value, receiver)
      } else {
        return Reflect.set(vm, key, value, receiver)
      }
    },
    has(vm, property) {
      return Reflect.has(setupState, property) || Reflect.has(vm, property)
    },
    defineProperty(vm, key, attributes) {
      if (key in setupState) {
        return Reflect.defineProperty(setupState, key, attributes)
      } else {
        return Reflect.defineProperty(vm, key, attributes)
      }
    },
    getOwnPropertyDescriptor(vm, property) {
      if (property in setupState) {
        return Reflect.getOwnPropertyDescriptor(setupState, property)
      } else {
        return Reflect.getOwnPropertyDescriptor(vm, property)
      }
    },
    deleteProperty(vm, property) {
      if (property in setupState) {
        return Reflect.deleteProperty(setupState, property)
      } else {
        return Reflect.deleteProperty(vm, property)
      }
    }
  })
}

export class VueWrapper<
  VM = unknown,
  T extends ComponentPublicInstance = VM & ComponentPublicInstance
> extends BaseWrapper<Node> {
  private readonly componentVM: T
  private readonly rootVM: ComponentPublicInstance | undefined | null
  private readonly __app: App | null
  private readonly __setProps:
    | ((props: Record<string, unknown>) => void)
    | undefined

  constructor(
    app: App | null,
    vm: T,
    setProps?: (props: Record<string, unknown>) => void
  ) {
    super(vm?.$el)
    this.__app = app
    // root is null on functional components
    this.rootVM = vm?.$root
    // `vm.$.setupState` is what the template has access to
    // so even if the component is closed (as they are by default for `script setup`)
    // a test will still be able to do something like
    // `expect(wrapper.vm.count).toBe(1)`
    // if we return it as `vm`
    // This does not work for functional components though (as they have no vm)
    // or for components with a setup that returns a render function (as they have an empty proxy)
    // in both cases, we return `vm` directly instead — unless the component
    // used expose()/defineExpose(), so findComponent() can still read those
    // properties when Vue has not created exposeProxy (issue #2591)
    if (hasSetupState(vm)) {
      this.componentVM = createVMProxy<T>(vm, vm.$.setupState)
    } else if (vm?.$?.exposed) {
      this.componentVM = createVMProxy<T>(vm, {})
    } else {
      this.componentVM = vm
    }
    this.__setProps = setProps

    if (this.vm) {
      listenToNativeEvents(this.vm, this.getRootNodes())
    }

    config.plugins.VueWrapper.extend(this)
  }

  private getRootElement(subTree: VNode): T['$el'] {
    // A fragment has no single root element; use the wrapper's DOM parent.
    if (subTree.shapeFlag === ShapeFlags.ARRAY_CHILDREN) {
      return this.parentElement
    }
    if (subTree.suspense?.activeBranch) {
      return this.getRootElement(subTree.suspense.activeBranch)
    }
    if (subTree.shapeFlag & ShapeFlags.COMPONENT) {
      if (isVaporInstance(subTree.component)) {
        return (
          getVaporRootElement(getVaporRootNodes(subTree.component)) ??
          this.vm.$el
        )
      }
      if (subTree.component?.subTree) {
        return this.getRootElement(subTree.component.subTree)
      }
      if (subTree.shapeFlag & ShapeFlags.ARRAY_CHILDREN) {
        return this.parentElement
      }
    }
    return this.vm.$el
  }

  // Not part of the public API, but @testing-library/vue reads it to unwrap
  // the container that mount() creates.
  private get parentElement(): VueElement {
    return this.vm.$el.parentElement
  }

  protected getRootNodes(): VueNode[] {
    return getRootNodes(this.vm.$.vnode)
  }

  getCurrentComponent() {
    return this.vm.$
  }

  exists() {
    return !this.getCurrentComponent().isUnmounted
  }

  get element(): T['$el'] {
    return this.getRootElement(this.vm.$.subTree)
  }

  get vm(): T {
    return this.componentVM
  }

  // A shared constraint keeps the getter callable on mixed wrapper types.
  // Infer the selector for valid keys; expose the full key union to the editor.
  props<Selector extends PropertyKey = typeof allProps>(
    ...args:
      | (typeof allProps extends Selector ? [] : never)
      | [
          selector:
            | (Selector & keyof T['$props'])
            | (Selector extends keyof T['$props']
                ? Selector
                : keyof T['$props'])
        ]
  ): (ResolvedProps<T> &
    Record<PropertyKey, unknown> & {
      [allProps]: ResolvedProps<T>
    })[Selector]
  props<Selector extends keyof ResolvedProps<T>>(
    selector?: Selector
  ): ResolvedProps<T> | ResolvedProps<T>[Selector] {
    const props = this.componentVM.$props as ResolvedProps<T>
    return selector ? props[selector] : props
  }

  emitted<N extends EmittedEventName<T['$props']>>(
    eventName: N
  ): undefined | EmittedArgs<T['$props'], N>[]
  emitted<T2 = unknown>(): Record<string, T2[]>
  emitted<T2 = unknown[]>(eventName: string): undefined | T2[]
  emitted<T2 = unknown>(
    eventName?: string
  ): undefined | T2[] | Record<string, T2[]> {
    return emitted(this.vm, eventName)
  }

  emit<N extends EmittedEventName<T['$props']> | (string & {})>(
    eventName: N,
    ...args: EmittedArgs<T['$props'], N>
  ): Promise<void>
  emit(eventName: string, ...args: unknown[]): Promise<void> {
    this.vm.$emit(eventName, ...args)
    return nextTick()
  }

  isVisible(): boolean {
    const domWrapper = createDOMWrapper(this.element)
    return domWrapper.isVisible()
  }

  /*
   * Depending on how the component was defined, data can live in different places.
   * Vue sets some default placeholder in all the locations however, so we cannot
   * just check if the data object exists or not.
   *
   * - <script setup>: data lives in setupState, marked with __isScriptSetup
   * - setup() function: data lives in setupState, not marked with __isScriptSetup
   * - Options API data(): data lives in $data, proxied through $data; setupState exists but is frozen
   * - Mixed API (setup() + data()): setupState is unfrozen (has setup() returns) AND $data exists.
   *   Each key must be routed individually — keys present in $data go there, the rest go to setupState.
   */
  setData(data: Record<string, unknown>): Promise<void> {
    // @ts-expect-error
    if (this.componentVM.$.setupState.__isScriptSetup) {
      // data from <script setup>
      // @ts-expect-error
      mergeDeep(this.componentVM.$.setupState, data)
      // @ts-expect-error
    } else if (!Object.isFrozen(this.componentVM.$.setupState)) {
      // data from setup() function — may also have data() properties in mixed-API components,
      // so route each key to wherever it actually lives
      for (const [key, value] of Object.entries(data)) {
        if (key in (this.componentVM.$data as Record<string, unknown>)) {
          mergeDeep(this.componentVM.$data, { [key]: value })
        } else {
          // @ts-expect-error
          mergeDeep(proxyRefs(this.componentVM.$.setupState), { [key]: value })
        }
      }
    } else {
      // data when using data: {...} in the object api
      mergeDeep(this.componentVM.$data, data)
    }
    return nextTick()
  }

  setProps(props: Partial<T['$props']>): Promise<void> {
    // if this VM's parent is not the root or if setProps does not exist, error out
    if (this.vm.$parent !== this.rootVM || !this.__setProps) {
      throw Error('You can only use setProps on your mounted component')
    }
    this.__setProps(props)
    return nextTick()
  }

  // Keep the string fallback for dynamic or undeclared models. The intersection
  // preserves the literal names for completions instead of collapsing to string.
  setValue(
    value: unknown,
    prop?: ModelProp<T['$props']> | (string & {})
  ): Promise<void> {
    const propEvent = prop || 'modelValue'
    this.vm.$emit(`update:${propEvent}`, value)
    return this.vm.$nextTick()
  }

  unmount() {
    // preventing dispose of child component
    if (!this.__app) {
      throw new Error(
        `wrapper.unmount() can only be called by the root wrapper`
      )
    }

    try {
      this.__app.unmount()
    } finally {
      // A throwing lifecycle hook can prevent component listener cleanup.
      removeNativeEventListeners(this.vm)
      // the emit recorder is still active while unmounting, so clear the
      // history afterwards to also drop events emitted by unmount hooks
      removeEventHistory(this.vm)
    }
  }
}

registerFactory(
  WrapperType.VueWrapper,
  (app, vm, setProps) => new VueWrapper<typeof vm>(app, vm, setProps)
)
