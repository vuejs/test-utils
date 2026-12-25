import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as mockVue from '@vue/compat'
import { mount } from '../../src'

vi.mock('vue', () => mockVue)
const { configureCompat, defineComponent, h } = mockVue
// @ts-expect-error @vue/compat does not expose default export in types
const Vue = mockVue.default as typeof mockVue

describe('@vue/compat build', () => {
  describe.each(['suppress-warning', false])(
    'when RENDER_FUNCTION compat is %p',
    RENDER_FUNCTION => {
      beforeEach(() => {
        configureCompat({ MODE: 3, RENDER_FUNCTION })
      })

      it('renders default slot content when renderStubDefaultSlot is true', () => {
        const Foo = { template: '<div><slot></slot></div>' }
        const Component = {
          components: { Foo },
          template: '<foo>test</foo>'
        }

        const wrapper = mount(Component, {
          global: {
            stubs: { Foo: true },
            renderStubDefaultSlot: true
          }
        })

        expect(wrapper.html()).toBe('<foo-stub>test</foo-stub>')
      })

      it('correctly renders transition', () => {
        const Component = defineComponent({
          template: '<transition><div class="hello"></div></transition>'
        })
        const wrapper = mount(Component)

        expect(wrapper.find('.hello').exists()).toBe(true)
      })
    }
  )

  it('finds components declared with legacy Vue.extend', () => {
    configureCompat({ MODE: 3, GLOBAL_EXTEND: 'suppress-warning' })

    const LegacyComponent = Vue.extend({
      template: '<div>LEGACY</div>'
    })

    const Component = defineComponent({
      components: {
        LegacyComponent
      },
      template: '<div><legacy-component /></div>'
    })
    const wrapper = mount(Component)

    expect(wrapper.findComponent(LegacyComponent).exists()).toBe(true)
  })

  it('correctly mounts legacy functional component', () => {
    configureCompat({ MODE: 3, COMPONENT_FUNCTIONAL: 'suppress-warning' })

    const Component = defineComponent({
      functional: true,
      render: () => h('div', 'test')
    })
    const wrapper = mount(Component)

    expect(wrapper.html()).toBe('<div>test</div>')
  })

  it('does not stub root legacy functional component when shallow', () => {
    configureCompat({
      MODE: 3,
      GLOBAL_EXTEND: 'suppress-warning',
      COMPONENT_FUNCTIONAL: 'suppress-warning'
    })

    const Foo = {
      name: 'Foo',
      functional: true,
      render: () => h('div', 'test')
    }
    const wrapper = mount(Foo, { shallow: true })

    expect(wrapper.html()).toBe('<div>test</div>')
  })

  it('correctly mounts legacy functional component wrapped in Vue.extend', () => {
    configureCompat({
      MODE: 3,
      GLOBAL_EXTEND: 'suppress-warning',
      COMPONENT_FUNCTIONAL: 'suppress-warning'
    })

    const Component = Vue.extend({
      functional: true,
      render: () => h('div', 'test')
    })
    const wrapper = mount(Component)

    expect(wrapper.html()).toBe('<div>test</div>')
  })

  it('correctly stubs legacy component wrapped in Vue.extend', () => {
    configureCompat({
      MODE: 3,
      GLOBAL_EXTEND: 'suppress-warning'
    })

    const Foo = Vue.extend({
      name: 'Foo',
      template: '<div>original</div>'
    })

    const FooStub = { template: '<div>stubbed</div>' }

    const Component = {
      components: { NamedAsNotFoo: Foo },
      template: '<named-as-not-foo />'
    }

    const wrapper = mount(Component, {
      global: {
        stubs: {
          Foo: FooStub
        }
      }
    })

    expect(wrapper.html()).toBe('<div>stubbed</div>')
  })

  // https://github.com/vuejs/test-utils/issues/2333
  it('keeps props from legacy mixins and extends in stubs', () => {
    configureCompat({ MODE: 3, GLOBAL_EXTEND: 'suppress-warning' })

    const Foo = {
      extends: Vue.extend({ props: { foo: String } }),
      mixins: [Vue.extend({ props: { bar: String } })],
      template: '<div />'
    }
    const Component = {
      components: { Foo },
      template: '<Foo foo="foo" bar="bar" />'
    }

    const wrapper = mount(Component, { shallow: true })

    expect(wrapper.findComponent(Foo).props()).toEqual({
      foo: 'foo',
      bar: 'bar'
    })
  })

  it('correctly uses stubs when stub is legacy component', () => {
    configureCompat({
      MODE: 3,
      GLOBAL_EXTEND: 'suppress-warning',
      GLOBAL_MOUNT: 'suppress-warning'
    })

    const Foo = {
      name: 'Foo',
      template: '<div>original</div>'
    }

    const FooStub = Vue.extend({ template: '<div>stubbed</div>' })

    const Component = {
      components: { NamedAsNotFoo: Foo },
      template: '<named-as-not-foo />'
    }

    const wrapper = mount(Component, {
      global: {
        stubs: {
          Foo: FooStub
        }
      }
    })

    expect(wrapper.findComponent(Foo).html()).toBe('<div>stubbed</div>')
  })

  it('stubs a legacy component by its definition', () => {
    configureCompat({ MODE: 3, GLOBAL_EXTEND: 'suppress-warning' })

    const Legacy = Vue.extend({ template: '<div>original</div>' })
    const LegacyStub = Vue.extend({ template: '<div>stubbed</div>' })
    const Component = { render: () => h('section', [h(Legacy)]) }

    const wrapper = mount(Component, {
      global: { stubs: [{ component: Legacy, stub: LegacyStub }] }
    })

    expect(wrapper.text()).toBe('stubbed')
    expect(wrapper.findComponent(Legacy).exists()).toBe(true)
    expect(wrapper.findComponent(LegacyStub).exists()).toBe(true)
  })

  it('wrapper.vm points to correct instance when component is wrapped with Vue.extend', () => {
    configureCompat({
      MODE: 3,
      GLOBAL_EXTEND: 'suppress-warning',
      GLOBAL_MOUNT: 'suppress-warning'
    })

    const Component = Vue.extend({
      data() {
        return { foo: 'bar' }
      },
      template: '<div></div>'
    })

    const wrapper = mount(Component)

    expect(wrapper.vm.foo).toBe('bar')
  })

  it('correctly passes all props to functional component', async () => {
    configureCompat({
      MODE: 3,
      INSTANCE_LISTENERS: 'suppress-warning',
      INSTANCE_ATTRS_CLASS_STYLE: 'suppress-warning'
    })

    const FunctionalComponent = {
      functional: true,
      render(h: any, context: any) {
        return h('div', context.data, context.props.text)
      }
    }

    const onClick = vi.fn()
    const wrapper = mount(FunctionalComponent, {
      props: {
        class: 'foo',
        text: 'message',
        style: { color: 'red' },
        onClick
      }
    })
    expect(wrapper.text()).toBe('message')
    await wrapper.trigger('click')
    expect(onClick).toHaveBeenCalled()
    expect(wrapper.html()).toBe(
      '<div class="foo" text="message" style="color: red;">message</div>'
    )
  })

  it('does not erase globalProperties added by messing with Vue.prototype', () => {
    configureCompat({
      MODE: 3,
      GLOBAL_PROTOTYPE: 'suppress-warning'
    })

    // @ts-expect-error
    Vue.prototype.$test = 1

    const Component = { template: 'hello ' }
    const wrapper = mount(Component)

    // $test "magically" appears from "Vue.prototype" in compat build
    expect(wrapper.vm.$test).toBe(1)
  })
})
