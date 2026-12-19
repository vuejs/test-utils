import type { ComponentInternalInstance, VNodeTypes } from 'vue'
import { isFunctionalComponent, isObjectComponent } from '../utils'
import {
  isLegacyExtendedComponent,
  unwrapLegacyVueExtendComponent
} from './vueCompatSupport'

export const getComponentNameInSetup = (
  instance: any | null,
  type: VNodeTypes
): string | undefined =>
  Object.keys(instance?.setupState || {}).find(
    key =>
      Object.getOwnPropertyDescriptor(instance.setupState, key)?.value === type
  )

type ComponentNameInSetupResolver = typeof getComponentNameInSetup

// Vue sets subTree after the first render. Share the initial scan across
// its distinct vnode types and resolve newly seen types live after that.
export const createCachedComponentNameInSetupResolver =
  (): ComponentNameInSetupResolver => {
    const cache = new WeakMap<
      ComponentInternalInstance,
      { setupState: object; names: Map<unknown, string> }
    >()

    return (
      instance: (ComponentInternalInstance & { setupState?: object }) | null,
      type
    ) => {
      if (!instance?.setupState) return undefined

      const { setupState } = instance
      if (instance.subTree) {
        cache.delete(instance)
        return getComponentNameInSetup(instance, type)
      }

      let entry = cache.get(instance)
      if (!entry || entry.setupState !== setupState) {
        const names = new Map<unknown, string>()
        for (const key of Object.keys(setupState)) {
          const value = Object.getOwnPropertyDescriptor(setupState, key)?.value
          if (!names.has(value)) {
            names.set(value, key)
          }
        }
        entry = { setupState, names }
        cache.set(instance, entry)
      }

      return entry.names.get(type)
    }
  }

export const getComponentRegisteredName = (
  instance: ComponentInternalInstance | null,
  type: VNodeTypes
): string | null => {
  if (!instance || !instance.parent) return null

  // try to infer the name based on local resolution
  const registry = (instance.type as any).components
  for (const key in registry) {
    if (registry[key] === type) {
      return key
    }
  }

  // try to retrieve name imported in script setup
  return getComponentNameInSetup(instance.parent, type) || null
}

export const getComponentName = (
  instance: any | null,
  type: VNodeTypes,
  resolveComponentNameInSetup: ComponentNameInSetupResolver = getComponentNameInSetup
): string => {
  if (isObjectComponent(type)) {
    return (
      // If the component we stub is a script setup component and is automatically
      // imported by unplugin-vue-components we can only get its name through
      // the `__name` property.
      resolveComponentNameInSetup(instance, type) ||
      type.name ||
      type.__name ||
      ''
    )
  }

  if (isLegacyExtendedComponent(type)) {
    return unwrapLegacyVueExtendComponent(type).name || ''
  }

  if (isFunctionalComponent(type)) {
    return type.displayName || type.name
  }

  return ''
}
