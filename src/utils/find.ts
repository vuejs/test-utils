import type {
  App,
  ComponentInternalInstance,
  VNode,
  VNodeArrayChildren,
  VNodeChild,
  VNodeNormalizedChildren,
  VNodeTypes
} from 'vue'
import { getOriginalComponentFromStub } from '../stubs'
import type { FindAllComponentsSelector } from '../types'
import { isComponent } from '../utils'
import { matchName } from './matchName'
import { isVaporInstance } from './getRootNodes'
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

  const app = node.component?.appContext.app
  const stubApp = app && 'vapor' in app ? (app as App) : undefined
  const nodeTypeCandidates: VNodeTypes[] = [
    node.type,
    getOriginalComponentFromStub(node.type, stubApp)
  ].filter(Boolean) as VNodeTypes[]

  // our selector might be a stub itself
  const target = getOriginalComponentFromStub(selector, stubApp) ?? selector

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

function findAllVNodes(
  vnode: VNode,
  selector: FindAllComponentsSelector
): VNode[] {
  const matchingNodes: VNode[] = []
  const nodes: VNode[] = [vnode]
  while (nodes.length) {
    const node = nodes.shift()!
    aggregateChildren(nodes, node.children)
    if (node.component) {
      aggregateChildren(nodes, [node.component.subTree])
    }
    if (node.suspense) {
      // match children if component is Suspense
      const { activeBranch } = node.suspense
      aggregateChildren(nodes, [activeBranch])
    }
    if (matches(node, selector) && !matchingNodes.includes(node)) {
      matchingNodes.push(node)
    }
  }

  return matchingNodes
}

export function find(
  root: VNode,
  selector: FindAllComponentsSelector
): ComponentInternalInstance[] {
  let matchingVNodes = findAllVNodes(root, selector)

  if (typeof selector === 'string') {
    // When searching by CSS selector we want only one (topmost) vnode for each el`
    matchingVNodes = matchingVNodes.filter(
      (vnode: VNode) => vnode.component!.parent?.vnode?.el !== vnode.el
    )
  }

  return matchingVNodes.map((vnode: VNode) => {
    if (isVaporInstance(vnode.component)) {
      throw new Error('Component discovery is not supported for Vapor')
    }
    return vnode.component!
  })
}
