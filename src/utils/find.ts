import type {
  App,
  Component,
  VNode,
  VNodeArrayChildren,
  VNodeChild,
  VNodeNormalizedChildren,
  VNodeTypes
} from 'vue'
import {
  type ObservedChild,
  type ObservedVaporInstance,
  getObservedChildren
} from '../emit'
import {
  getOriginalComponentFromStub,
  rendersVapor,
  resolvedVaporStubs,
  stubDefinitions
} from '../stubs'
import type { FindAllComponentsSelector } from '../types'
import { isComponent } from '../utils'
import { matchName } from './matchName'
import { isVaporInstance } from './getRootNodes'
import {
  type ComponentMatch,
  isDiscoverable,
  isNameSelector,
  orderComponentMatches
} from './componentDiscovery'
import { unwrapLegacyVueExtendComponent } from './vueCompatSupport'
import {
  getComponentName,
  getComponentNameInSetup,
  getComponentRegisteredName
} from './componentName'

/**
 * Detect whether a selector matches a VNode
 * @param node
 * @param selector
 * @return {boolean | ((value: any) => boolean)}
 */
export function matches(
  node: VNode,
  rawSelector: FindAllComponentsSelector
): boolean {
  const selector = unwrapLegacyVueExtendComponent(rawSelector)

  // do not return none Vue components
  if (!node.component) return false

  const nodeType = node.type
  if (!isComponent(nodeType)) return false

  if (typeof selector === 'string') {
    return node.el?.matches?.(selector)
  }

  if (matchesDefinition(node, selector)) {
    return true
  }

  // A Vapor definition promises a Vapor wrapper. Never fall back to a
  // different component that happens to have the same name.
  if ('__vapor' in selector && selector.__vapor) return false

  let componentName: string | undefined
  componentName = getComponentName(node.component, nodeType)

  let selectorName = selector.name

  // the component and selector both have a name
  if (componentName && selectorName) {
    return matchName(selectorName, componentName)
  }

  componentName =
    getComponentRegisteredName(node.component, nodeType) || undefined

  // if a name is missing, then check the locally registered components in the
  // component which rendered the vnode (for slot content, it is not the parent)
  // and in the parent
  const owner = (node as any).ctx
  for (const instance of [owner, node.component.parent]) {
    const registry = instance?.type.components
    for (const key in registry) {
      // is it the selector
      if (!selectorName && registry[key] === selector) {
        selectorName = key
      }
      // is it the component
      if (!componentName && registry[key] === nodeType) {
        componentName = key
      }
    }
  }

  // or imported in the script setup of the component which rendered it
  // (the parent one was already checked above)
  if (!componentName && owner !== node.component.parent) {
    componentName = getComponentNameInSetup(owner, nodeType)
  }

  if (selectorName && componentName) {
    return matchName(selectorName, componentName)
  }

  return false
}

/**
 * Detect whether a VNode renders the selector component itself,
 * not only a component with the same name
 */
export function matchesDefinition(
  node: VNode,
  rawSelector: FindAllComponentsSelector
): boolean {
  const selector = unwrapLegacyVueExtendComponent(rawSelector)
  if (typeof selector === 'string' || !isComponent(node.type)) return false

  // When we're using stubs we want user to be able to
  // find stubbed components both by original component
  // or stub definition. That's why we are trying to
  // extract original component and also stub, which was
  // used to create specialized stub for render

  const app = node.component?.appContext.app as App | undefined
  // Native Vapor apps and VDOM apps with interop record every stub per app,
  // so another mount's stubs never map a real component. Other VDOM apps
  // keep the shared registry.
  const stubApp = rendersVapor(app) ? app : undefined
  const originalOf = (type: Component) =>
    getOriginalComponentFromStub(type, stubApp)
  const nodeTypeCandidates: VNodeTypes[] = [
    node.type,
    originalOf(node.type as Component),
    // Per-app registries map a custom stub's copy, not the stub itself.
    stubApp && stubDefinitions.get(node.type as Component)
  ].filter(Boolean) as VNodeTypes[]

  // our selector might be a stub itself, but a Vapor definition only ever
  // matches itself or its own stubs, never a component it stubbed elsewhere
  const target =
    '__vapor' in selector && selector.__vapor
      ? selector
      : (originalOf(selector) ?? selector)

  return nodeTypeCandidates.includes(target)
}

/**
 * Filters out the null, undefined and primitive values,
 * to only keep VNode and VNodeArrayChildren values
 * @param value
 */
function nodesAsObject(
  value: VNodeChild | VNodeArrayChildren
): value is VNodeArrayChildren | VNode {
  return !!value && typeof value === 'object'
}

/**
 * Collect all children
 * @param nodes
 * @param children
 */
function aggregateChildren(nodes: VNode[], children: VNodeNormalizedChildren) {
  if (children && Array.isArray(children)) {
    const reversedNodes = [...children].reverse().filter(nodesAsObject)
    reversedNodes.forEach((node: VNodeArrayChildren | VNode) => {
      if (Array.isArray(node)) {
        aggregateChildren(nodes, node)
      } else {
        nodes.unshift(node)
      }
    })
  }
}

