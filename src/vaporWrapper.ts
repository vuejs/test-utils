import {
  type App,
  type ComponentOptions,
  type ComponentPublicInstance,
  type CreateComponentPublicInstance,
  type ExtractPropTypes,
  type VNode,
  nextTick,
  proxyRefs
} from 'vue'
import type {
  ComponentExposed,
  ComponentProps
} from 'vue-component-type-helpers'
import BaseWrapper from './baseWrapper'
import { config } from './config'
import type { DOMWrapper } from './domWrapper'
import {
  type ObservedChild,
  type ObservedVaporInstance,
  emittedVapor,
  getVaporAppDescendants,
  listenToVaporNativeEvents
} from './emit'
import { createWrapperError } from './errorWrapper'
import { getOriginalComponentFromStub, resolvedVaporStubs } from './stubs'
import type { EmittedArgs, EmittedEventName, RefSelector } from './types'
import { isComponent } from './utils'
import {
  getComponentName,
  getComponentNameInRegistry,
  getComponentNameInSetup,
  getComponentRegisteredName
} from './utils/componentName'
import {
  getVaporRootElement,
  getVaporRootNodes,
  isVaporInstance
} from './utils/getRootNodes'
import { isElement } from './utils/isElement'
import { matchName } from './utils/matchName'
import type { ResolvedProps, VueWrapper } from './vueWrapper'
import { createVdomChildWrapper, createVueWrapper } from './wrapperFactory'

type VaporProps<Props> = ResolvedProps<ComponentPublicInstance<Props>>
type VaporEventProps<Props> = ComponentPublicInstance<Props>['$props']

// Vue 3.6's defineVaporComponent() and vue-tsc's Vapor SFCs construct the
// instance. Match its shape without importing Vue 3.6 types.
type VaporInstanceOf<C> = C extends abstract new (
  ...args: any[]
) => infer Instance
  ? Instance extends { vapor: true }
    ? Instance
    : never
  : never

// Some component types describe the whole instance, not just its exposed
// bindings. Distribute so each member of a union keeps its own bindings.
export type VaporExposed<C> = C extends unknown
  ? [VaporInstanceOf<C>] extends [never]
    ? ComponentExposed<C> extends { $props: any } | { vapor: true }
      ? Record<string, unknown>
      : ComponentExposed<C>
    : VaporInstanceOf<C> extends { exposeProxy: infer Exposed }
      ? ProvenBindings<NonNullable<Exposed>>
      : Record<string, unknown>
  : never

// Vue types exposeProxy as an open record when setup returns a block without
// expose(). An index signature proves no binding, so don't make any callable.
type ProvenBindings<Exposed> = string extends keyof Exposed
  ? Record<string, unknown>
  : Exposed

// vue-tsc declares $props; Vue's own instance type declares props.
type VaporInstanceProps<Instance> = Instance extends { $props: infer Props }
  ? Props
  : Instance extends { props: infer Props }
    ? Props
    : Record<string, unknown>

type VaporMatch<C> = [VaporInstanceOf<C>] extends [never]
  ? VaporWrapper<VaporExposed<C>, ComponentProps<C>, VaporResolvedProps<C>>
  : VaporWrapper<VaporExposed<C>, VaporInstanceProps<VaporInstanceOf<C>>>

// When the selector doesn't identify a renderer, both wrappers still expose
// the inferred bindings. Only the VDOM branch has a public instance behind vm.
type StatefulMatch<C> =
  | VueWrapper<
      VaporExposed<C>,
      ComponentPublicInstance<OptionsProps<C, ComponentProps<C>>> &
        VaporExposed<C>
    >
  | VaporMatch<C>

type AnyMatch<C> = StatefulMatch<C> | DOMWrapper<Node>

// Match VDOM's API: name and options selectors expose stateful wrapper methods
// in the types, even though a name lookup can return a functional DOMWrapper.
// A name or ref cannot identify the renderer or infer exposed bindings.
type StatefulSelectorMatch = VaporWrapper<Record<string, unknown>> | VueWrapper

type CssMatch = StatefulSelectorMatch | DOMWrapper<Element>

// An erased return type can be functional or stateful. With a known return
// type, vue-tsc's __ctx distinguishes callable SFCs from functional components,
// but does not distinguish Vapor SFCs from VDOM SFCs.
type CallableMatch<C, Result> = unknown extends Result
  ? AnyMatch<C>
  : '__ctx' extends keyof Result
    ? StatefulMatch<C>
    : DOMWrapper<Node>

