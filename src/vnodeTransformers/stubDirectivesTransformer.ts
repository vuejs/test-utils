import type { ConcreteComponent } from 'vue'
import type { Stub, VaporDirective, VaporDirectiveStub } from '../types'
import { isObjectComponent, isVaporDirectiveStub } from '../utils'
import { matchName } from '../utils/matchName'
import type { VTUVNodeTypeTransformer } from './util'

export type DirectiveReplacement = Exclude<Stub, false | VaporDirectiveStub>

interface CreateDirectivesTransformerConfig {
  directives: Record<string, DirectiveReplacement | VaporDirectiveStub>
  patchVapor?: ReturnType<typeof createDirectiveStubPatcher>
}

const noop = () => {}
export function createDirectiveStubPatcher(
  directives: Record<string, DirectiveReplacement>
) {
  const stubNames = Object.keys(directives)
  // `vMyDirective` stubs the `v-my-directive` directive, which Vue resolves
  // from a `myDirective`, `MyDirective` or `my-directive` registration
  return (
    registry: Record<string, unknown> = {},
    fallback: Record<string, unknown> = {}
  ) => {
    if (!stubNames.length) return
    const localNames = Object.keys(registry)
    // Adding an app entry to the local registry must not shadow a local alias.
    const names = localNames.concat(
      Object.keys(fallback).filter(name =>
        localNames.every(local => !matchName(name, local))
      )
    )
    const replacements = names.flatMap(name => {
      const stubName = stubNames.find(key => matchName(name, key))
      if (!stubName) return []
      const stub = directives[stubName]!
      return [[name, stub === true ? noop : stub] as const]
    })
    if (replacements.length) return Object.fromEntries(replacements)
  }
}

export function createStubDirectivesTransformer({
  directives = {},
  // VDOM-rooted mounts pass the merged stubs, so only `true` and explicitly
  // tagged Vapor functions are safe to use on a Vapor child from this list.
  // Native roots pass a VDOM-only list here and supply their own Vapor patcher
  // to reuse mount-local Vapor functions and resolve app-level directives.
  patchVapor = createDirectiveStubPatcher(
    Object.fromEntries(
      Object.entries(directives).flatMap<
        readonly [string, VaporDirective | true]
      >(([name, stub]) => {
        if (isVaporDirectiveStub(stub)) return [[name, stub.vapor] as const]
        return stub === true ? [[name, stub] as const] : []
      })
    )
  )
}: CreateDirectivesTransformerConfig): VTUVNodeTypeTransformer {
  const patchVdom = createDirectiveStubPatcher(
    Object.fromEntries(
      Object.entries(directives).filter(
        ([, stub]) => !isVaporDirectiveStub(stub)
      )
    )
  )
  // Vue remounts a component when its type changes, so always return the same one
  const patchedTypes: WeakMap<object, ConcreteComponent> = new WeakMap()

  return function directivesTransformer(type) {
    if (isObjectComponent(type)) {
      const cachedType = patchedTypes.get(type)
      if (cachedType) return cachedType

      const replacementDirectives = Reflect.get(type, '__vapor')
        ? patchVapor(type.directives)
        : patchVdom(type.directives)
      if (!replacementDirectives) return type

      const patchedType: ConcreteComponent = {
        ...type,
        // Vue's component types describe VDOM directives only. The renderer
        // check above also lets us write Vapor functions to this registry.
        directives: {
          ...type.directives,
          ...replacementDirectives
        } as NonNullable<typeof type.directives>
      }
      patchedTypes.set(type, patchedType)
      return patchedType
    }

    return type
  }
}
