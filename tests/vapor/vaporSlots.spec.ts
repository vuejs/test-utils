import { afterEach, describe, expect, test, vi } from 'vitest'
import * as Vue from 'vue'
import {
  type Plugin,
  defineComponent,
  h,
  nextTick,
  ref,
  watchEffect
} from 'vue'
import {
  type VueWrapper,
  enableAutoUnmount,
  mount,
  shallowMount
} from '../../src'
import Card from './Card.vue'
import CardHarness from './CardHarness.vue'
import Greeting from './Greeting.vue'
import StubbedChild from './StubbedChild.vue'
import Unexposed from './Unexposed.vue'

// Keep Vue 3.5 type checks working without importing 3.6-only exports by name.
const { createComponent, vaporInteropPlugin } = Vue as unknown as {
  createComponent: (component: object, props: () => object) => unknown
  vaporInteropPlugin: Plugin
}

describe('Vapor slots', () => {
  enableAutoUnmount(afterEach)

  test('renders native slots supplied by a compiled Vapor test parent', async () => {
    const wrapper = mount(CardHarness, { experimentalVapor: true })

    expect(wrapper.get('section p').text()).toBe('Default content')
    expect(wrapper.get('header').text()).toBe('My card')
    expect(wrapper.get('[data-test="count"]').text()).toBe('0')

    await wrapper.get('button').trigger('click')
    expect(wrapper.get('[data-test="count"]').text()).toBe('1')
  })

  test('treats undefined slots as omitted', () => {
    const wrapper = mount(Greeting, {
      experimentalVapor: true,
      props: { name: 'Ada' },
      slots: undefined
    })

    // The presence of the slots key alone should not prevent rendering.
    expect(wrapper.text()).toBe('Hello, Ada!')
  })

  test('renders a Vapor component and targets the component under test', () => {
    const wrapper = mount(Card, {
      experimentalVapor: true,
      slots: { default: Unexposed }
    })

    expect(wrapper.element).toBe(wrapper.get('article').element)
    const child = wrapper.getComponent(Unexposed)
    expect(wrapper.get('section').element.contains(child.element)).toBe(true)
    expect(wrapper.get('header').text()).toBe('Untitled')
  })

  test('updates a Vapor component from slot props without recreating it', async () => {
    const wrapper = mount(Card, {
      experimentalVapor: true,
      slots: {
        details: (slotProps: { count: number }) =>
          createComponent(Greeting, () => ({ name: `#${slotProps.count}` }))
      }
    })
    const child = wrapper.getComponent(Greeting)
    const { element } = child
    expect(child.text()).toBe('Hello, #0!')

    await wrapper.get('button').trigger('click')
    expect(child.text()).toBe('Hello, #1!')
    expect(wrapper.getComponent(Greeting).element).toBe(element)
  })

  test('replaces DOM nodes returned by a slot function', async () => {
    const wrapper = mount(Card, {
      experimentalVapor: true,
      slots: {
        title: () => null,
        details: ({ count }: { count: number }) => {
          const el = document.createElement('i')
          el.textContent = String(count)
          return count < 2 ? [el] : null
        }
      }
    })
    expect(wrapper.get('i').text()).toBe('0')
    // As in VDOM, empty slot content renders the fallback.
    expect(wrapper.get('header').text()).toBe('Untitled')

    await wrapper.get('button').trigger('click')
    expect(wrapper.findAll('i').map(i => i.text())).toEqual(['1'])
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('i').exists()).toBe(false)
  })

  test('stops the effects of replaced and unmounted native slot content', async () => {
    const source = ref(0)
    const runs: number[] = []
    const wrapper = mount(Card, {
      experimentalVapor: true,
      slots: {
        details: ({ count }: { count: number }) => {
          watchEffect(() => {
            void source.value
            runs.push(count)
          })
          return document.createElement('i')
        }
      }
    })
    await wrapper.get('button').trigger('click')
    runs.length = 0

    source.value++
    await nextTick()
    // Only the effect of the current content runs, not the one for count 0.
    expect(runs).toEqual([1])

    wrapper.unmount()
    source.value++
    await nextTick()
    expect(runs).toEqual([1])
  })

  test('ignores empty values around native slot content', async () => {
    const wrapper = mount(Card, {
      experimentalVapor: true,
      slots: {
        title: () => [null, false],
        details: ({ count }: { count: number }) => [
          count === 1 ? document.createElement('i') : null,
          undefined
        ]
      }
    })
    expect(wrapper.get('header').text()).toBe('Untitled')
    expect(wrapper.text()).toContain('No details')

    await wrapper.get('button').trigger('click')
    expect(wrapper.find('i').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('No details')

    await wrapper.get('button').trigger('click')
    expect(wrapper.find('i').exists()).toBe(false)
    expect(wrapper.text()).toContain('No details')
  })

  test.each([
    { type: 'string', slot: 'Hello' },
    { type: 'VNode', slot: h('b') },
    { type: 'VDOM component', slot: { template: '<b />' } },
    { type: 'function returning a VNode', slot: () => h('b') }
  ])('requires interop for a $type', ({ slot }) => {
    const cleanup = vi.fn()
    const plugin: Plugin = { install: app => app.onUnmount(cleanup) }
    expect(() =>
      mount(Card, {
        experimentalVapor: true,
        slots: { default: slot },
        global: { plugins: [plugin] }
      })
    ).toThrow('Add vaporInteropPlugin to global.plugins')
    // Plugins installed before the error must release their resources.
    expect(cleanup).toHaveBeenCalledOnce()
  })

  describe('with interop', () => {
    const global = { plugins: [vaporInteropPlugin] }

    test('renders strings, VNodes and VDOM components in order', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const Child = { template: '<u>component</u>' }
      const wrapper = mount(Card, {
        experimentalVapor: true,
        slots: {
          title: '<b>title</b>',
          default: ['text ', h('i', 'vnode '), Child, () => [[h('s', 'fn')]]]
        },
        global
      })

      expect(wrapper.get('header b').text()).toBe('title')
      expect(wrapper.get('section').text()).toBe('textvnode componentfn')
      expect(wrapper.getComponent(Child).text()).toBe('component')
      expect(warn).not.toHaveBeenCalled()
      warn.mockRestore()
    })

    test.each([
      { type: 'string', slot: '<i>{{ params.count }}</i>' },
      {
        type: 'template string',
        slot: '<template #details="{ count }"><i>{{ count }}</i></template>'
      },
      {
        type: 'render function',
        slot: ({ count }: { count: number }) => h('i', count)
      }
    ])('patches a scoped $type in place', async ({ slot }) => {
      const wrapper = mount(Card, {
        experimentalVapor: true,
        slots: { details: slot },
        global
      })
      const { element } = wrapper.get('i')
      expect(element.textContent).toBe('0')

      await wrapper.get('button').trigger('click')
      expect(wrapper.get('i').element).toBe(element)
      expect(element.textContent).toBe('1')
    })

    test.each([
      { type: 'string', slot: '<i v-if="params.count === 1">one</i>' },
      {
        type: 'render function',
        slot: ({ count }: { count: number }) =>
          count === 1 ? h('i', 'one') : null
      }
    ])('toggles the fallback of an empty $type', async ({ slot }) => {
      const wrapper = mount(Card, {
        experimentalVapor: true,
        slots: { details: slot },
        global
      })
      const button = wrapper.get('button')
      expect(wrapper.text()).toContain('No details')

      await button.trigger('click')
      expect(wrapper.get('i').text()).toBe('one')
      expect(wrapper.text()).not.toContain('No details')
      await button.trigger('click')
      expect(wrapper.find('i').exists()).toBe(false)
      expect(wrapper.text()).toContain('No details')
    })

    test('renders DOM nodes and VNodes from separate functions only', () => {
      const node = () => document.createElement('i')
      const vnode = () => h('b')
      const wrapper = mount(Card, {
        experimentalVapor: true,
        slots: { default: [node, vnode] },
        global
      })
      expect(
        Array.from(wrapper.get('section').element.children, el => el.localName)
      ).toEqual(['i', 'b'])

      expect(() =>
        mount(Card, {
          experimentalVapor: true,
          slots: { default: () => [node(), vnode()] },
          global
        })
      ).toThrow('The "default" slot mixes DOM nodes or Vapor components')
    })

    // Run the same slots on both renderers, so Vapor stays on par with VDOM.
    type Slots = Record<string, string | (() => unknown)>
    const VdomCard = defineComponent({
      data: () => ({ count: 0 }),
      template: `
        <article>
          <section><slot /></section>
          <button @click="count++">Increment</button>
          <slot name="details" :count="count" />
        </article>`
    })
    describe.each([
      {
        renderer: 'VDOM',
        mountCard: (slots: Slots, plugins: Plugin[] = []) =>
          mount(VdomCard, {
            slots,
            global: { plugins: [vaporInteropPlugin, ...plugins] }
          }) as VueWrapper
      },
      {
        renderer: 'Vapor',
        mountCard: (slots: Slots, plugins: Plugin[] = []) =>
          mount(Card, {
            experimentalVapor: true,
            slots,
            global: { plugins: [vaporInteropPlugin, ...plugins] }
          }) as unknown as VueWrapper
      }
    ])('in a $renderer mount', ({ mountCard }) => {
      test('applies v-show to slot content', async () => {
        const wrapper = mountCard({
          details: '<b v-show="params.count > 0">shown</b>'
        })
        const { style } = wrapper.get<HTMLElement>('b').element
        expect(style.display).toBe('none')

        await wrapper.get('button').trigger('click')
        expect(style.display).toBe('')
      })

      test('runs the hooks of a custom directive in slot content', async () => {
        const calls: unknown[][] = []
        const wrapper = mountCard({ details: '<b v-track="params.count" />' }, [
          app => {
            app.directive('track', {
              mounted: (el, { value }) => calls.push(['mounted', value]),
              updated: (el, { value }) => calls.push(['updated', value]),
              unmounted: () => calls.push(['unmounted'])
            })
          }
        ])
        await wrapper.get('button').trigger('click')
        wrapper.unmount()
        expect(calls).toEqual([['mounted', 0], ['updated', 1], ['unmounted']])
      })

      test('keeps the state of a component whose key is reused in another group', async () => {
        const Row = defineComponent({
          props: { label: { type: String, required: true } },
          setup: props => {
            const initial = props.label
            return () => h('i', `${props.label}:${initial}`)
          }
        })
        const wrapper = mountCard({
          details: (({ count }: { count: number }) => [
            count === 0 ? [h(Row, { key: 'row', label: 'first' })] : [],
            [h(Row, { key: 'row', label: 'second' })]
          ]) as () => unknown
        })
        const texts = () => wrapper.findAll('i').map(row => row.text())
        expect(texts()).toEqual(['first:first', 'second:second'])

        await wrapper.get('button').trigger('click')
        expect(texts()).toEqual(['second:second'])
      })

      test('sets and clears refs in slot content', () => {
        const target = ref<Element | null>(null)
        const callback = vi.fn<(el: unknown) => void>()
        const wrapper = mountCard({
          default: () => [h('i', { ref: target }), h('u', { ref: callback })]
        })
        expect(target.value).toBe(wrapper.get('i').element)
        expect(callback.mock.calls[0]![0]).toBe(wrapper.get('u').element)

        wrapper.unmount()
        expect(target.value).toBeNull()
        expect(callback.mock.lastCall![0]).toBeNull()
      })
    })

    test('unmounts VDOM slot content with the wrapper', () => {
      const unmounted = vi.fn<() => void>()
      const wrapper = mount(Card, {
        experimentalVapor: true,
        slots: {
          default: defineComponent({ unmounted, template: '<b />' })
        },
        global
      })
      wrapper.unmount()
      expect(unmounted).toHaveBeenCalledTimes(1)
    })

    test('stubs slot content but not the mounted component in a shallow mount', () => {
      const VdomChild = { name: 'VdomChild', template: '<b />' }
      const wrapper = shallowMount(Card, {
        experimentalVapor: true,
        // The mounted component is also a child here, so only its root stays real.
        slots: { default: [Card, StubbedChild, VdomChild, '<i>text</i>'] },
        global
      })

      expect(wrapper.element).toBe(wrapper.get('article').element)
      expect(
        Array.from(wrapper.get('section').element.children, el => el.localName)
      ).toEqual(['card-stub', 'stubbed-child-stub', 'vdom-child-stub', 'i'])
      expect(wrapper.getComponent(StubbedChild).element).toBe(
        wrapper.get('stubbed-child-stub').element
      )
    })
  })
})
