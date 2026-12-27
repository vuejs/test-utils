import type {
  Component,
  ComponentPublicInstance,
  DefineComponent,
  DirectiveModifiers,
  VNode
} from 'vue'
import type {
  ComponentExposed,
  ComponentProps,
  ComponentSlots
} from 'vue-component-type-helpers'
import { createInstance } from './createInstance'
import { attachVaporEmitListener } from './emit'
import { rendersVapor } from './stubs'
import type { GlobalMountOptions, MountingOptions } from './types'
import { trackInstance } from './utils/autoUnmount'
import type { VueWrapper } from './vueWrapper'
import { createVueWrapper } from './wrapperFactory'
import {
  type VaporExposed,
  type VaporResolvedProps,
  VaporWrapper
} from './vaporWrapper'

type ShimSlotReturnType<T> = T extends (...args: infer P) => any
  ? (...args: P) => any
  : never

type WithArray<T> = T | T[]

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type ComponentData<T> = T extends { data?(...args: any): infer D } ? D : {}

// Keep the Vapor directive signature structural for Vue 3.5 consumers.
type VaporDirective = (
  el: any,
  getter?: () => any,
  arg?: () => any,
  modifiers?: DirectiveModifiers
) => (() => void) | void

// Vapor instances expose `slots`, where VDOM instances expose `$slots`.
type MountedSlots<T> = T extends new (...args: any) => {
  vapor: true
  slots: infer S
}
  ? NonNullable<S>
  : ComponentSlots<T>

type ComponentMountingSlots<S> = {
  [K in keyof S]?: WithArray<
    | ShimSlotReturnType<S[K]>
    | string
    | VNode
    | (new () => any)
    | { template: string }
  >
}

export type ComponentMountingOptions<
  T,
  P extends ComponentProps<T> = ComponentProps<T>
> = Omit<MountingOptions<P, ComponentData<T>>, 'slots'> & {
  experimentalVapor?: false
  slots?: ComponentMountingSlots<ComponentSlots<T>>
} & Record<string, unknown>

type VaporMountingOptions<T, P> = Pick<
  MountingOptions<P>,
  'attachTo' | 'attrs' | 'props' | 'propsData'
> & {
  data?: never
  experimentalVapor: true
  shallow?: boolean
  slots?: ComponentMountingSlots<MountedSlots<T>>
  global?: Pick<
    GlobalMountOptions,
    'plugins' | 'config' | 'provide' | 'components'
  > & {
    directives?: Record<string, VaporDirective>
    mixins?: never
    mocks?: never
    stubs?: Record<string, Component | boolean> | string[]
  }
}

export type MountComponent<T> = T extends
  | ((...args: any) => any)
  | (new (...args: any) => any)
  ? T
  : T extends { props?: infer Props }
    ? DefineComponent<
        Props extends Readonly<(infer PropNames)[]> | (infer PropNames)[]
          ? { [key in PropNames extends string ? PropNames : string]?: any }
          : Props
      >
    : DefineComponent

// A single signature instead of a separate Vapor overload, so that an invalid
// option is reported on the option itself, not as "No overload matches this
// call". `V` is inferred from `experimentalVapor`; `false extends V` keeps
// `any` options on the VDOM wrapper.
export function mount<
  T,
  C = MountComponent<T>,
  P extends ComponentProps<C> = ComponentProps<C>,
  V extends boolean = false
>(
  originalComponent: T,
  // the bare `P` lets TypeScript infer a union of props objects as a whole
  options?: (false extends V
    ? ComponentMountingOptions<C, P>
    : VaporMountingOptions<C, P>) & { experimentalVapor?: V; props?: P | null }
): false extends V
  ? VueWrapper<
      ComponentProps<C> & ComponentData<C> & ComponentExposed<C>,
      ComponentPublicInstance<
        ComponentProps<C>,
        ComponentData<C> &
          ComponentExposed<C> &
          Omit<P, keyof ComponentProps<C>>
      >
    >
  : VaporWrapper<VaporExposed<C>, ComponentProps<C>, VaporResolvedProps<C>>

