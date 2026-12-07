import type { ComponentOptions, VNodeTypes } from 'vue'
import { isFunctionalComponent, isObjectComponent } from '../utils'
import { matchName } from './matchName'
import {
  isLegacyExtendedComponent,
  unwrapLegacyVueExtendComponent
} from './vueCompatSupport'

export const getComponentNameInSetup = (
  instance: any | null,
  type: VNodeTypes,
  requestedName?: string
): string | undefined => {
  const state = instance?.setupState
  if (!state) return
  // The compiler marks retained script-setup bindings. Some imports are
  // accessors rather than stored values, so descriptors alone can miss them.
  const scriptSetup =
    Object.getOwnPropertyDescriptor(state, '__isScriptSetup')?.value === true
  return Object.keys(state).find(key => {
    if (requestedName !== undefined && !matchName(requestedName, key)) {
      return false
    }
    const binding = Object.getOwnPropertyDescriptor(state, key)
    // Invoke a getter only for a matching name query on script-setup state.
    // Unfiltered discovery and stubbing inspect values without running getters.
    return (
      binding?.value === type ||
      (requestedName !== undefined &&
        scriptSetup &&
        binding?.get?.call(state) === type)
    )
  })
}

export const getComponentNameInRegistry = (
  registry: Record<string, unknown> | undefined,
  type: VNodeTypes,
  requestedName?: string
): string | undefined => {
  // One definition may have several aliases. In a name query, skip aliases
  // that don't match the query instead of returning the first identity match.
  // Callers that only need a registration name still use the first match.
  for (const key in registry) {
    if (
      (requestedName === undefined || matchName(requestedName, key)) &&
      registry[key] === type
    ) {
      return key
    }
  }
}

export const getComponentRegisteredName = (
  instance: { type: object; parent: object | null } | null,
  type: VNodeTypes,
  requestedName?: string
): string | null => {
  if (!instance || !instance.parent) return null

  // Preserve VTU's lookup order: check the component's local registry, then
  // the parent's setup bindings for a retained script-setup import.
  // Both checks use the same requested name so an unrelated local alias
  // cannot hide a matching import alias.
  return (
    getComponentNameInRegistry(
      (instance.type as ComponentOptions).components,
      type,
      requestedName
    ) ??
    (getComponentNameInSetup(instance.parent, type, requestedName) || null)
  )
}

export const getComponentName = (
  instance: any | null,
  type: VNodeTypes
): string => {
  if (isObjectComponent(type)) {
    // VDOM callers can supply setup state to infer a binding name. Native
    // Vapor discovery passes null to check the definition's own name first.
    // __name is the compiler-inferred SFC name, including for auto-imports.
    return (
      getComponentNameInSetup(instance, type) || type.name || type.__name || ''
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
