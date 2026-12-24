import { describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '../src'
import { RouterLinkStub } from '../src/components/RouterLinkStub'

describe('RouterLinkStub', () => {
  it('renders an <a> element', () => {
    const component = defineComponent({
      template: '<RouterLink :to="{}">link text</RouterLink>'
    })
    const wrapper = mount(component, {
      props: {},
      global: { stubs: { RouterLink: RouterLinkStub } }
    })

    expect(wrapper.get('a').text()).toEqual('link text')
  })

  it('binds slot props', () => {
    const SlotReceiver = defineComponent({
      render: () => h('span'),
      props: ['route', 'href', 'isActive', 'isExactActive', 'navigate']
    })
    const component = defineComponent({
      components: { SlotReceiver },
      template:
        '<RouterLink :to="{}" v-slot="slotProps"><SlotReceiver v-bind="slotProps" /></RouterLink>'
    })
    const wrapper = mount(component, {
      props: {},
      global: { stubs: { RouterLink: RouterLinkStub } }
    })
    const slotVM = wrapper.findComponent(SlotReceiver).vm

    expect(slotVM.route).toBeInstanceOf(Object)
    expect(typeof slotVM.href).toBe('string')
    expect(typeof slotVM.isActive).toBe('boolean')
    expect(typeof slotVM.isExactActive).toBe('boolean')
    expect(slotVM.navigate).toBeInstanceOf(Function)
  })

  it('passes unwrapped slot props', () => {
    const component = defineComponent({
      template: `
        <RouterLink to="/about" custom v-slot="{ route, href, isActive, isExactActive }">
          <a
            :href="href"
            :class="{ active: isActive }"
            :aria-current="isExactActive ? 'page' : undefined"
          >{{ route.fullPath }}</a>
        </RouterLink>`
    })
    const wrapper = mount(component, {
      global: { stubs: { RouterLink: RouterLinkStub } }
    })

    expect(wrapper.html()).toBe('<a href="/" class="">/</a>')
  })
})
