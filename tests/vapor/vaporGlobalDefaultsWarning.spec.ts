import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { config, enableAutoUnmount, mount } from '../../src'
import { getIgnoredVaporGlobalDefaults } from '../../src/createInstance'
import type { GlobalMountOptions } from '../../src/types'
import Greeting from './Greeting.vue'

describe('ignored config.global defaults on Vapor mounts', () => {
  enableAutoUnmount(afterEach)
  afterEach(() => vi.restoreAllMocks())

  beforeEach(() => {
    const original = config.global
    config.global = { ...original }
    return () => {
      config.global = original
    }
  })

  test.each<[string, GlobalMountOptions, string[]]>([
    ['Test Utils defaults', {}, []],
    ['mixins', { mixins: [{}] }, ['mixins']],
    ['mocks', { mocks: { $t: () => '' } }, ['mocks']],
    ['component stubs', { stubs: { Child: true, transition: {} } }, []],
    ['directive stubs', { stubs: { vFocus: true } }, []],
    ['array directive stubs', { stubs: ['Child', 'vFocus'] }, []],
    [
      'object directive stubs',
      { stubs: { vFocus: { mounted() {} } } },
      ['stubs (object directives)']
    ],
    ['disabled directive stubs', { stubs: { vFocus: false } }, []],
    [
      'renderStubDefaultSlot',
      { renderStubDefaultSlot: true },
      ['renderStubDefaultSlot']
    ]
  ])('lists user-set %s', (_, global, ignored) => {
    expect(
      getIgnoredVaporGlobalDefaults({ ...config.global, ...global })
    ).toEqual(ignored)
  })

  // The warning is once per module, so one test covers the whole sequence.
  test('warns once, only for Vapor mounts with user-set defaults', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const Child = defineComponent({ render: () => h('p', 'VDOM') })

    config.global.stubs = { ...config.global.stubs, Child: true }
    // Neither the built-in transition defaults nor configured components warn.
    mount(Greeting, { experimentalVapor: true, props: { name: 'Ada' } })
    expect(warn).not.toHaveBeenCalled()

    config.global.mocks = { $t: () => 'translated' }
    config.global.stubs = { ...config.global.stubs, vFocus: { mounted() {} } }

    // VDOM mounts still use these defaults, so they never warn.
    mount(Child)
    expect(warn).not.toHaveBeenCalled()

    mount(Greeting, { experimentalVapor: true, props: { name: 'Ada' } })
    expect(warn).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledWith(
      'Vapor mounting ignores VDOM-only defaults set in config.global: mocks, stubs (object directives). They still apply to VDOM mounts.'
    )

    config.global.mixins = [{}]
    mount(Greeting, { experimentalVapor: true, props: { name: 'Ada' } })
    expect(warn).toHaveBeenCalledOnce()
  })
})
