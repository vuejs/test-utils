import type { VNode } from 'vue'
import { textContent } from './utils'
import type { TriggerOptions } from './createDomEvent'
import type {
  ComponentInternalInstance,
  ComponentOptions,
  ComponentPublicInstance,
  ComputedOptions,
  CreateComponentPublicInstance,
  FunctionalComponent,
  MethodOptions
} from 'vue'
import { nextTick } from 'vue'
import { createDOMEvent } from './createDomEvent'
import type { DomEventNameWithModifier } from './constants/dom-events'
import type { VueWrapper } from './vueWrapper'
import type {
  VaporDefinition,
  VaporDefinitionSelector,
  VaporMatch
} from './vaporWrapper'
import type {
  DefinedComponent,
  FindAllComponentsSelector,
  FindComponentSelector,
  NameSelector,
  RefSelector,
  VueNode
} from './types'
import type WrapperLike from './interfaces/wrapperLike'
import type { VaporWrapper } from './vaporWrapper'
import { type ObservedChild, getObservedChildren } from './emit'
import {
  find,
  findIndexedComponents,
  findVaporRefTarget,
  matches,
  matchesDefinition,
  matchesInstanceDefinition
} from './utils/find'
import { createWrapperError } from './errorWrapper'
import { isElementVisible } from './utils/isElementVisible'
import { isElement } from './utils/isElement'
import { isDiscoverable } from './utils/componentDiscovery'
import { isVaporInstance } from './utils/getRootNodes'
import type { DOMWrapper } from './domWrapper'
import {
  createDOMWrapper,
  createVueWrapper,
  wrapComponent
} from './wrapperFactory'
import { stringifyNode } from './utils/stringifyNode'
import type { HTMLBeautifyOptions } from 'js-beautify'
import beautify from 'js-beautify'

type ComponentMatch = WrapperLike | VaporWrapper<any, any, any>

export default abstract class BaseWrapper<
  ElementType extends Node
