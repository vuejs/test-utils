import { Fragment, type VNode } from 'vue'
import { config } from './config'
import BaseWrapper from './baseWrapper'
import type WrapperLike from './interfaces/wrapperLike'
import { WrapperType, registerFactory } from './wrapperFactory'
import type { RefSelector, VueElement } from './types'
import { isRefSelector } from './utils'
import { createWrapperError } from './errorWrapper'
import { getRootNodes } from './utils/getRootNodes'
import { isElement } from './utils/isElement'
import { looseEqual } from './utils/vueShared'

export class DOMWrapper<NodeType extends Node> extends BaseWrapper<NodeType> {
  protected readonly subTree: VNode | null | undefined = null

  constructor(element: NodeType | null | undefined, subTree?: VNode | null) {
    if (!element) {
      return createWrapperError('DOMWrapper')
    }
    super(element)
    this.subTree = subTree

    // plugins hook
    config.plugins.DOMWrapper.extend(this)
  }

  private get hasFragmentRoot(): boolean {
    return (
      this.subTree?.type === Fragment && Array.isArray(this.subTree?.children)
    )
  }

  // the anchor has no component reference, walk up from a root element
  private getFragmentComponent() {
    const rootElement = getRootNodes(this.subTree!).find(isElement) as
      | VueElement
      | undefined
    let component = rootElement?.__vueParentComponent
    while (component && component.subTree.el !== this.element) {
      component = component.parent ?? undefined
    }
    return component
  }

  getRootNodes() {
    if (this.hasFragmentRoot) {
      // the wrapped element is only the fragment anchor, collect nested roots
      return getRootNodes(this.getFragmentComponent()?.subTree ?? this.subTree!)
    }
    return [this.wrapperElement]
  }

  getCurrentComponent() {
    if (this.hasFragmentRoot) {
      return this.getFragmentComponent()
    }
    let component = this.element.__vueParentComponent
    while (component?.parent?.vnode.el === this.element) {
      component = component.parent
    }
    return component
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
    const result = super.find(selector)
    if (result.exists() && isRefSelector(selector)) {
      return this.element.contains(result.element)
        ? result
        : createWrapperError('DOMWrapper')
    }

    return result
  }

  protected findAllDOMElements(selector: string): Element[] {
    if (this.hasFragmentRoot) {
      return super.findAllDOMElements(selector)
    }
    return isElement(this.wrapperElement)
      ? Array.from(this.wrapperElement.querySelectorAll(selector))
      : []
  }

  protected ownsComponent(wrapper: WrapperLike): boolean {
    // the current component is the functional one, so results are already scoped
    return this.hasFragmentRoot || this.element.contains(wrapper.element)
  }

  private async setChecked(checked = true) {
    // typecast so we get type safety
    const element = this.element as unknown as HTMLInputElement
    const type = this.attributes().type

    if (type === 'radio' && !checked) {
      throw Error(
        `wrapper.setChecked() cannot be called with parameter false on a '<input type="radio" /> element.`
      )
    }

    // we do not want to trigger an event if the user
    // attempting set the same value twice
    // this is because in a browser setting checked = true when it is
    // already true is a no-op; no change event is triggered
    if (checked === element.checked) {
      return
    }

    element.checked = checked
    this.trigger('input')
    return this.trigger('change')
  }

  setValue(value?: any): Promise<void> {
    const element = this.element as unknown as HTMLInputElement
    const tagName = element.tagName
    const type = this.attributes().type

    if (tagName === 'OPTION') {
      this.setSelected()
      return Promise.resolve()
    } else if (tagName === 'INPUT' && type === 'checkbox') {
      return this.setChecked(value)
    } else if (tagName === 'INPUT' && type === 'radio') {
      return this.setChecked(value)
    } else if (tagName === 'SELECT') {
      const selectElement = element as unknown as HTMLSelectElement
      selectOptions(selectElement, value)
      // no option matches: compare with the option strings, as before
      if (
        selectElement.selectedIndex === -1 &&
        !(selectElement.multiple && value instanceof Set)
      ) {
        if (Array.isArray(value)) {
          for (const option of selectElement.options) {
            option.selected = value.includes(option.value)
          }
        } else {
          element.value = value
        }
      }

      this.trigger('input')
      return this.trigger('change')
    } else if (tagName === 'INPUT' || tagName === 'TEXTAREA') {
      element.value = value

      this.trigger('input')
      // trigger `change` for `v-model.lazy`
      return this.trigger('change')
    } else if (isContentEditable(element)) {
      element.innerHTML = value
      return this.trigger('input')
    } else {
      throw Error(`wrapper.setValue() cannot be called on ${tagName}`)
    }
  }

  private setSelected() {
    const element = this.element as unknown as HTMLOptionElement

    if (element.selected) {
      return
    }

    // todo - review all non-null assertion operators in project
    // search globally for `!.` and with regex `!$`
    element.selected = true
    let parentElement = element.parentElement!

    if (parentElement.tagName === 'OPTGROUP') {
      parentElement = parentElement.parentElement!
    }

    const parentWrapper = new DOMWrapper(parentElement)
    parentWrapper.trigger('input')
    return parentWrapper.trigger('change')
  }
}

// v-model on <select> compares its value with the value bound to each option
// (`:value` can be null, an object, a number...): select the options likewise
function selectOptions(select: HTMLSelectElement, value: unknown) {
  const options = Array.from(select.options)
  const getValue = (option: HTMLOptionElement & { _value?: unknown }) =>
    '_value' in option ? option._value : option.value
  if (!select.multiple) {
    select.selectedIndex = options.findIndex(o =>
      looseEqual(getValue(o), value)
    )
    return
  }
  if (value instanceof Set) {
    for (const option of options) {
      option.selected = value.has(getValue(option))
    }
    return
  }
  const values = Array.isArray(value) ? value : [value]
  for (const option of options) {
    // an option also matches by its string value, as before
    option.selected = values.some(
      v => looseEqual(getValue(option), v) || v === option.value
    )
  }
}

// jsdom does not implement `isContentEditable`: fall back to the closest
// valid `contenteditable` attribute, as an invalid value is inherited
function isContentEditable(node: Node): boolean {
  const { isContentEditable } = node as HTMLElement
  if (typeof isContentEditable === 'boolean') {
    return isContentEditable
  }
  for (let el = isElement(node) ? node : null; el; el = el.parentElement) {
    const value = el.getAttribute('contenteditable')?.toLowerCase()
    if (value === '' || value === 'true' || value === 'plaintext-only') {
      return true
    }
    if (value === 'false') {
      return false
    }
  }
  return false
}

registerFactory(
  WrapperType.DOMWrapper,
  (element, subTree) => new DOMWrapper(element, subTree)
)
