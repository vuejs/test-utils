import { afterEach, assert, describe, expect, test, vi } from 'vitest'
import { createVaporApp } from 'vue'
import { config, enableAutoUnmount, mount } from '../../src'
import ConditionalRoot from './ConditionalRoot.vue'
import Counter from './Counter.vue'
import DiscoveryParent from './DiscoveryParent.vue'
import EventRoot from './EventRoot.vue'
import ProgrammaticEmitParent from './ProgrammaticEmitParent.vue'

describe('Vapor emitted', () => {
  enableAutoUnmount(afterEach)

  test('dispatches and records a programmatic emit from the mounted root', async () => {
    const onChange = vi.fn<(count: number, label: string) => void>()
    const wrapper = mount(EventRoot, {
      experimentalVapor: true,
      props: { onChange }
    })

    await wrapper.emit('change', 42, 'programmatic')

    expect(onChange.mock.calls).toEqual([[42, 'programmatic']])
    expect(wrapper.emitted('change')).toEqual([[42, 'programmatic']])
  })

  test('resolves without emitting after the root is unmounted', async () => {
    const onChange = vi.fn<(count: number, label: string) => void>()
    const wrapper = mount(EventRoot, {
      experimentalVapor: true,
      props: { onChange }
    })
    wrapper.unmount()

    await expect(wrapper.emit('change', 42, 'removed')).resolves.toBeUndefined()

    expect(onChange).not.toHaveBeenCalled()
    expect(wrapper.emitted('change')).toBeUndefined()
  })

  test('emits through Vue even when a plugin supplies a dispatchEvent method', async () => {
    const registry = config.plugins.VaporWrapper
    const plugins = registry.installedPlugins.slice()
    const dispatchEvent = vi.fn<() => void>()
    const onChange = vi.fn<(count: number, label: string) => void>()
    try {
      registry.install(() => ({ dispatchEvent }))
      const wrapper = mount(EventRoot, {
        experimentalVapor: true,
        props: { onChange }
      })

      await wrapper.emit('change', 42, 'programmatic')

      expect(onChange.mock.calls).toEqual([[42, 'programmatic']])
      expect(wrapper.emitted('change')).toEqual([[42, 'programmatic']])
      expect(dispatchEvent).not.toHaveBeenCalled()
    } finally {
      registry.installedPlugins = plugins
    }
  })

  test('dispatches from the selected child and waits for its parent to render', async () => {
    const root = mount(ProgrammaticEmitParent, { experimentalVapor: true })
    const [first, second] = root.findAllComponents(Counter)
    assert(first && second, 'Expected to find both Vapor children')

    const update = second.emit('change', 42)
    expect(root.get('output').text()).toBe('none')
    await update

    expect(root.get('output').text()).toBe('second:42')
    expect(second.emitted('change')).toEqual([[42]])
    expect(first.emitted('change')).toBeUndefined()
    expect(root.emitted('change')).toBeUndefined()
  })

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

  test('records native clicks once per discovered child until it unmounts', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'] }
    })
    await root.get('button').trigger('click')
    const [first, second] = root.findAllComponents(Counter)
    assert(first && second)
    expect(first.emitted('click')).toBeUndefined()

    const button = root.getComponent(Counter).get('button').element
    button.click()
    expect(first.emitted('click')).toEqual([[expect.any(MouseEvent)]])
    expect(second.emitted('click')).toBeUndefined()

    // A retained button can still dispatch after its component is removed.
    await root.setProps({ ids: ['second'] })
    button.click()
    expect(first.emitted('click')).toHaveLength(1)
  })

  test('moves native listeners to a discovered child’s replacement root', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], conditional: true, show: true }
    })
    const child = root.getComponent(ConditionalRoot)
    const oldButton = child.get('button').element
    await root.setProps({ show: false })
    await root.setProps({ show: true })

    const found = root.getComponent(ConditionalRoot)
    oldButton.dispatchEvent(new Event('focus'))
    const focus = new Event('focus')
    found.element.dispatchEvent(focus)
    expect(child.emitted('focus')).toEqual([[focus]])
    await found.trigger('click')
    expect(child.emitted('click')).toEqual([['component']])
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

  test('records and forwards events with a getter-only DevTools hook until the last mount unmounts', async () => {
    const key = '__VUE_DEVTOOLS_GLOBAL_HOOK__'
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    const hook = {
      emit: vi.fn<(event: string, ...payload: unknown[]) => void>(),
      cleanupBuffer: () => false
    }
    const descriptor = {
      configurable: true,
      enumerable: false,
      get: () => hook,
      set: undefined
    }
    Object.defineProperty(globalThis, key, descriptor)

    try {
      const first = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'First' }
      })
      const second = mount(DiscoveryParent, {
        experimentalVapor: true,
        props: { ids: ['before'] },
        global: { components: { Bridge: EventRoot } }
      })
      await first.get('button').trigger('click')
      expect(
        second.findAllComponents(Counter).map(child => child.text())
      ).toEqual(['before:0'])

      // App creation alone resets Vue's runtime hook, even without a mount.
      createVaporApp(Counter)
      await first.get('button').trigger('click')
      await second.setProps({ ids: ['after'] })

      expect(first.emitted('change')).toEqual([[1], [2]])
      expect(
        second.findAllComponents(Counter).map(child => child.text())
      ).toEqual(['after:0'])
      const events = hook.emit.mock.calls.map(([event]) => event)
      expect(events.filter(event => event === 'component:emit')).toHaveLength(2)
      expect(events).toContain('component:removed')

      first.unmount()
      expect(Reflect.get(globalThis, key)).not.toBe(hook)
      createVaporApp(Counter)
      await second.get('button').trigger('click')
      expect(second.getComponent(Counter).emitted('change')).toEqual([[1]])
      second.unmount()
      expect(Object.getOwnPropertyDescriptor(globalThis, key)).toEqual(
        descriptor
      )

      expect(() =>
        mount(Counter, {
          experimentalVapor: true,
          props: {
            label: 'Failed',
            observe: () => {
              throw new Error('setup failed')
            }
          }
        })
      ).toThrow('setup failed')
      expect(Object.getOwnPropertyDescriptor(globalThis, key)).toEqual(
        descriptor
      )
    } finally {
      if (original) Object.defineProperty(globalThis, key, original)
      else Reflect.deleteProperty(globalThis, key)
    }
  })

  test('uses the DevTools hook setter to install and release the bridge', () => {
    const key = '__VUE_DEVTOOLS_GLOBAL_HOOK__'
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    const hook = { emit() {} }
    let current: unknown = hook
    const descriptor = {
      configurable: true,
      enumerable: false,
      get: () => current,
      set: vi.fn<(value: unknown) => void>(value => {
        current = value
      })
    }
    Object.defineProperty(globalThis, key, descriptor)

    try {
      const wrapper = mount(EventRoot, { experimentalVapor: true })
      const bridge = Reflect.get(globalThis, key)
      expect(bridge).not.toBe(hook)
      expect(descriptor.set.mock.calls).toEqual([[bridge]])
      expect(Object.getOwnPropertyDescriptor(globalThis, key)).toEqual(
        descriptor
      )

      wrapper.unmount()
      expect(descriptor.set.mock.calls).toEqual([[bridge], [hook]])
      expect(Reflect.get(globalThis, key)).toBe(hook)
    } finally {
      if (original) Object.defineProperty(globalThis, key, original)
      else Reflect.deleteProperty(globalThis, key)
    }
  })

  test('records events after a global stub restores an old VTU hook', async () => {
    const key = '__VUE_DEVTOOLS_GLOBAL_HOOK__'
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    const first = mount(Counter, {
      experimentalVapor: true,
      props: { label: 'First' }
    })

    // Vitest saves the live bridge, then restores it after its owner unmounts.
    const replacement = { emit() {} }
    vi.stubGlobal(key, replacement)
    try {
      first.unmount()
      expect(Reflect.get(globalThis, key)).toBe(replacement)
    } finally {
      vi.unstubAllGlobals()
    }

    try {
      const vdom = mount({ emits: ['change'], template: '<div />' })
      vdom.vm.$emit('change', 'vdom')
      expect(vdom.emitted('change')).toEqual([['vdom']])

      const vapor = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Next' }
      })
      createVaporApp(Counter)
      await vapor.get('button').trigger('click')
      expect(vapor.emitted('change')).toEqual([[1]])
      vapor.unmount()
      expect(Object.getOwnPropertyDescriptor(globalThis, key)).toEqual(original)
    } finally {
      if (original) Object.defineProperty(globalThis, key, original)
      else Reflect.deleteProperty(globalThis, key)
    }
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
    createVaporApp(Counter)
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

  test('keeps recording VDOM events when a Vapor plugin throws during mount', () => {
    const vdom = mount({ emits: ['change'], template: '<div />' })
    vdom.vm.$emit('change', 'before')

    const plugin = () => {
      throw new Error('plugin failed')
    }
    expect(() =>
      mount(EventRoot, {
        experimentalVapor: true,
        global: { plugins: [plugin] }
      })
    ).toThrow('plugin failed')

    vdom.vm.$emit('change', 'after')
    expect(vdom.emitted('change')).toEqual([['before'], ['after']])
  })
})
