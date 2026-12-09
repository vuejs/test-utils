import { describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '../../src'

describe('mounting options: other', () => {
  it('passes other options as $options to component', () => {
    const TestComponent = defineComponent({ template: '<div>test</div>' })
    const optionContent = {}
    const wrapper = mount(TestComponent, {
      someUnknownOption: optionContent
    })
    expect(wrapper.vm.$options.someUnknownOption).toBe(optionContent)
  })

  it('warns on deprecated `method` option and methods are preserved', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementationOnce(() => {})

    const TestComponent = defineComponent({
      template: '<div>{{ sayHi() }}</div>',
      methods: {
        sayHi() {
          return 'hi'
        }
      }
    })

    const wrapper = mount(TestComponent, { methods: {} })

    expect(spy).toHaveBeenCalledTimes(1)
    expect(wrapper.html()).toBe('<div>hi</div>')

    spy.mockRestore()
  })

  // https://github.com/vuejs/test-utils/issues/1029
  it('warns on `global` options passed at the top level', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const Child = defineComponent({ template: '<span>child</span>' })
    const TestComponent = defineComponent({
      components: { Child },
      template: '<div><Child /></div>'
    })

    const wrapper = mount(TestComponent, { stubs: { Child: true } })

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith(
      'Passing a `stubs` option to mount only sets a component option, use `global.stubs` instead.'
    )
    expect(wrapper.html()).toBe('<div><span>child</span></div>')

    spy.mockRestore()
  })

  it.each([
    ['mocks', {}],
    ['plugins', []],
    ['config', {}],
    ['renderStubDefaultSlot', true]
  ])('warns on `%s` passed at the top level', (key, value) => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    mount(defineComponent({ template: '<div />' }), { [key]: value })

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith(
      `Passing a \`${key}\` option to mount only sets a component option, use \`global.${key}\` instead.`
    )

    spy.mockRestore()
  })

  it('does not warn on `global` options passed in `global`', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    mount(defineComponent({ template: '<div />' }), {
      global: {
        stubs: {},
        mocks: {},
        plugins: [],
        config: {},
        renderStubDefaultSlot: true
      }
    })

    expect(spy).not.toHaveBeenCalled()

    spy.mockRestore()
  })
})