// implementation
export function mount(
  inputComponent: any,
  options?: ComponentMountingOptions<any, any> | VaporMountingOptions<any, any>
): VueWrapper<any> | VaporWrapper<any, any> {
  // Registration treats directives opaquely; Vue invokes their renderer-specific signature.
  const { app, props, componentRef } = createInstance(
    inputComponent,
    options as MountingOptions<any> | undefined
  )

  const setProps = (newProps: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(newProps)) {
      props[k] = v
    }
  }

  // mount the app!
  const el = document.createElement('div')

  if (options?.attachTo) {
    let to: Element | null
    if (typeof options.attachTo === 'string') {
      to = document.querySelector(options.attachTo)
      if (!to) {
        throw new Error(
          `Unable to find the element matching the selector ${options.attachTo} given as the \`attachTo\` option`
        )
      }
    } else {
      to = options.attachTo
    }

    to.appendChild(el)
    const removeContainer = () => {
      // The wrapper may already have been manually unmounted before auto-unmount
      // runs, so the container can already be removed from its parent.
      if (el.parentNode === to) {
        to.removeChild(el)
      }
    }
    if (app.onUnmount) {
      app.onUnmount(removeContainer)
    } else {
      // app.onUnmount is only available since Vue 3.5
      const unmount = app.unmount
      app.unmount = () => {
        try {
          unmount()
        } finally {
          removeContainer()
        }
      }
    }
  }

  // Workaround for https://github.com/vuejs/core/issues/7020
  const originalErrorHandler = app.config.errorHandler

  const errorsOnMount: unknown[] = []
  app.config.errorHandler = (err, instance, info) => {
    errorsOnMount.push(err)

    return originalErrorHandler?.(err, instance, info)
  }

  // Native mounts and VDOM mounts with interop both need the shared bridge:
  // Vue reloads the DevTools hook whenever any Vapor app is created. Any
  // plugin can install interop, so check the app rather than the options.
  let releaseVaporHook: (() => void) | undefined
  const restoreErrorHandler = () => {
    app.config.errorHandler = originalErrorHandler
  }
  // wrap errorHandler -> attach Vapor bridge -> app.mount -> restore errorHandler -> create wrapper
  //                      '----------- throws -----------'    '--------- fails or throws ----------'
  //                      release bridge, remove el,          failAfterMount: app.unmount()
  //                      restore config, rethrow             (releases bridge), remove el, rethrow
  let vm: ReturnType<typeof app.mount>
  try {
    // Inside the try, so a failed setup still restores app.config.
    if (!componentRef || rendersVapor(app)) {
      releaseVaporHook = attachVaporEmitListener(app)
    }
    vm = app.mount(el)
  } catch (error) {
    // A failed mount may never reach app.unmount(), which normally releases it.
    releaseVaporHook?.()
    el.remove()
    try {
      restoreErrorHandler()
    } catch {
      // A plugin can freeze app.config; keep the mount error.
    }
    throw error
  }

  const failAfterMount = (error: unknown): never => {
    try {
      app.unmount()
    } catch {
      // A teardown error must not replace the original mount error.
    } finally {
      el.remove()
    }
    throw error
  }

  try {
    restoreErrorHandler()
  } catch (error) {
    // A plugin can freeze app.config after mounting. Unmounting removes the
    // DOM and releases global state, which this failed mount must not keep.
    failAfterMount(error)
  }

  if (errorsOnMount.length) {
    // Vue finished mounting despite the captured error, so tear down the app.
    failAfterMount(errorsOnMount[0])
  }

  if (!componentRef) {
    try {
      const wrapper = new VaporWrapper(app, vm, el, setProps)
      trackInstance(wrapper)
      return wrapper
    } catch (error) {
      // Wrapper extensions run after Vue has mounted the app.
      return failAfterMount(error)
    }
  }

  const appRef = componentRef.value! as ComponentPublicInstance
  // we add `hasOwnProperty` so Jest can spy on the proxied vm without throwing
  // note that this is not necessary with Jest v27+ or Vitest, but is kept for compatibility with older Jest versions
  if (!app.hasOwnProperty) {
    appRef.hasOwnProperty = property => {
      return Reflect.has(appRef, property)
    }
  }
  let wrapper: ReturnType<typeof createVueWrapper>
  try {
    wrapper = createVueWrapper(app, appRef, setProps)
  } catch (error) {
    // Unmounting releases the shared DevTools bridge an interop mount holds.
    if (releaseVaporHook) failAfterMount(error)
    throw error
  }
  trackInstance(wrapper)
  return wrapper
}

export function shallowMount<
  T,
  C = MountComponent<T>,
  P extends ComponentProps<C> = ComponentProps<C>,
  V extends boolean = false
>(
  component: T,
  options?: (false extends V
    ? ComponentMountingOptions<C, P>
    : VaporMountingOptions<C, P>) & { experimentalVapor?: V; props?: P | null }
) {
  // Spreading a conditional type loses the branch, but both allow `shallow`.
  return mount<T, C, P, V>(component, {
    ...options,
    shallow: true
  } as NonNullable<typeof options>)
}
