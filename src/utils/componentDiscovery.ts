import type { VNode } from 'vue'
import type { ObservedChild, ObservedVaporInstance } from '../emit'
import { getVaporRootNodes, isVaporInstance } from './getRootNodes'

// Both renderers use this field at runtime, but Vue's public instance types omit it.
type SuspenseOwner = {
  suspense?: VNode['suspense']
  vnode?: VNode
  subTree?: VNode
}

function isInHiddenSuspenseBranch(instance: ObservedChild): boolean {
  const { suspense, vnode, subTree } = instance as SuspenseOwner
  let roots: Array<Node | VNode['el'] | undefined> | undefined
  for (let boundary = suspense; boundary; boundary = boundary.parent) {
    if (!boundary.pendingBranch) continue

    // A pending replacement can coexist with an active branch. Check the
    // staging container, not mount-container membership (e.g. for Teleport).
    const { hiddenContainer } = boundary
    roots ??= isVaporInstance(instance)
      ? getVaporRootNodes(instance)
      : [vnode?.el ?? subTree?.el]
    if (roots.some(node => node && hiddenContainer.contains(node))) {
      return true
    }
  }
  return false
}

export function isDiscoverable(
  child: ObservedChild,
  scope?: Pick<ObservedVaporInstance, 'refs'>
): boolean {
  // A child lookup only matches strict descendants, even with shared DOM roots.
  if (child === scope) return false
  let inScope = !scope
  for (
    let current: ObservedChild | null = child;
    current;
    // Vue types interop parents generically; this app uses these two renderers.
    current = current.parent as ObservedChild | null
  ) {
    // Check the whole chain: the scope itself may be inside an inactive branch.
    if (current.isDeactivated || isInHiddenSuspenseBranch(current)) return false
    if (current === scope) inScope = true
  }
  return inScope
}

export function isNameSelector(
  selector: unknown
): selector is { name: unknown } {
  // Only a plain name-only object is a selector. Definitions may inherit options.
  if (!selector || typeof selector !== 'object') return false
  const prototype = Object.getPrototypeOf(selector)
  if (prototype !== Object.prototype && prototype !== null) return false
  const keys = Reflect.ownKeys(selector)
  return keys.length === 1 && keys[0] === 'name'
}

export function componentOrderNode(child: ObservedChild): Node | undefined {
  // Use the start of the rendered block. An empty conditional can still have
  // a DOM anchor that marks where it belongs among its siblings.
  if (isVaporInstance(child)) return getVaporRootNodes(child)[0]
  const node = child.vnode.el
  return node instanceof Node ? node : undefined
}

// CSS supplies the root that matched; other selectors use the block's start.
export type ComponentMatch = { child: ObservedChild; node?: Node }

export function orderComponentMatches(
  matches: ComponentMatch[],
  ownTree: Node,
  firstOnly: boolean
): ObservedChild[] {
  if (matches.length < 2) return matches.map(match => match.child)

  // A teleported child is ranked at its destination. If that destination and
  // the mount are in different DOM trees, there is no order between them.
  // Rank the mount's tree first regardless of mount history, then rank other
  // trees by their first indexed match so the comparator stays transitive.
  const trees = new Map<Node, number>([[ownTree, 0]])
  const ranked = matches.map(match => {
    const node = match.node ?? componentOrderNode(match.child)
    const root = node?.getRootNode()
    if (root && !trees.has(root)) trees.set(root, trees.size)
    return {
      child: match.child,
      node,
      tree: root ? trees.get(root)! : Infinity
    }
  })
  const compare = (a: (typeof ranked)[number], b: (typeof ranked)[number]) => {
    // Matches without a node share the last rank (Infinity). Keep their
    // mount notification order via stable sort, or keep the first in a scan.
    if (a.tree !== b.tree) return a.tree - b.tree
    if (!a.node || !b.node) return 0
    // Vue creates ancestors before descendants, so a shared root's outer
    // instance has the lower UID even if it finishes mounting later.
    if (a.node === b.node) return a.child.uid - b.child.uid
    return a.node.compareDocumentPosition(b.node) &
      Node.DOCUMENT_POSITION_FOLLOWING
      ? -1
      : 1
  }

  if (firstOnly) {
    // The index is in mount notification order, so we still need to consider
    // every match. A linear scan picks the winner without sorting the list.
    return [
      ranked.reduce((first, match) =>
        compare(match, first) < 0 ? match : first
      ).child
    ]
  }
  return ranked.sort(compare).map(match => match.child)
}