type VdomOptions =
  | { render: unknown }
  | { setup: unknown }
  | { template: string }

// Plain options declare runtime props rather than an instance's $props type.
type OptionsProps<C, Inferred> = C extends { props: infer Props }
  ? Props extends readonly (infer Key extends string)[]
    ? Partial<Record<Key, unknown>>
    : ExtractPropTypes<Props>
  : Inferred

// Keep read types separate from the props accepted by setProps(). vue-tsc's
// callable SFC type carries public props, but omits their runtime defaults.
export type VaporResolvedProps<C> = C extends (new (
  ...args: any[]
) => infer Instance extends ComponentPublicInstance)
  ? ResolvedProps<Instance>
  : OptionsProps<
      C,
      C extends (...args: any[]) => infer Result
        ? unknown extends Result
          ? ComponentProps<C>
          : '__ctx' extends keyof Result
            ? ComponentProps<C>
            : // A functional signature alone can describe attrs, not declared props.
              'props' extends keyof C
              ? Partial<ComponentProps<C>>
              : Partial<Record<keyof ComponentProps<C>, undefined>>
        : ComponentProps<C>
    >

type VdomOptionsMatch<C> =
  C extends ComponentOptions<
    infer Props,
    infer Setup,
    infer Data,
    infer Computed,
    infer Methods
  >
    ? VueWrapper<
        CreateComponentPublicInstance<
          OptionsProps<C, Props>,
          Setup,
          Data,
          Computed,
          Methods
        >
      >
    : VueWrapper

// Broad selectors such as unknown can also describe a functional component.
// Options without an explicit VDOM render/setup/template can be either renderer.
type OptionsMatch<C> = C extends VdomOptions
  ? VdomOptionsMatch<C>
  : ((...args: any[]) => any) extends C
    ? AnyMatch<C>
    : StatefulMatch<C>

// vue-tsc can emit the same DefineComponent constructor for a template-only
// Vapor SFC as for a VDOM component. Keep the public instance on the VDOM arm.
type ConstructorMatch<C, Instance> =
  | VaporMatch<C>
  | (Instance extends ComponentPublicInstance ? VueWrapper<Instance> : never)

// An explicit Vapor marker takes precedence over the selector's type shape.
type DiscoveryWrapper<C> = C extends string
  ? CssMatch
  : C extends { __vapor: true }
    ? VaporMatch<C>
    : C extends new (...args: any[]) => infer Instance
      ? ConstructorMatch<C, Instance>
      : C extends (...args: any[]) => any
        ? CallableMatch<C, ReturnType<C>>
        : C extends RefSelector
          ? StatefulSelectorMatch
          : C extends { name: string }
            ? { name: never } extends C
              ? StatefulSelectorMatch
              : OptionsMatch<C>
            : OptionsMatch<C>

// Repeated lookups share the same exposed proxy without keeping removed instances alive.
const exposedVMs = new WeakMap<ObservedVaporInstance, Record<string, unknown>>()

