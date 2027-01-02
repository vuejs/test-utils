import { isComponent, isObject } from '../utils'
import { registerStub } from '../stubs'
import * as Vue from 'vue'
import { getCurrentInstance, transformVNodeArgs } from 'vue'
import type { App, Component, ConcreteComponent } from 'vue'

type VNodeArgsTransformerFn = NonNullable<
  Parameters<typeof transformVNodeArgs>[0]
>
type TransformVNodeArgs = Parameters<VNodeArgsTransformerFn>
type VNodeTransformerArgsType = TransformVNodeArgs[0]
type InstanceArgsType = TransformVNodeArgs[1]
type VNodeTransformerInputType = VNodeTransformerArgsType[0]

type InteropOwner = NonNullable<InstanceArgsType> & {
  vapor?: boolean
  slotOwner?: InteropOwner | null
}

type ExtractComponentTypes<T> = T extends ConcreteComponent ? T : never

type VNodeTransformerInputComponentType =
  ExtractComponentTypes<VNodeTransformerInputType>

export type VTUVNodeTypeTransformer = (
  inputType: VNodeTransformerInputComponentType,
  instance: InstanceArgsType
) => VNodeTransformerInputComponentType

export const isTeleport = (type: any): boolean => type.__isTeleport
export const isKeepAlive = (type: any): boolean => type.__isKeepAlive

// `transformVNodeArgs` is global and keeps only the last transformer, which would
// also apply to wrappers mounted earlier and to apps not created by VTU (e.g. a
// plain `createApp` or `createSSRApp` later in the same test file). Instead, a
// single dispatcher applies the transformer of the app being rendered.
// See https://github.com/vuejs/test-utils/issues/2675
const appTransformers = new WeakMap<App, VNodeArgsTransformerFn>()
let lastTransformer: VNodeArgsTransformerFn | undefined
const dispatchVNodeTransformer: VNodeArgsTransformerFn = (args, instance) => {
  // vnodes created in `setup` have no rendering instance
  const vdomOwner = instance ?? getCurrentInstance()
  // Vapor render effects set Vue's live currentInstance, which
  // getCurrentInstance() excludes. Vue 3.5 doesn't export this binding.
  const current =
    instance || !('currentInstance' in Vue)
      ? undefined
      : (Reflect.get(Vue, 'currentInstance') as InteropOwner | null)
  const slotOwner = current?.slotOwner
  let vaporOwner = !vdomOwner && current?.vapor ? current : null
  // A forwarded slot keeps its author's aliases and stubs, even across apps.
  if (slotOwner?.vapor) vaporOwner = slotOwner
  const owner = vaporOwner ?? vdomOwner
  // vnodes created outside of any component (event handlers, async callbacks)
  // still go through the transformer of the last mounted wrapper
  const transformer = owner
    ? owner.appContext.app && appTransformers.get(owner.appContext.app)
    : lastTransformer
  return transformer ? transformer(args, instance ?? vaporOwner) : args
}

export const installVNodeTransformer = (
  app: App,
  transformer: VNodeArgsTransformerFn,
  useAsFallback = true
): void => {
  appTransformers.set(app, transformer)
  if (useAsFallback) lastTransformer = transformer
  transformVNodeArgs(dispatchVNodeTransformer)
}

export interface RootComponents {
  // Component which has been passed to mount. For functional components it contains a wrapper
  component?: Component
  // If component is functional then contains the original component otherwise empty
  functional?: Component
}
export const isRootComponent = (
  rootComponents: RootComponents,
  type: VNodeTransformerInputComponentType,
  instance: InstanceArgsType
): boolean =>
  !!(
    !instance ||
    // Don't stub mounted component on root level
    (rootComponents.component === type && !instance?.parent) ||
    // Don't stub component with compat wrapper
    (rootComponents.functional && rootComponents.functional === type)
  )

export const createVNodeTransformer = ({
  transformers,
  vaporApp
}: {
  transformers: VTUVNodeTypeTransformer[]
  vaporApp?: App
}): VNodeArgsTransformerFn => {
  // Transformed types, keyed by the instance that rendered them. The same
  // component can be stubbed differently in each parent, as its name depends on
  // how the parent registers or imports it.
  // Types the transformers left untouched are cached as well: resolving the name
  // of a type scans the component registry and `setupState` of the rendering
  // instance, and the `setupState` of its parent -- costly when a
  // `<script setup>` component exposes all its bindings there.
  // See https://github.com/vuejs/test-utils/issues/2986
  const transformationCache: WeakMap<
    NonNullable<InstanceArgsType>,
    WeakMap<
      VNodeTransformerInputComponentType,
      VNodeTransformerInputComponentType
    >
  > = new WeakMap()

  return (args: VNodeTransformerArgsType, instance: InstanceArgsType) => {
    const [originalType, props, children, ...restVNodeArgs] = args

    if (!isComponent(originalType)) {
      return [originalType, props, children, ...restVNodeArgs]
    }

    const componentType: VNodeTransformerInputComponentType = originalType

    const cachedTransformation =
      instance && transformationCache.get(instance)?.get(componentType)
    if (
      cachedTransformation &&
      // A stubbed Teleport/KeepAlive also needs its children transformed below
      (cachedTransformation === originalType ||
        (!isTeleport(originalType) && !isKeepAlive(originalType)))
    ) {
      return [cachedTransformation, props, children, ...restVNodeArgs]
    }

    const transformedType = transformers.reduce(
      (type, transformer) => transformer(type, instance),
      componentType
    )

    if (instance) {
      let transformations = transformationCache.get(instance)
      if (!transformations) {
        transformations = new WeakMap()
        transformationCache.set(instance, transformations)
      }
      transformations.set(componentType, transformedType)
    }

    if (originalType !== transformedType) {
      const replacement = { source: originalType, stub: transformedType }
      registerStub(replacement, vaporApp)
      // https://github.com/vuejs/test-utils/issues/1829 & https://github.com/vuejs/test-utils/issues/1888
      // Teleport/KeepAlive should return child nodes as a function
      if (isTeleport(originalType) || isKeepAlive(originalType)) {
        // the patch flag was compiled for Teleport/KeepAlive, not for a stub
        // rendering the children as a slot: bail out of optimized patching so
        // the stub updates them on re-render
        const [, ...rest] = restVNodeArgs
        // slots compiled from JSX or written as `h(Teleport, props, { default })`
        // are passed as they are
        const slots =
          typeof children === 'function' ||
          (isObject(children) && !Array.isArray(children))
            ? children
            : () => children
        return [transformedType, props, slots, -2 /* BAIL */, ...rest]
      }
    }
    return [transformedType, props, children, ...restVNodeArgs]
  }
}
