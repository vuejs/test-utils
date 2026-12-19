import { describe, expect, it } from 'vitest'
import { defineComponent, h, inject, provide } from 'vue'
import { mount, shallowMount } from '../../src'

const ThemeProvider = defineComponent({
  props: { theme: { type: String, default: 'light' } },
  setup(props, { slots }) {
    provide('theme', props.theme)
    return () => h('section', ['Provider', slots.default?.()])
  }
})

const Target = defineComponent({
  props: { label: String },
  setup() {
    return { theme: inject('theme') }
  },
  template: '<button>{{ theme }} {{ label }}<slot /></button>'
})

describe('wrapper mounting option', () => {
  it('provides context while keeping the mounted component as the target', async () => {
    const wrapper = mount(Target, {
      wrapper: ThemeProvider,
      props: { label: 'Save' }
    })

    expect(wrapper.vm.theme).toBe('light')
    expect(wrapper.vm.$options).not.toHaveProperty('wrapper')
    expect(wrapper.html()).toBe('<button>light Save</button>')
    expect(wrapper.text()).toBe('light Save')
    expect(wrapper.find('section').exists()).toBe(false)
    expect(wrapper.element.parentElement.tagName).toBe('SECTION')

    await wrapper.setProps({ label: 'Cancel' })
    expect(wrapper.find('button').text()).toBe('light Cancel')
  })

  it('accepts a render function and keeps target props and slots separate', () => {
    const wrapper = mount(Target, {
      wrapper: ({ default: slot }) =>
        h(ThemeProvider, { theme: 'dark' }, { default: slot }),
      props: { label: 'Save' },
      slots: { default: '<strong>!</strong>' }
    })

    expect(wrapper.text()).toBe('dark Save!')
    expect(wrapper.find('strong').exists()).toBe(true)
  })

  it('only stubs children of the mounted component in shallow mode', () => {
    const Child = defineComponent({ template: '<span>Child</span>' })
    const Parent = defineComponent({
      components: { Child },
      template: '<main><Child /></main>'
    })
    const wrapper = shallowMount(Parent, { wrapper: ThemeProvider })

    expect(wrapper.element.parentElement.tagName).toBe('SECTION')
    expect(wrapper.find('child-stub').exists()).toBe(true)
    expect(() => wrapper.getComponent(Child).setProps({})).toThrow(
      'You can only use setProps on your mounted component'
    )
  })

  it('keeps components forwarding the wrapper slot intact in shallow mode', () => {
    const Provider = defineComponent({
      components: { ThemeProvider },
      template: '<section><ThemeProvider><slot /></ThemeProvider></section>'
    })
    const wrapper = shallowMount(Target, { wrapper: Provider })

    expect(wrapper.vm.theme).toBe('light')
  })

  it('mounts through Suspense in shallow mode', () => {
    const Provider = defineComponent({
      template: '<Suspense><slot /></Suspense>'
    })
    const wrapper = shallowMount({ template: '<main />' }, { wrapper: Provider })

    expect(wrapper.element.tagName).toBe('MAIN')
  })

  it('stubs template and function slots supplied to the wrapped target', () => {
    const Child = defineComponent({
      name: 'Child',
      template: '<span>Child</span>'
    })
    const wrapper = shallowMount(Target, {
      wrapper: ThemeProvider,
      global: { components: { Child } },
      slots: { default: ['<Child />', () => h(Child)] }
    })

    expect(wrapper.findAll('child-stub')).toHaveLength(2)
  })

  it('can stub a slot component also used by the render wrapper', () => {
    const Provider = defineComponent({
      name: 'Provider',
      template: '<section><slot /></section>'
    })
    const wrapper = shallowMount({ template: '<main><slot /></main>' }, {
      wrapper: slots => h(Provider, null, slots),
      slots: { default: () => h(Provider) }
    })

    expect(wrapper.element.parentElement.tagName).toBe('SECTION')
    expect(wrapper.find('provider-stub').exists()).toBe(true)
  })

  it('reports a missing default slot and cleans up the mount', () => {
    const attachTo = document.createElement('div')
    expect(() => mount(Target, { attachTo, wrapper: () => h('div') })).toThrow(
      'The component did not mount. Check that the wrapper and any stubs render the default slot.'
    )
    expect(attachTo.childElementCount).toBe(0)
  })
})