> implements WrapperLike {
  protected readonly wrapperElement: VueNode<ElementType>
  protected abstract getRootNodes(): VueNode[]

  get element() {
    return this.wrapperElement
  }

  protected constructor(element: ElementType) {
    this.wrapperElement = element
  }

  protected findAllDOMElements(selector: string): Element[] {
    const result: Element[] = []
    for (const rootNode of this.getRootNodes()) {
      if (!isElement(rootNode)) continue
      if (rootNode.matches(selector)) result.push(rootNode)
      result.push(...Array.from(rootNode.querySelectorAll(selector)))
    }

    return result
  }

  find<K extends keyof HTMLElementTagNameMap>(
    selector: K
  ): DOMWrapper<HTMLElementTagNameMap[K]>
  find<K extends keyof SVGElementTagNameMap>(
    selector: K
  ): DOMWrapper<SVGElementTagNameMap[K]>
  find<T extends Element = Element>(selector: string): DOMWrapper<T>
  find<T extends Node = Node>(selector: string | RefSelector): DOMWrapper<T>
  find(selector: string | RefSelector): DOMWrapper<Node> {
    if (typeof selector === 'object' && 'ref' in selector) {
      let result = this.getComponentRefs()?.[selector.ref]

      // When using ref inside v-for, then refs contains array of component instances and nodes
      if (Array.isArray(result)) {
        result = result.length ? result[0] : undefined
      }

      if (result instanceof Node) {
        return createDOMWrapper(result)
      } else {
        return createWrapperError('DOMWrapper')
      }
    }

    const [element] = this.findAll(selector)
    if (element) {
      return element
    }

    return createWrapperError('DOMWrapper')
  }

  findAll<K extends keyof HTMLElementTagNameMap>(
    selector: K
  ): DOMWrapper<HTMLElementTagNameMap[K]>[]
  findAll<K extends keyof SVGElementTagNameMap>(
    selector: K
  ): DOMWrapper<SVGElementTagNameMap[K]>[]
  findAll<T extends Element>(selector: string): DOMWrapper<T>[]
  findAll(selector: string): DOMWrapper<Element>[] {
    return this.findAllDOMElements(selector).map(node => createDOMWrapper(node))
  }

  // searching by string without specifying component results in WrapperLike object
  findComponent<T extends VaporDefinition>(
    selector: VaporDefinitionSelector<T>
  ): VaporMatch<T>
  findComponent<T extends never>(selector: string): WrapperLike
  // Find Component Options aka plain object
  findComponent<
    Props,
    RawBindings = any,
    D = any,
    C extends ComputedOptions = ComputedOptions,
    M extends MethodOptions = MethodOptions
  >(
    selector: ComponentOptions<Props, RawBindings, D, C, M>
  ): VueWrapper<CreateComponentPublicInstance<Props, RawBindings, D, C, M>>
  findComponent<T extends ComponentOptions>(
    selector: string
  ): VueWrapper<
    T extends ComponentOptions<
      infer Props,
      infer RawBindings,
      infer D,
      infer C,
      infer M
    >
      ? CreateComponentPublicInstance<Props, RawBindings, D, C, M>
      : VueWrapper<CreateComponentPublicInstance>
  >
  // searching for component created via defineComponent results in VueWrapper of proper type
  findComponent<T extends DefinedComponent>(
    selector: T | Exclude<FindComponentSelector, FunctionalComponent<any>>
  ): VueWrapper<InstanceType<T>>
  // Generic SFCs emitted by vue-tsc have a generic call signature instead of
  // the construct signature used by DefinedComponent. The discriminator is the
  // `__ctx` property on the return type that vue-tsc adds and ordinary generic
  // functional components do not have; if absent, fall back to the DOMWrapper
  // path below so that `.vm` does not type-check.
  findComponent<T extends (...args: any[]) => VNode>(
    selector: T
  ): unknown extends ReturnType<T>
    ? DOMWrapper<Node>
    : '__ctx' extends keyof ReturnType<T>
      ? VueWrapper
      : DOMWrapper<Node>
  // searching for functional component results in DOMWrapper
  findComponent<T extends FunctionalComponent<any>>(
    selector: T
  ): DOMWrapper<Node>
  findComponent<T extends FunctionalComponent<any>>(
    selector: string
  ): DOMWrapper<Element>
  // searching by name or ref always results in VueWrapper
  findComponent<T extends never>(
    selector: NameSelector | RefSelector
  ): VueWrapper
  findComponent<T extends ComponentPublicInstance>(
    selector: T | FindComponentSelector
  ): VueWrapper<T>
  // catch all declaration
  findComponent<T extends never>(selector: FindComponentSelector): WrapperLike

  findComponent(selector: FindComponentSelector): ComponentMatch {
    if (typeof selector === 'object' && 'ref' in selector) {
      const currentComponent = this.getCurrentComponent()
      if (!currentComponent) return createWrapperError('VueWrapper')
      let result = currentComponent.refs[selector.ref]

      // When using ref inside v-for, then refs contains array of component instances
      if (Array.isArray(result)) {
        result = result.length ? result[0] : undefined
      }

      if (result && !(result instanceof Node)) {
        if ((result as ComponentPublicInstance).$) {
          return createVueWrapper(null, result as ComponentPublicInstance)
        }
        // A ref to a Vapor child holds its exposed bindings, not an instance.
        const vapor = findVaporRefTarget(currentComponent, result as object)
        if (vapor) return wrapComponent(vapor)
      }
      return createWrapperError('VueWrapper')
    }

    const currentComponent = this.getDiscoveryComponent()
    if (!currentComponent) return createWrapperError('VueWrapper')
    if (isVaporInstance(currentComponent)) {
      const [component] = this.findInVaporScope(
        currentComponent,
        selector,
        true
      )
      return component
        ? wrapComponent(component)
        : createWrapperError('VueWrapper')
    }

    let rootComponent: ObservedChild | undefined
    if (
      matches(currentComponent.vnode, selector) &&
      this.element.contains(currentComponent.vnode.el as Node)
    ) {
      // Only CSS selectors can resolve to the component rendered at the root.
      // Vue types the interop instance as a VDOM one.
      const rendered = currentComponent.subTree
        .component as ObservedChild | null
      rootComponent =
        typeof selector === 'string'
          ? (rendered ?? currentComponent)
          : currentComponent
      // A Vapor child in an inactive branch is not found, as by definition.
      if (isVaporInstance(rootComponent) && !isDiscoverable(rootComponent)) {
        rootComponent = undefined
      } else if (
        typeof selector === 'string' ||
        matchesDefinition(currentComponent.vnode, selector)
      ) {
        return wrapComponent(rootComponent)
      }
    }

    // rank the candidates before wrapping one of them: a component rendered
    // from the selector wins over the root, which wins over others sharing its name
    const candidates = find(
      currentComponent.subTree,
      selector,
      currentComponent.parent as ObservedChild | null
    )
    const ranked = [
      ...candidates.filter(c => matchesInstanceDefinition(c, selector)),
      ...(rootComponent ? [rootComponent] : []),
      ...candidates.filter(c => !matchesInstanceDefinition(c, selector))
    ]
    for (const component of ranked) {
      const wrapper = wrapComponent(component)
      if (
        component === rootComponent ||
        this.ownsComponent(component, wrapper, selector)
      ) {
        return wrapper
      }
    }
    return createWrapperError('VueWrapper')
  }

  findAllComponents<T extends VaporDefinition>(
    selector: VaporDefinitionSelector<T>
  ): VaporMatch<T>[]
  findAllComponents<T extends never>(selector: string): WrapperLike[]
  findAllComponents<T extends DefinedComponent>(
    selector: T | Exclude<FindAllComponentsSelector, FunctionalComponent<any>>
  ): VueWrapper<InstanceType<T>>[]
  // See findComponent above: vue-tsc generic SFCs are discriminated by `__ctx` in
  // the return type. A plain generic functional component falls through to the
  // FunctionalComponent overloads below.
  findAllComponents<T extends (...args: any[]) => VNode>(
    selector: T
  ): unknown extends ReturnType<T>
    ? DOMWrapper<Node>[]
    : '__ctx' extends keyof ReturnType<T>
      ? VueWrapper[]
      : DOMWrapper<Node>[]
  findAllComponents<T extends FunctionalComponent<any>>(
    selector: T
  ): DOMWrapper<Node>[]
  findAllComponents<T extends FunctionalComponent<any>>(
    selector: string
  ): DOMWrapper<Element>[]
  findAllComponents<T extends never>(selector: NameSelector): VueWrapper[]
  findAllComponents<T extends ComponentPublicInstance>(
    selector: T | FindAllComponentsSelector
  ): VueWrapper<T>[]
  // catch all declaration
  findAllComponents<T extends never>(
    selector: FindAllComponentsSelector
  ): WrapperLike[]

  findAllComponents(selector: FindAllComponentsSelector): ComponentMatch[] {
    const currentComponent = this.getDiscoveryComponent()
    if (!currentComponent) {
      return []
    }
    if (isVaporInstance(currentComponent)) {
      return this.findInVaporScope(currentComponent, selector, false).map(
        component => wrapComponent(component)
      )
    }

    return find(
      currentComponent.subTree,
      selector,
      currentComponent.parent as ObservedChild | null
    ).flatMap(component => {
      const wrapper = wrapComponent(component)
      return this.ownsComponent(component, wrapper, selector) ? [wrapper] : []
    })
  }

  private findInVaporScope(
    scope: ObservedChild,
    selector: FindAllComponentsSelector,
    firstOnly: boolean
  ) {
    const app = scope.appContext.app
    const index = getObservedChildren(app)
    return index
      ? findIndexedComponents(
          index,
          scope,
          selector,
          app._container.getRootNode(),
          firstOnly,
          this.element
        )
      : []
  }

  // whether a component found under the current component is inside this wrapper
  protected ownsComponent(
    _component: ObservedChild,
    _wrapper: Pick<WrapperLike, 'element'>,
    _selector: FindAllComponentsSelector
  ): boolean {
    return true
  }
  abstract setValue(value?: any): Promise<void>

  html(options?: { raw?: boolean }): string {
    const stringNodes = this.getRootNodes().map(node => stringifyNode(node))
    if (options?.raw) return stringNodes.join('')

    return stringNodes
      .map(node =>
        beautify.html(node, {
          unformatted: ['code', 'pre', 'em', 'strong', 'span'],
          indent_inner_html: true,
          indent_size: 2,
          inline_custom_elements: false
          // TODO the cast can be removed when @types/js-beautify will be up-to-date
        } as HTMLBeautifyOptions)
      )
      .join('\n')
  }

  classes(): string[]
  classes(className: string): boolean
  classes(className?: string): string[] | boolean {
    const classes = isElement(this.element)
      ? Array.from(this.element.classList)
      : []

    if (className) return classes.includes(className)

    return classes
  }

  attributes(): { [key: string]: string }
  attributes(key: string): string | undefined
  attributes(key?: string): { [key: string]: string } | string | undefined {
    const attributeMap: Record<string, string> = {}
    if (isElement(this.element)) {
      const attributes = Array.from(this.element.attributes)
      for (const attribute of attributes) {
        // `name` keeps the namespace prefix (e.g. `xlink:href`), `localName`
        // drops it, which loses the attribute or lets a same-named plain
        // attribute overwrite it
        attributeMap[attribute.name] = attribute.value
      }
    }

    return key ? attributeMap[key] : attributeMap
  }

  text() {
    return this.getRootNodes().map(textContent).join('')
  }

  exists() {
    return true
  }

  get<K extends keyof HTMLElementTagNameMap>(
    selector: K
  ): Omit<DOMWrapper<HTMLElementTagNameMap[K]>, 'exists'>
  get<K extends keyof SVGElementTagNameMap>(
    selector: K
  ): Omit<DOMWrapper<SVGElementTagNameMap[K]>, 'exists'>
  get<T extends Element = Element>(
    selector: string
  ): Omit<DOMWrapper<T>, 'exists'>
  get<T extends Node = Node>(
    selector: string | RefSelector
  ): Omit<DOMWrapper<T>, 'exists'>
  get(selector: string | RefSelector): Omit<DOMWrapper<Node>, 'exists'> {
    const result = this.find(selector)
    if (result.exists()) {
      return result
    }

    const target =
      typeof selector === 'string' ? selector : `ref ${selector.ref}`
    throw new Error(`Unable to get ${target} within: ${this.html()}`)
  }

  getComponent<T extends VaporDefinition>(
    selector: VaporDefinitionSelector<T>
  ): VaporMatch<T> & { exists: never }
  getComponent<T extends never>(selector: string): Omit<WrapperLike, 'exists'>
  getComponent<T extends DefinedComponent>(
    selector: T | Exclude<FindComponentSelector, FunctionalComponent<any>>
  ): Omit<VueWrapper<InstanceType<T>>, 'exists'>
  // vue-tsc generic SFCs share the same `__ctx` discriminator as findComponent.
  // A plain generic functional component must keep resolving to DOMWrapper so that
  // accessing `.vm` does not type-check at runtime.
  getComponent<T extends (...args: any[]) => VNode>(
    selector: T
  ): unknown extends ReturnType<T>
    ? Omit<DOMWrapper<Element>, 'exists'>
    : '__ctx' extends keyof ReturnType<T>
      ? Omit<VueWrapper, 'exists'>
      : Omit<DOMWrapper<Element>, 'exists'>
  // searching for functional component results in DOMWrapper
  getComponent<T extends FunctionalComponent<any>>(
    selector: T | string
  ): Omit<DOMWrapper<Element>, 'exists'>
  // searching by name or ref always results in VueWrapper
  getComponent<T extends never>(
    selector: NameSelector | RefSelector
  ): Omit<VueWrapper, 'exists'>
  getComponent<T extends ComponentPublicInstance>(
    selector: T | FindComponentSelector
  ): Omit<VueWrapper<T>, 'exists'>
  // catch all declaration
  getComponent<T extends never>(
    selector: FindComponentSelector
  ): Omit<WrapperLike, 'exists'>
  getComponent(
    selector: FindComponentSelector
  ): Omit<ComponentMatch, 'exists'> {
    const result = this.findComponent(selector)

    if (result.exists()) {
      return result
    }

    let message = 'Unable to get '
    if (typeof selector === 'string') {
      message += `component with selector ${selector}`
    } else if ('name' in selector) {
      message += `component with name ${selector.name}`
    } else if ('ref' in selector) {
      message += `component with ref ${selector.ref}`
    } else {
      message += 'specified component'
    }
    message += ` within: ${this.html()}`
    throw new Error(message)
  }

  protected isDisabled = () => {
    const validTagsToBeDisabled = [
      'BUTTON',
      'COMMAND',
      'FIELDSET',
      'KEYGEN',
      'OPTGROUP',
      'OPTION',
      'SELECT',
      'TEXTAREA',
      'INPUT'
    ]
    const hasDisabledAttribute = this.attributes().disabled !== undefined
    const elementCanBeDisabled =
      isElement(this.element) &&
      validTagsToBeDisabled.includes(this.element.tagName)

    return hasDisabledAttribute && elementCanBeDisabled
  }

  isVisible() {
    return isElement(this.element) && isElementVisible(this.element)
  }

  protected abstract getCurrentComponent(): ComponentInternalInstance | void

  // The component whose tree a definition, name or CSS lookup searches.
  protected getDiscoveryComponent(): ObservedChild | void {
    return this.getCurrentComponent()
  }

  protected getComponentRefs(): Record<string, unknown> | undefined {
    return this.getCurrentComponent()?.refs
  }

  async trigger(
    eventString: DomEventNameWithModifier,
    options?: TriggerOptions
  ): Promise<void>
  async trigger(eventString: string, options?: TriggerOptions): Promise<void>
  async trigger(eventString: string, options?: TriggerOptions) {
    if (options && options['target']) {
      throw Error(
        `[vue-test-utils]: you cannot set the target value of an event. See the notes section ` +
          `of the docs for more details—` +
          `https://vue-test-utils.vuejs.org/api/wrapper/trigger.html`
      )
    }

    if (this.element && !this.isDisabled()) {
      const event = createDOMEvent(eventString, options)
      // see https://github.com/vuejs/test-utils/issues/1854
      // fakeTimers provoke an issue as Date.now() always return the same value
      // and Vue relies on it to determine if the handler should be invoked
      // see https://github.com/vuejs/core/blob/5ee40532a63e0b792e0c1eccf3cf68546a4e23e9/packages/runtime-dom/src/modules/events.ts#L100-L104
      // we workaround this issue by manually setting _vts to Date.now() + 1
      // thus making sure the event handler is invoked
      event._vts = Date.now() + 1
      this.element.dispatchEvent(event)
    }

    return nextTick()
  }
}
