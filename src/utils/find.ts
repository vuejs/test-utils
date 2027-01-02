import * as Vue from 'vue'
import type {
  App,
  Component,
  ComponentInternalInstance,
  ComponentOptions,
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
import {
  getVaporRootNodes,
  getVaporSlotBlock,
  isVaporInstance
} from './getRootNodes'
import { isElement } from './isElement'
import {
  type ComponentMatch,
  componentOrderNode,
  isDiscoverable,
  isNameSelector,
  orderComponentMatches
} from './componentDiscovery'
import { unwrapLegacyVueExtendComponent } from './vueCompatSupport'
import {
  getComponentName,
  getComponentNameInRegistry,
  getComponentNameInSetup,
  getComponentRegisteredName
} from './componentName'

// The Vapor compiler can emit either definition for each public transition.
const compiledTransitions = new Map<unknown, Component>()
for (const [name, definition] of [
  ['VaporTransition', Vue.Transition],
  ['VaporDefaultTransition', Vue.Transition],
  ['VaporTransitionGroup', Vue.TransitionGroup],
  ['VaporStaticTransitionGroup', Vue.TransitionGroup]
] as const) {
  if (name in Vue) compiledTransitions.set(Reflect.get(Vue, name), definition)
}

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
  const original = originalOf(node.type)
  const nodeTypeCandidates: VNodeTypes[] = [
    node.type,
    original,
    // Per-app registries map a custom stub's copy, not the stub itself.
    stubApp && stubDefinitions.get(node.type as Component)
  ].filter(Boolean) as VNodeTypes[]

  // our selector might be a stub itself, but a Vapor definition only ever
  // matches itself or its own stubs, never a component it stubbed elsewhere
  const target =
    '__vapor' in selector && selector.__vapor
      ? selector
      : (originalOf(selector) ?? selector)

  return (
    nodeTypeCandidates.includes(target) ||
    // A custom VDOM stub can replace a compiled Vapor transition.
    (!!stubApp && compiledTransitions.get(original) === selector)
  )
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
  if (type === selector || (compiledTransitions.get(type) ?? type) === selector)
    return true
  const original = getOriginalComponentFromStub(type, child.appContext.app)
  return (
    !!original &&
    (original === selector ||
      (compiledTransitions.get(original) ?? original) === selector ||
      resolvedVaporStubs.get(type) === selector)
  )
}

function getDescendantName(
  child: ObservedChild,
  type: VNode['type'],
  requestedName: string
): string {
  const name = getComponentName(null, type)
  if (name) return name

  // A VDOM slot's render owner can differ from the instance's parent.
  type OwnedVNode = VNode & { ctx?: ObservedChild }
  const { vnode, interopVNode } = child as {
    vnode?: OwnedVNode
    interopVNode?: OwnedVNode
  }
  const owner = vnode?.ctx ?? interopVNode?.ctx
  return (
    getComponentRegisteredName(child, type, requestedName) ||
    getComponentNameInRegistry(
      (owner?.type as ComponentOptions | undefined)?.components,
      type,
      requestedName
    ) ||
    getComponentNameInRegistry(
      (child.parent?.type as ComponentOptions | undefined)?.components,
      type,
      requestedName
    ) ||
    getComponentNameInSetup(owner, type, requestedName) ||
    getComponentNameInRegistry(
      child.appContext.app._context.components,
      type,
      requestedName
    ) ||
    ''
  )
}

function componentRootElements(child: ObservedChild): Element[] {
  // VDOM CSS discovery uses vnode.el. Vapor blocks can have several roots.
  if (isVaporInstance(child)) {
    return getVaporRootNodes(child, true).filter(isElement)
  }
  const root = child.vnode.el
  return root instanceof Element ? [root] : []
}

// The roots of a component that match a CSS selector, in DOM order. Like VDOM
// CSS lookups, a root that an ancestor component also renders belongs to the
// outermost one: the walk up stops at `bound` and skips ancestors that
// `isLive` rejects.
export function matchingRoots(
  child: ObservedChild,
  selector: string,
  bound?: ObservedChild | null,
  isLive: (ancestor: ObservedChild) => boolean = () => true
): Element[] {
  return componentRootElements(child).filter(root => {
    if (!root.matches(selector)) return false
    for (
      let parent = child.parent as ObservedChild | null;
      parent && parent !== bound;
      parent = parent.parent as ObservedChild | null
    ) {
      if (isLive(parent) && componentRootElements(parent).includes(root))
        return false
    }
    return true
  })
}

