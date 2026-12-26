import { isNotNullOrUndefined } from '../utils'
import * as Vue from 'vue'
import type { ComponentInternalInstance, VNode, VNodeArrayChildren } from 'vue'
import { ShapeFlags } from './vueShared'

// Keep the boundary structural so declarations remain usable with Vue 3.5.
export interface VaporInstance {
  vapor: true
  block: VaporBlock
}

type VaporBlock =
  | Node
  | VaporInstance
  | { nodes: VaporBlock; placeholder?: Node; anchor?: Node }
  | VaporBlock[]
  | null

function getVaporFragmentPredicate(name: string) {
  return name in Vue
    ? (Reflect.get(Vue, name) as (block: unknown) => boolean)
    : undefined
}

const isForFragment = getVaporFragmentPredicate('isForFragment')
const isSlotOutletFragment = getVaporFragmentPredicate('isSlotOutletFragment')
const isFlattenedSlotFragment = getVaporFragmentPredicate(
  'isFlattenedSlotFragment'
)

function stopsCssComponentRootTraversal(block: VaporBlock): boolean {
  return (
    isForFragment?.(block) === true ||
    (isSlotOutletFragment?.(block) === true &&
      isFlattenedSlotFragment?.(block) === false)
  )
}

// Vapor instances render a block instead of a VDOM subTree.
export function isVaporInstance(
  instance: object | null | undefined
): instance is VaporInstance {
  return !!instance && 'vapor' in instance
}

export function getVaporRootNodes(
  block: VaporBlock,
  forComponentSelector = false,
  includeTeleported = false
): Node[] {
  if (block === null) return [] // async setup has not produced a block yet
  if (block instanceof Node) return [block]
  if (Array.isArray(block)) {
    return block.flatMap(node =>
      getVaporRootNodes(node, forComponentSelector, includeTeleported)
    )
  }
  if ('vapor' in block) {
    return getVaporRootNodes(
      block.block,
      forComponentSelector,
      includeTeleported
    )
  }
  if (forComponentSelector && stopsCssComponentRootTraversal(block)) return []
  // Teleport's source markers enclose only the children rendered in place.
  if (!includeTeleported && block.placeholder && block.anchor) {
    const nodes: Node[] = []
    for (
      let node: Node | null = block.placeholder;
      node;
      node = node.nextSibling
    ) {
      nodes.push(node)
      if (node === block.anchor) break
    }
    return nodes
  }
  const nodes = getVaporRootNodes(
    block.nodes,
    forComponentSelector,
    includeTeleported
  )
  if (block.anchor) nodes.push(block.anchor)
  return nodes
}

export function getVaporRootElement(
  nodes: Node[],
  multiRootFallback: 'parent' | 'first-node' = 'parent'
) {
  // Keep anchors for html(), but don't count them as rendered roots.
  const roots = nodes.filter(
    node =>
      node.nodeType !== Node.COMMENT_NODE &&
      !(node.nodeType === Node.TEXT_NODE && node.nodeValue === '')
  )
  if (roots.length === 1) return roots[0]
  if (roots.length > 1 && multiRootFallback === 'parent') {
    return roots[0]!.parentNode
  }
  return roots[0] ?? nodes[0]
}

export function getVaporSlotBlock(vnode: VNode) {
  // Vue 3.6 stores the live block of a Vapor slot rendered in VDOM in `vb`.
  return (
    vnode as VNode & {
      vb?: VaporBlock & { renderInstance?: ComponentInternalInstance | null }
    }
  ).vb
}

export function getRootNodes(vnode: VNode): Node[] {
  const slot = getVaporSlotBlock(vnode)
  if (slot) return getVaporRootNodes(slot)
  if (vnode.shapeFlag & ShapeFlags.ELEMENT) {
    return [vnode.el as Node]
  } else if (vnode.shapeFlag & ShapeFlags.COMPONENT) {
    const component = vnode.component!
    if (isVaporInstance(component)) {
      return getVaporRootNodes(component)
    }
    return getRootNodes(component.subTree)
  } else if (vnode.shapeFlag & ShapeFlags.SUSPENSE) {
    return getRootNodes(vnode.suspense!.activeBranch!)
  } else if (
    vnode.shapeFlag &
    (ShapeFlags.TEXT_CHILDREN | ShapeFlags.TELEPORT)
  ) {
    // static node optimization, subTree.children will be static string and will not help us
    const root = vnode.el as Node
    const result = [root]
    if (vnode.anchor) {
      let currentNode: Node | null = root.nextSibling
      while (currentNode && currentNode.previousSibling !== vnode.anchor) {
        result.push(currentNode)
        currentNode = currentNode.nextSibling
      }
    }
    return result
  } else if (vnode.shapeFlag & ShapeFlags.ARRAY_CHILDREN) {
    const children = (
      vnode.children as unknown as VNodeArrayChildren
    ).flat() as VNode[]

    return children
      .flatMap(vnode => getRootNodes(vnode))
      .filter(isNotNullOrUndefined)
  }
  // Missing cases which do not need special handling:
  // ShapeFlags.SLOTS_CHILDREN comes with ShapeFlags.ELEMENT

  // Will hit this default when ShapeFlags is 0
  // This is the case for example for unresolved async component without loader
  return []
}
