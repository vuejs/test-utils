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

// Stub resolution is fixed once a vnode type has been transformed, so the
// reverse lookup can be indexed once per rendering instance in that context.
// `findComponent` keeps using the uncached resolver above because setup state
// can be mutated after mount.
export const createCachedComponentNameInSetupResolver =
  (): ComponentNameInSetupResolver => {
    const cache = new WeakMap<object, Map<unknown, string>>()

    return (instance, type) => {
      if (!instance?.setupState) return undefined

      let names = cache.get(instance)
      if (!names) {
        names = new Map()
        for (const key of Object.keys(instance.setupState)) {
          const value = Object.getOwnPropertyDescriptor(
            instance.setupState,
            key
          )?.value
          if (!names.has(value)) {
            names.set(value, key)
          }
        }
        cache.set(instance, names)
      }

      return names.get(type)
    }
  }

export const getComponentRegisteredName = (
  instance: ComponentInternalInstance | null,
  type: VNodeTypes,
  resolveComponentNameInSetup: ComponentNameInSetupResolver = getComponentNameInSetup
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
  return resolveComponentNameInSetup(instance.parent, type) || null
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