// Whether an instance of either renderer matches a definition, name or CSS
// selector. Native Vapor wrappers and VDOM lookups both use it, so a selector
// means the same thing on both sides of a Vapor boundary. A CSS match returns
// its first matching root (see matchingRoots), so that a non-matching earlier
// root does not pull a multi-root component ahead of other CSS matches.
export function matchInstance(
  child: ObservedChild,
  selector: FindAllComponentsSelector,
  bound?: ObservedChild | null,
  isLive?: (ancestor: ObservedChild) => boolean,
  within?: Node
): ComponentMatch | undefined {
  if (typeof selector === 'string') {
    // A multi-root component can match outside this element. Rank it by the
    // first root that both matches the selector and belongs to this scope.
    const node = matchingRoots(child, selector, bound, isLive).find(
      root => !within || within.contains(root)
    )
    return node ? { child, node } : undefined
  }
  if (within) {
    const nodes = isVaporInstance(child)
      ? [
          ...getVaporRootNodes(child),
          (child as { interopVNode?: VNode }).interopVNode?.anchor
        ]
      : [child.vnode.el]
    if (!nodes.some(node => node instanceof Node && within.contains(node)))
      return
  }
  if (isNameSelector(selector)) {
    const { type } = child
    if (typeof selector.name !== 'string' || !isComponent(type)) return
    const name = getDescendantName(child, type, selector.name)
    return matchName(selector.name, name) ? { child } : undefined
  }
  return matchesInstanceDefinition(child, selector) ? { child } : undefined
}

export function findIndexedComponents(
  index: ReadonlyMap<number, ObservedChild>,
  scope: ObservedChild,
  selector: FindAllComponentsSelector | Set<unknown>,
  tree: Node,
  firstOnly: boolean,
  within?: Node
): ObservedChild[] {
  // Prefer the outermost live descendant sharing a CSS root, even if it was
  // indexed after its children. Apply DOM scope before ranking the matches.
  const isLive = (ancestor: ObservedChild) =>
    index.get(ancestor.uid) === ancestor
  const matches: ComponentMatch[] = []
  for (const child of index.values()) {
    let match: ComponentMatch | undefined
    if (selector instanceof Set) {
      // Vapor refs hold Vue's exposed proxy; VDOM refs can hold a public proxy.
      const exposed = child.exposeProxy && selector.has(child.exposeProxy)
      const publicProxy =
        !isVaporInstance(child) && child.proxy && selector.has(child.proxy)
      if (exposed || publicProxy) match = { child }
    } else {
      match = matchInstance(child, selector, scope, isLive, within)
    }
    if (match && isDiscoverable(child, scope)) matches.push(match)
  }
  return orderComponentMatches(matches, tree, firstOnly)
}

