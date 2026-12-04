import { afterEach, assert, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '../../src'
import ConditionalRoot from './ConditionalRoot.vue'
import Counter from './Counter.vue'
import DiscoveryParent from './DiscoveryParent.vue'
import EventRoot from './EventRoot.vue'

describe('Vapor emitted', () => {
  enableAutoUnmount(afterEach)

  test('records root component emits but not native events on a multi-root mount', async () => {
    const wrapper = mount(EventRoot, { experimentalVapor: true })

    await wrapper.get('#native').trigger('click')
    await wrapper.get('.counter button').trigger('click')
    expect(wrapper.emitted()).toEqual({ ready: [[]] })
    expect(wrapper.emitted('change')).toBeUndefined()

    await wrapper.get('#root').trigger('click')
    await wrapper.get('#root').trigger('click')
    expect(wrapper.emitted('change')).toEqual([
      [7, 'root'],
      [7, 'root']
    ])
    expect(wrapper.emitted('click')).toBeUndefined()
  })

  test('records custom events per child instance before lookup', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'] },
      global: { components: { Bridge: EventRoot } }
    })

    await root.get('[aria-label="second"] button').trigger('click')
    const [first, second] = root.findAllComponents(Counter)
    assert(first && second, 'Expected to find both Vapor children')

    expect(second.emitted()).toEqual({ change: [[1]] })
    expect(second.emitted('change')).toEqual([[1]])
    expect(first.emitted('change')).toBeUndefined()
    expect(root.emitted('change')).toBeUndefined()

    root.unmount()
    expect(second.emitted()).toEqual({})
  })

  test('records setup emits from a discovered Vapor child', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { components: { Bridge: EventRoot } }
    })

    expect(root.getComponent(EventRoot).emitted('ready')).toEqual([[]])
    expect(root.emitted('ready')).toBeUndefined()
  })

  test('records native events on the initial element root unless declared as an emit', async () => {
    const wrapper = mount(ConditionalRoot, {
      experimentalVapor: true,
      props: { show: true }
    })
    const button = wrapper.get('button').element
    const focus = new Event('focus')

    button.dispatchEvent(focus)
    await wrapper.trigger('click')
    expect(wrapper.emitted('focus')).toEqual([[focus]])
    expect(wrapper.emitted('click')).toEqual([['component']])

    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await wrapper.trigger('focus')
    expect(wrapper.emitted('focus')).toEqual([[focus]])
  })

  test('isolates history per mount without changing mount listeners', async () => {
    const onChange = vi.fn<(value: number) => void>()
    const first = mount(Counter, {
      experimentalVapor: true,
      props: { label: 'First', onChange }
    })
    const second = mount(Counter, {
      experimentalVapor: true,
      props: { label: 'Second' }
    })
    expect(first.emitted()).toEqual({})
    await first.get('button').trigger('click')
    await first.get('button').trigger('click')
    await second.get('button').trigger('click')

    expect(onChange.mock.calls).toEqual([[1], [2]])
    expect(first.emitted('change')).toEqual([[1], [2]])
    expect(second.emitted('change')).toEqual([[1]])
    expect(first.emitted('click')).toEqual([
      [expect.any(MouseEvent)],
      [expect.any(MouseEvent)]
    ])
    expect(second.emitted('click')).toEqual([[expect.any(MouseEvent)]])

    first.unmount()
    await second.get('button').trigger('click')
    expect(first.emitted()).toEqual({})
    expect(second.emitted('change')).toEqual([[1], [2]])
  })
})
