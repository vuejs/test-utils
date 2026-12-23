import type { ConcreteComponent, Directive } from 'vue'
import { isObjectComponent } from '../utils'
import { matchName } from '../utils/matchName'
import type { VTUVNodeTypeTransformer } from './util'

interface CreateDirectivesTransformerConfig {
  directives: Record<string, Directive | true>
}

const noop = () => {}
export function createStubDirectivesTransformer({
  directives = {}
}: CreateDirectivesTransformerConfig): VTUVNodeTypeTransformer {
  const stubNames = Object.keys(directives)
  if (stubNames.length === 0) {
    return type => type
  }

  // `vMyDirective` stubs the `v-my-directive` directive, which Vue resolves
  // from a `myDirective`, `MyDirective` or `my-directive` registration
  const findStubName = (registeredName: string) =>
    stubNames.find(stubName => matchName(registeredName, stubName))

  // Vue remounts a component when its type changes, so always return the same one
  const patchedTypes: WeakMap<object, ConcreteComponent> = new WeakMap()

  return function directivesTransformer(type) {
    if (isObjectComponent(type) && type.directives) {
      const cachedType = patchedTypes.get(type)
      if (cachedType) return cachedType

      // We want to change component types as rarely as possible
      // So first we check if there are any directives we should stub
      const directivesToPatch = Object.keys(type.directives).flatMap(name => {
        const stubName = findStubName(name)
        return stubName ? [[name, stubName] as const] : []
      })

      if (!directivesToPatch.length) {
        return type
      }

      const replacementDirectives = Object.fromEntries(
        directivesToPatch.map(([name, stubName]) => {
          const directive = directives[stubName]!

          return [name, typeof directive === 'boolean' ? noop : directive]
        })
      )

      const patchedType: ConcreteComponent = {
        ...type,
        directives: {
          ...type.directives,
          // let's add replacement directives on top of existing component directives
          ...replacementDirectives
        }
      }
      patchedTypes.set(type, patchedType)
      return patchedType
    }

    return type
  }
}