// The same index serves Vapor boundaries and VDOM consumers of Vapor slots.
// Match each child once and group by ancestry rather than by DOM containment.
function groupByAncestor(
  index: ReadonlyMap<number, ObservedChild> | undefined,
  selector: FindAllComponentsSelector,
  bound: ObservedChild | null
) {
  const groups = new Map<ObservedChild, ComponentMatch[]>()
  for (const child of index?.values() ?? []) {
    const match = matchInstance(
      child,
      selector,
      bound,
      ancestor =>
        !isVaporInstance(ancestor) || index?.get(ancestor.uid) === ancestor
    )
    if (!match || !isDiscoverable(child)) continue
    for (
      let parent = child.parent as ObservedChild | null;
      parent;
      parent = parent.parent as ObservedChild | null
    ) {
      const group = groups.get(parent)
      if (group) group.push(match)
      else groups.set(parent, [match])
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
// Definition, name and CSS selectors all work this way. Ref selectors read the
// owner's refs instead (see findVaporRefTarget).
export function find(
  owner: ComponentInternalInstance,
  selector: FindAllComponentsSelector
): ObservedChild[] {
  // CSS root sharing only counts ancestors inside the lookup.
  const bound = owner.parent as ObservedChild | null
  const crossesVapor = typeof selector === 'string' || !('ref' in selector)
  const matching = new Set<ObservedChild>()
  // Vapor boundaries share one app index; group it at most once per lookup.
  let indexedMatches: Map<ObservedChild, ComponentMatch[]> | undefined
  const slotMatches = new Map<ComponentInternalInstance, Set<ComponentMatch>>()
  const app = owner.appContext.app
  const nodes: VNode[] = [owner.subTree]
  while (nodes.length) {
    const node = nodes.shift()!
    // Vue types the interop instance as a VDOM one.
    const component = node.component as ObservedChild | null
    const isVapor = isVaporInstance(component)
    // A Vapor child renders its own slots, so a lookup finds slot content
    // through the index like the rest of the child, or not at all.
    if (!(isVapor && crossesVapor)) aggregateChildren(nodes, node.children)
    if (component && !isVapor) {
      aggregateChildren(nodes, [component.subTree])
    }
    if (node.suspense) {
      // match children if component is Suspense
      const { activeBranch } = node.suspense
      aggregateChildren(nodes, [activeBranch])
    }
    const slot = crossesVapor ? getVaporSlotBlock(node) : undefined
    const consumer = slot?.renderInstance
    if (consumer) {
      indexedMatches ??= groupByAncestor(
        getObservedChildren(app),
        selector,
        bound
      )
      let pending = slotMatches.get(consumer)
      if (!pending) {
        pending = new Set(indexedMatches.get(consumer))
        slotMatches.set(consumer, pending)
      }
      if (pending.size) {
        // A Vapor Teleport block retains its destination children in source
        // order. Use that order here, without changing html() or DOM scope.
        const roots = new Map(
          getVaporRootNodes(slot, false, true).map(root => [
            root,
            [] as ComponentMatch[]
          ])
        )
        for (const match of pending) {
          for (
            let node = match.node ?? componentOrderNode(match.child);
            node;
            node = node.parentNode ?? undefined
          ) {
            const group = roots.get(node)
            if (!group) continue
            group.push(match)
            pending.delete(match)
            break
          }
        }
        for (const [root, group] of roots) {
          for (const child of orderComponentMatches(
            group,
            root.getRootNode(),
            false
          )) {
            matching.add(child)
          }
        }
      }
    }
    if (!component) continue

    if (isVapor && crossesVapor) {
      // The VNode tree proves this child was rendered, with or without
      // DevTools, but not that it is still mounted and active.
      if (
        !component.isUnmounted &&
        isDiscoverable(component) &&
        matchInstance(component, selector, bound)
      ) {
        matching.add(component)
      }
      // A Vapor child renders blocks, not VNodes, so its descendants are only
      // reachable through the DevTools index. Without it they are not searched.
      indexedMatches ??= groupByAncestor(
        getObservedChildren(app),
        selector,
        bound
      )
      // The index is in mount order; rank this branch like a native wrapper.
      const ordered = orderComponentMatches(
        indexedMatches.get(component) ?? [],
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
    matching.add(component)
  }
  // A plain DOM node in the block hides its nested blocks. Include matches
  // without a reachable source position after the ordinary VNode walk.
  for (const pending of slotMatches.values()) {
    for (const { child } of pending) matching.add(child)
  }
  return [...matching]
}

// A VDOM ref to a Vapor child holds the child's exposed proxy, which VTU can't
// wrap. Find the live Vapor instance it belongs to: through the DevTools index,
// or without it, among the Vapor children rendered directly in the owner's tree.
// Like a definition lookup, a child in an inactive branch is not found.
export function findVaporRefTarget(
  owner: ComponentInternalInstance,
  value: object
): ObservedVaporInstance | undefined {
  const isTarget = (child: ObservedChild | null) =>
    isVaporInstance(child) &&
    child.exposeProxy === value &&
    !child.isUnmounted &&
    isDiscoverable(child)
  const indexed = getObservedChildren(owner.appContext.app)
  if (indexed) {
    for (const child of indexed.values()) {
      if (isTarget(child)) return child as ObservedVaporInstance
    }
    return
  }
  const nodes: VNode[] = [owner.subTree]
  while (nodes.length) {
    const node = nodes.shift()!
    const component = node.component as ObservedChild | null
    if (isVaporInstance(component)) {
      if (isTarget(component)) return component
      continue
    }
    aggregateChildren(nodes, node.children)
    if (component) aggregateChildren(nodes, [component.subTree])
    if (node.suspense) aggregateChildren(nodes, [node.suspense.activeBranch])
  }
}
