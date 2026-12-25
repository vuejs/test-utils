import * as Vue from 'vue'
import { toRaw } from 'vue'
import type { ComponentOptions } from 'vue'

function hasOwnProperty<O extends object, P extends PropertyKey>(
  obj: O,
  prop: P
): obj is O & Record<P, unknown> {
  // eslint-disable-next-line no-prototype-builtins
  return obj.hasOwnProperty(prop)
}

function isCompatEnabled(key: string): boolean {
  return (Vue as any).compatUtils?.isCompatEnabled(key) ?? false
}

export function isLegacyExtendedComponent(component: unknown): component is {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  (): Function
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  super: Function
  options: ComponentOptions
} {
  if (!isCompatEnabled('GLOBAL_EXTEND') || typeof component !== 'function') {
    return false
  }

  return (
    hasOwnProperty(component, 'super') &&
    (component.super as any).extend({}).super === component.super
  )
}

export function unwrapLegacyVueExtendComponent<T>(
  selector: T
): T | ComponentOptions {
  return isLegacyExtendedComponent(selector) ? selector.options : selector
}

/**
 * Returns the object identifying a component, as the same definition can also
 * be held through a reactive proxy or a legacy `Vue.extend` constructor
 */
export function toComponentDefinition<T>(component: T): T | ComponentOptions {
  return unwrapLegacyVueExtendComponent(toRaw(component))
}

export function isLegacyFunctionalComponent(component: unknown): boolean {
  return Boolean(
    component &&
    typeof component === 'object' &&
    hasOwnProperty(component, 'functional') &&
    component.functional
  )
}