/**
 * Detect whether an instance of either renderer is the selector component
 */
export function matchesInstanceDefinition(
  child: ObservedChild,
  selector: FindAllComponentsSelector
): boolean {
  return isVaporInstance(child)
    ? matchesVaporDefinition(child, unwrapLegacyVueExtendComponent(selector))
    : matchesDefinition(child.vnode, selector)
}

/**
 * Detect whether a Vapor instance renders the selector, or a native stub
 * that its app created for the selector
 */
export function matchesVaporDefinition(
  child: Pick<ObservedVaporInstance, 'type' | 'appContext'>,
  selector: unknown
): boolean {
  const { type } = child
  if (type === selector) return true
  const original = getOriginalComponentFromStub(type, child.appContext.app)
  return (
    !!original &&
    (original === selector || resolvedVaporStubs.get(type) === selector)
  )
}

// Index each live match under every Vapor ancestor, checking each match's
// ancestor chain once rather than once per Vapor boundary.
function groupByVaporAncestor(
  children: Iterable<ObservedChild>,
  selector: FindAllComponentsSelector
) {
  const groups = new Map<ObservedChild, ObservedChild[]>()
  for (const child of children) {
    if (!matchesInstanceDefinition(child, selector) || !isDiscoverable(child))
      continue
    for (
      let parent = child.parent as ObservedChild | null;
      parent;
      parent = parent.parent as ObservedChild | null
    ) {
      if (!isVaporInstance(parent)) continue
      const group = groups.get(parent)
      if (group) group.push(child)
      else groups.set(parent, [child])
    }
  }
  return groups
}

// Walks the VNode tree under root depth first and returns matching instances
// of either renderer, without duplicates. findAllComponents(Counter), in order:
//
//   <main>                      walk starts at the root's subTree
//   ├─ Counter "before"     1   Vapor child: matched from its VNode
//   ├─ <aside>
//   │  └─ DiscoveryParent       Vapor child: renders blocks, no VNodes
//   │     ├─ Counter "a"    2   from the DevTools index, DOM order
//   │     └─ Counter "b"    3
//   └─ Counter "after"      4
//
// Without DevTools there is no index: 2 and 3 are not found.
// Name, CSS and ref selectors never cross a Vapor child, and throw on one.
export function find(
  root: VNode,
  selector: FindAllComponentsSelector
): ObservedChild[] {
  // Only definition selectors cross Vapor boundaries; names, CSS and refs don't.
  const byDefinition =
    typeof selector !== 'string' &&
    !isNameSelector(selector) &&
    !('ref' in selector)
  const matching = new Set<ObservedChild>()
  // Vapor boundaries share one app index; group it at most once per lookup.
  let indexedMatches: Map<ObservedChild, ObservedChild[]> | undefined
  const nodes: VNode[] = [root]
  while (nodes.length) {
    const node = nodes.shift()!
    // Vue types the interop instance as a VDOM one.
    const component = node.component as ObservedChild | null
    const isVapor = isVaporInstance(component)
    // A Vapor child renders its own slots, so a definition lookup finds slot
    // content through the index like the rest of the child, or not at all.
    // Other selectors keep walking slot VNodes, as before.
    if (!(isVapor && byDefinition)) aggregateChildren(nodes, node.children)
    if (component && !isVapor) {
      aggregateChildren(nodes, [component.subTree])
    }
    if (node.suspense) {
      // match children if component is Suspense
      const { activeBranch } = node.suspense
      aggregateChildren(nodes, [activeBranch])
    }
    if (!component) continue

    if (isVapor && byDefinition) {
      // The VNode tree proves this child was rendered, with or without
      // DevTools, but not that it is still mounted and active.
      if (
        !component.isUnmounted &&
        isDiscoverable(component) &&
        matchesInstanceDefinition(component, selector)
      ) {
        matching.add(component)
      }
      // A Vapor child renders blocks, not VNodes, so its descendants are only
      // reachable through the DevTools index. Without it they are not searched.
      const app = component.appContext.app
      indexedMatches ??= groupByVaporAncestor(
        getObservedChildren(app)?.values() ?? [],
        selector
      )
      const descendants: ComponentMatch[] = (
        indexedMatches.get(component) ?? []
      ).map(child => ({ child }))
      // The index is in mount order; rank this branch like a native wrapper.
      const ordered = orderComponentMatches(
        descendants,
        app._container.getRootNode(),
        false
      )
      for (const child of ordered) matching.add(child)
      continue
    }

    if (!matches(node, selector)) continue
    // When searching by CSS selector we want only one (topmost) vnode for each el
    if (
      typeof selector === 'string' &&
      node.component!.parent?.vnode?.el === node.el
    ) {
      continue
    }
    if (isVapor) {
      throw new Error('Component discovery is not supported for Vapor')
    }
    matching.add(component)
  }
  return [...matching]
}
