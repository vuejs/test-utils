import type { App, Component } from 'vue'

// Stubbing occurs when in vnode transformer we're swapping
// component vnode type due to stubbing either component
// or directive on component

// In order to be able to find components we need to track pairs
// stub --> original component

// Having this as global might feel unsafe at first point
// One can assume that sharing stub map across mounts might
// lead to false matches, however our vnode mappers always
// produce new nodeTypes for each mount even if you're reusing
// same stub, so we're safe and do not need to pass these stubs
// for each mount operation
const stubs: WeakMap<Component, Component> = new WeakMap()
// Native wrapper discovery only considers replacements made for its own app.
const appStubs = new WeakMap<App, WeakMap<Component, Component>>()
// Maps each copy of a custom stub to that stub. With
// stubs: { Original: Replacement }, rendering Original creates a copy:
//
//                     findAllComponents(Original)   findAllComponents(Replacement)
//   copy (the stub)   yes: appStubs/stubs          yes: stubDefinitions
//   real Replacement  interop: no / plain: yes      yes
//
// Plain mounts keep the shared registry's Replacement -> Original entry,
// so their results don't change.
export const stubDefinitions = new WeakMap<Component, Component>()
// Only generated Vapor stubs resolve their loaders for definition lookup.
export const resolvedVaporStubs = new WeakMap<Component, Component>()

export function registerStub(
  { source, stub }: { source: Component; stub: Component },
  app?: App
) {
  if (!app) {
    stubs.set(stub, source)
    return
  }
  let replacements = appStubs.get(app)
  if (!replacements) {
    replacements = new WeakMap()
    appStubs.set(app, replacements)
  }
  replacements.set(stub, source)
}

export function getOriginalComponentFromStub(
  stub: Component,
  app?: App
): Component | undefined {
  return (app ? appStubs.get(app) : stubs)?.get(stub)
}

// Native Vapor apps and VDOM apps with interop. Both record stubs per app, and
// both need the DevTools bridge that indexes Vapor instances.
export function rendersVapor(app: App | undefined): app is App {
  return (
    !!app && ('vapor' in app || !!(app._context as { vapor?: unknown }).vapor)
  )
}