// Both renderers use this field at runtime, but Vue's public instance types omit it.
type SuspenseOwner = {
  suspense?: VNode['suspense']
  vnode?: VNode
  subTree?: VNode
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

function isDiscoverable(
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

function componentRootElements(child: ObservedChild): Element[] {
  // VDOM CSS discovery uses vnode.el. Vapor blocks can have several roots.
  if (isVaporInstance(child)) {
    return getVaporRootNodes(child, true).filter(isElement)
  }
  const root = child.vnode.el
  return root instanceof Element ? [root] : []
}

function componentOrderNode(child: ObservedChild): Node | undefined {
  // Use the start of the rendered block. An empty conditional can still have
  // a DOM anchor that marks where it belongs among its siblings.
  if (isVaporInstance(child)) return getVaporRootNodes(child)[0]
  const node = child.vnode.el
  return node instanceof Node ? node : undefined
}

// CSS supplies the root that matched; other selectors use the block's start.
type ComponentMatch = { child: ObservedChild; node?: Node }

function orderComponentMatches(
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

function isNameSelector(selector: unknown): selector is { name: unknown } {
  // Only a plain name-only object is a selector. Definitions may inherit options.
  if (!selector || typeof selector !== 'object') return false
  const prototype = Object.getPrototypeOf(selector)
  if (prototype !== Object.prototype && prototype !== null) return false
  const keys = Reflect.ownKeys(selector)
  return keys.length === 1 && keys[0] === 'name'
}

// Reuse BaseWrapper's runtime DOM behavior without inheriting its VDOM discovery
// overloads: a Vapor lookup can return a different wrapper for the same selector.
// Omit also turns methods into properties, so leave out exists and setValue
// where Vapor needs to declare them as methods again.
const VaporDOMBase = BaseWrapper<Node> as unknown as abstract new (
  element: Node
) => Omit<
  BaseWrapper<Node>,
  'findComponent' | 'getComponent' | 'findAllComponents' | 'setValue' | 'exists'
>

type UpdateProps = (props: Record<string, unknown>) => void

/** Experimental DOM mounting and discovery. `vm` contains only unwrapped expose() bindings. */
export class VaporWrapper<
  Exposed = Record<string, unknown>,
  Props = Record<string, unknown>,
  Resolved = Props
> extends VaporDOMBase {
  readonly vm: Exposed
  protected readonly mountContainer: Element
  private readonly discoveryScope: Pick<
    ObservedVaporInstance,
    'refs' | 'props' | 'attrs'
  > | null
  // Only the mount wrapper owns the app. A discovered child borrows its live index.
  private readonly state:
    | { isRoot: true; app: App; updateProps: UpdateProps; mounted: boolean }
    | {
        isRoot: false
        child: ObservedVaporInstance
        descendants: ReadonlyMap<number, ObservedChild>
      }

  /** @internal Discovery uses this overload; the declaration build strips it. */
  constructor(
    container: Element,
    child: ObservedVaporInstance,
    descendants: ReadonlyMap<number, ObservedChild>
  )
  constructor(
    app: App,
    vm: Exposed,
    container: Element,
    updateProps: UpdateProps
  )
  constructor(
    ...args:
      | [App, Exposed, Element, UpdateProps]
      | [Element, ObservedVaporInstance, ReadonlyMap<number, ObservedChild>]
  ) {
    // mount() passes four arguments; discovery passes three. Root ownership
    // must not depend on whether Vue exposes the root instance through DevTools.
    const container = args.length === 4 ? args[2] : args[0]
    super(container)
    this.mountContainer = container

    if (args.length === 4) {
      const [app, vm, , updateProps] = args
      const state = { isRoot: true as const, app, updateProps, mounted: true }
      this.state = state
      this.vm = vm
      // Vue can omit _instance without DevTools; CSS DOM queries still work.
      const instance = app._instance
      this.discoveryScope = isVaporInstance(instance) ? instance : null
      // Only the mount root records native events, on the eligible DOM root at mount time.
      listenToVaporNativeEvents(app, this.getRootNodes())
      app.onUnmount(() => {
        state.mounted = false
      })
    } else {
      const [, child, descendants] = args
      this.state = { isRoot: false, child, descendants }
      this.discoveryScope = child
      let vm = exposedVMs.get(child)
      if (!vm) {
        // Unwrap public refs without falling back to setup state or the instance.
        vm = proxyRefs(child.exposed || {})
        exposedVMs.set(child, vm)
      }
      this.vm = vm as Exposed
    }
    config.plugins.VaporWrapper.extend(this as VaporWrapper)
  }

  protected getRootNodes(): Node[] {
    if (this.state.isRoot) return Array.from(this.mountContainer.childNodes)
    if (!this.exists() || !isDiscoverable(this.state.child)) return []
    // Read the child's live block, including roots mounted in a Teleport target.
    return getVaporRootNodes(this.state.child)
  }

  protected findAllDOMElements(selector: string): Element[] {
    // The root queries the container in DOM order; children can share that
    // container with siblings, so they query only their own rendered roots.
    if (this.state.isRoot) {
      return Array.from(this.mountContainer.querySelectorAll(selector))
    }
    // The Omit above hides protected methods from the type of super.
    return BaseWrapper.prototype['findAllDOMElements'].call(this, selector)
  }

  get element(): Node {
    const nodes = this.getRootNodes()
    if (this.state.isRoot) {
      return getVaporRootElement(nodes) ?? this.mountContainer
    }
    // Never fall back to a parent element that can contain sibling components.
    const root = getVaporRootElement(nodes, 'first-node')
    if (!root) throw new Error('Vapor child has no rendered DOM')
    return root
  }

  exists(): boolean {
    const state = this.state
    if (state.isRoot) return state.mounted
    // The instance can still hold an old block after removal from the index.
    return state.descendants.get(state.child.uid) === state.child
  }

  private *matchingComponents<T>(
    selector: T,
    firstOnly = false
  ): IterableIterator<DiscoveryWrapper<T>> {
    if (typeof selector !== 'string' && !isComponent(selector)) {
      throw new Error('Component discovery is not supported for Vapor')
    }

    // Reading the live index can throw without DevTools. Defer it to discovery
    // so a native mount still supports DOM-only tests in those builds.
    const state = this.state
    const descendantsByUid = state.isRoot
      ? getVaporAppDescendants(state.app)
      : state.descendants
    const scope = this.discoveryScope
    if (!scope) return

    let refs: Set<unknown> | undefined
    if (typeof selector === 'object' && 'ref' in selector) {
      if (typeof selector.ref !== 'string') {
        throw new Error('A component ref selector must have a string ref')
      }
      const value = scope.refs[selector.ref]
      if (!value || typeof value !== 'object' || value instanceof Node) return
      // A v-for ref array can keep its old order after a keyed move. Use it
      // only for membership and rank its live components by DOM position.
      refs = new Set(Array.isArray(value) ? value : [value])
      if (!refs.size) return
    }

    let name: string | undefined
    if (isNameSelector(selector)) {
      if (typeof selector.name !== 'string') {
        throw new Error('Component discovery is not supported for Vapor')
      }
      name = selector.name
    }

    const matches: ComponentMatch[] = []
    for (const child of descendantsByUid.values()) {
      const type = child.type
      let node: Node | undefined
      if (typeof selector === 'string') {
        if (!isDiscoverable(child, scope)) continue
        // For a multi-root component, a non-matching earlier root should not
        // pull the component ahead of other CSS matches.
        node = componentRootElements(child).find(root => {
          if (!root.matches(selector)) return false

          // Prefer the outermost indexed descendant sharing this element,
          // even when its mount notification came after its children.
          for (
            let parent = child.parent as ObservedChild | null;
            parent && parent !== scope;
            parent = parent.parent as ObservedChild | null
          ) {
            if (
              descendantsByUid.get(parent.uid) === parent &&
              componentRootElements(parent).includes(root)
            )
              return false
          }
          return true
        })
        if (!node) continue
      } else if (refs) {
        // Vapor refs hold Vue's exposed proxy, not the wrapper's vm proxy.
        // A VDOM ref can also hold the regular public instance proxy.
        const matchesExposed = child.exposeProxy && refs.has(child.exposeProxy)
        const matchesPublic =
          !isVaporInstance(child) && child.proxy && refs.has(child.proxy)
        if (!matchesExposed && !matchesPublic) continue
      } else if (name !== undefined) {
        if (!isComponent(type)) continue
        const childName = getDescendantName(child, type, name)
        if (!matchName(name, childName)) continue
      } else if (type !== selector) {
        // A definition selector matches by identity, even when names coincide.
        const original = getOriginalComponentFromStub(
          type,
          child.appContext.app
        )
        if (
          !original ||
          (original !== selector && resolvedVaporStubs.get(type) !== selector)
        )
          continue
      }
      if (typeof selector !== 'string' && !isDiscoverable(child, scope))
        continue
      matches.push({ child, node })
    }

    // Construct wrappers only after ranking so a single lookup runs extensions
    // for the winner alone.
    for (const child of orderComponentMatches(
      matches,
      this.mountContainer.getRootNode(),
      firstOnly
    )) {
      const wrapper = isVaporInstance(child)
        ? new VaporWrapper(this.mountContainer, child, descendantsByUid)
        : refs
          ? createVueWrapper(
              null,
              (child.exposeProxy && refs.has(child.exposeProxy)
                ? child.exposeProxy
                : child.proxy) as ComponentPublicInstance
            )
          : createVdomChildWrapper(child)
      // Only a definition selector ties the wrapper's bindings to the selector type.
      yield wrapper as DiscoveryWrapper<T>
    }
  }

  findComponent<T>(selector: T): DiscoveryWrapper<T> {
    for (const child of this.matchingComponents(selector, true)) return child
    return createWrapperError('VueWrapper')
  }

  // Mask exists() without stripping the class identity needed for instanceof.
  getComponent<T>(selector: T): DiscoveryWrapper<T> & { exists: never }
  getComponent(selector: unknown): object {
    const child = this.findComponent(selector)
    if (child.exists()) return child
    let target = 'specified component'
    if (typeof selector === 'string') {
      target = `component with selector ${selector}`
    } else if (isNameSelector(selector) && typeof selector.name === 'string') {
      target = `component with name ${selector.name}`
    } else if (selector && typeof selector === 'object' && 'ref' in selector) {
      target = `component with ref ${selector.ref}`
    }
    throw new Error(`Unable to get ${target} within: ${this.html()}`)
  }

  findAllComponents<T>(selector: T): DiscoveryWrapper<T>[] {
    if (selector && typeof selector === 'object' && 'ref' in selector) {
      throw new Error('Ref selectors are not supported for findAllComponents')
    }
    return Array.from(this.matchingComponents(selector))
  }

  getCurrentComponent(): never {
    throw new Error('Vapor wrappers do not have a VDOM component instance')
  }

  protected getComponentRefs(): Record<string, unknown> | undefined {
    return this.exists() ? this.discoveryScope?.refs : undefined
  }

  setValue(value: unknown, prop?: string): Promise<void> {
    return this.#dispatchEvent(`update:${prop || 'modelValue'}`, value)
  }

  // Reuse the signature so either renderer can be read without narrowing.
  props: VueWrapper<unknown, ComponentPublicInstance<Resolved>>['props'] = ((
    selector?: keyof VaporProps<Resolved>
  ) => {
    if (!this.discoveryScope) {
      throw new Error(
        'Vapor props() requires a Vue development build or a production build with DevTools enabled'
      )
    }
    // Vue aliases props to attrs for functional components without declared props.
    const { props: resolved, attrs } = this.discoveryScope
    const props = (resolved === attrs ? {} : resolved) as VaporProps<Resolved>
    return selector === undefined ? props : props[selector]
  }) as VueWrapper<unknown, ComponentPublicInstance<Resolved>>['props']

  // Normalize listener props like VueWrapper so a union of wrappers keeps
  // the same rest tuple rather than combining two distinct signatures.
  emit<N extends EmittedEventName<VaporEventProps<Props>> | (string & {})>(
    eventName: N,
    ...args: EmittedArgs<VaporEventProps<Props>, N>
  ): Promise<void> {
    return this.#dispatchEvent(eventName, ...args)
  }

  #dispatchEvent(eventName: string, ...args: unknown[]): Promise<void> {
    const state = this.state
    if (state.isRoot && !state.mounted) return nextTick()
    const instance = state.isRoot ? state.app._instance : state.child
    if (!isVaporInstance(instance)) {
      throw new Error(
        'Vapor emit() and setValue() require a Vue development build or a production build with DevTools enabled'
      )
    }
    instance.emit(eventName, ...args)
    return nextTick()
  }

  /** @deprecated Vapor does not support setData(). Use a DOM interaction or an exposed public method instead. */
  setData(_data?: Record<string, unknown>): never {
    throw new Error('setData is not supported for Vapor')
  }

  setProps(props: Partial<Props>): Promise<void> {
    if (!this.state.isRoot) {
      throw new Error('You can only use setProps on your mounted component')
    }
    this.state.updateProps(props as Record<string, unknown>)
    return nextTick()
  }

  emitted<N extends EmittedEventName<Props>>(
    eventName: N
  ): EmittedArgs<Props, N>[] | undefined
  emitted<T = unknown>(): Record<string, T[]>
  emitted<T = unknown[]>(eventName: string): T[] | undefined
  emitted<T = unknown>(
    eventName?: string
  ): Record<string, T[]> | T[] | undefined {
    const state = this.state
    // emittedVapor defaults to the app root; a child must pass its exact instance.
    return state.isRoot
      ? emittedVapor<T>(state.app, eventName)
      : emittedVapor<T>(state.child.appContext.app, eventName, state.child)
  }

  unmount(): void {
    if (!this.state.isRoot) {
      throw new Error(
        'wrapper.unmount() can only be called by the root wrapper'
      )
    }
    // Auto-unmount can run after a test has already unmounted the root.
    if (this.state.mounted) this.state.app.unmount()
  }
}
