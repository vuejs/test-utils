import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { mount } from '../src'
import Hello from './components/Hello.vue'

describe('attributes', () => {
  it('returns an object with attributes', () => {
    const value = 'value'
    const component = {
      render() {
        return h('div', { attribute: value })
      }
    }
    const wrapper = mount(component)
    expect(wrapper.attributes()).toEqual({ attribute: value })
  })

  it('returns empty object if wrapper does not contain any attributes', () => {
    const component = {
      render() {
        return h('div', 'text')
      }
    }
    const wrapper = mount(component)
    expect(wrapper.attributes()).toEqual({})
  })

  it('returns the given attribute if wrapper contains attribute matching value', () => {
    const value = 'value'
    const component = {
      render() {
        return h('div', { attribute: value })
      }
    }
    const wrapper = mount(component)
    expect(wrapper.attributes('attribute')).toEqual(value)
  })

  it('returns undefined if the wrapper does not contain the matching value', () => {
    const value = 'value'
    const component = {
      render() {
        return h('div', { attribute: value })
      }
    }
    const wrapper = mount(component)
    expect(wrapper.attributes('fake')).toEqual(undefined)
  })

  it('only returns attributes present on the element for object property names', () => {
    const wrapper = mount({ template: '<div />' })
    expect(wrapper.attributes('constructor')).toBeUndefined()
    expect(wrapper.attributes('__proto__')).toBeUndefined()

    wrapper.element.setAttribute('constructor', 'one')
    wrapper.element.setAttribute('__proto__', 'two')
    expect(wrapper.attributes('constructor')).toBe('one')
    expect(wrapper.attributes('__proto__')).toBe('two')
    expect(wrapper.attributes()).toEqual({
      constructor: 'one',
      ['__proto__']: 'two'
    })
  })

  it('returns attributes on a stubbed component', () => {
    const Component = {
      template: '<hello class="hello-outside" data-testid="hello" disabled />',
      components: { Hello }
    }

    const wrapper = mount(Component, {
      global: {
        stubs: ['Hello']
      }
    })

    expect(wrapper.findComponent('.hello-outside').attributes()).toEqual({
      class: 'hello-outside',
      'data-testid': 'hello',
      disabled: ''
    })
  })

  it('returns namespaced attributes with their prefix', () => {
    const component = {
      template: '<svg><use xlink:href="#icon" href="#fallback" /></svg>'
    }
    const wrapper = mount(component)
    const use = wrapper.find('use')

    expect(use.attributes()).toEqual({
      'xlink:href': '#icon',
      href: '#fallback'
    })
    expect(use.attributes('xlink:href')).toEqual('#icon')
  })

  it('uses the last value for attributes with the same qualified name', async () => {
    const wrapper = mount({
      props: ['icon'],
      template: '<svg><use :xlink:href="icon" /></svg>'
    })
    const use = wrapper.get('use')
    use.element.setAttribute('xlink:href', '#fallback')
    await wrapper.setProps({ icon: '#updated' })

    expect(use.attributes()['xlink:href']).toBe('#updated')
    expect(use.attributes('xlink:href')).toBe('#updated')
  })
})
