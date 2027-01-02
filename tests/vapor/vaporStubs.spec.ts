import { afterEach, describe, expect, test, vi } from 'vitest'
import * as Vue from 'vue'
import {
  type Plugin,
  type Slot,
  Transition,
  TransitionGroup,
  defineComponent,
  h,
  onUnmounted,
  ref,
  renderSlot,
  resolveComponent,
  watch
} from 'vue'
import {
  RouterLinkStub,
  VaporWrapper,
  config,
  enableAutoUnmount,
  flushPromises,
  mount,
  shallowMount
} from '../../src'
import WithProps from '../components/WithProps.vue'
import Card from './Card.vue'
import ConditionalTransitionOutlet from './ConditionalTransitionOutlet.vue'
import DiscoveryOutlet from './DiscoveryOutlet.vue'
import Greeting from './Greeting.vue'
import PascalCaseNav from './PascalCaseNav.vue'
import SlottedRenderCell from './SlottedRenderCell.vue'
import StaticTeleported from './StaticTeleported.vue'
import StubAliasParent from './StubAliasParent.vue'
import StubbedChild from './StubbedChild.vue'
import StubbedDialogPage from './StubbedDialogPage.vue'
import StubLocalOwner from './StubLocalOwner.vue'
import StubParent from './StubParent.vue'
import StubRenderCell from './StubRenderCell.vue'
import StubTransitions from './StubTransitions.vue'
import UnregisteredNav from './UnregisteredNav.vue'

// Keep Vue 3.5 type checks working without importing a 3.6-only export by name.
const interop = (Vue as unknown as { vaporInteropPlugin: Plugin })
  .vaporInteropPlugin
const defineVaporAsyncComponent = Reflect.get(Vue, 'defineVaporAsyncComponent')

describe('Vapor stubs', () => {
  enableAutoUnmount(afterEach)
  afterEach(() => vi.restoreAllMocks())

  test.each([
    {
      stubs: ['router-link'],
      html: '<router-link-stub to="/x"></router-link-stub>',
      plugins: []
    },
    {
      stubs: { RouterLink: RouterLinkStub },
      html: '<a>Go</a>',
      plugins: [interop]
    }
  ])('resolves an unregistered link to $html', ({ stubs, html, plugins }) => {
    const vdomWarn = vi.fn<(message: string) => void>()
    const vdom = mount(
      { template: '<nav><router-link to="/x">Go</router-link></nav>' },
      {
        global: { stubs, config: { warnHandler: vdomWarn } }
      }
    )
    expect(vdom.html({ raw: true })).toBe(`<nav>${html}</nav>`)
    expect(vdomWarn).not.toHaveBeenCalled()

    const vaporWarn = vi.fn<(message: string) => void>()
    const vapor = mount(UnregisteredNav, {
      experimentalVapor: true,
      global: { stubs, plugins, config: { warnHandler: vaporWarn } }
    })
    expect(vapor.html({ raw: true })).toBe(`<nav>${html}</nav>`)
    expect(vaporWarn).not.toHaveBeenCalled()
  })

  test('does not register a placeholder for an opted-out stub', () => {
    const optedOutWarn = vi.fn<(message: string) => void>()
    const optedOut = shallowMount(UnregisteredNav, {
      experimentalVapor: true,
      global: {
        stubs: { RouterLink: false },
        config: { warnHandler: optedOutWarn }
      }
    })
    expect(optedOut.get('router-link').text()).toBe('Go')
    expect(optedOutWarn.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('Failed to resolve component: router-link')
    ])
  })

  test('stubs the registered link instead of shadowing its PascalCase alias', () => {
    const RegisteredLink = { render: () => h('strong', 'registered') }
    const wrapper = mount(UnregisteredNav, {
      experimentalVapor: true,
      global: {
        plugins: [
          app => {
            app.component('RouterLink', RegisteredLink)
          }
        ],
        stubs: ['router-link']
      }
    })

    expect(wrapper.getComponent(RegisteredLink).element).toBe(
      wrapper.get('router-link-stub').element
    )
  })

  test('resolves a PascalCase stub without shadowing a kebab-case registration', () => {
    const RegisteredLink = { render: () => h('strong', 'registered') }
    const warnHandler = vi.fn<(message: string) => void>()
    const wrapper = mount(PascalCaseNav, {
      experimentalVapor: true,
      global: {
        components: { 'router-link': RegisteredLink },
        stubs: ['router-link'],
        config: { warnHandler }
      }
    })

    expect(wrapper.find('router-link-stub[to="/x"]').exists()).toBe(true)
    expect(wrapper.getComponent(RegisteredLink).attributes('to')).toBe('/y')
    expect(warnHandler).not.toHaveBeenCalled()
  })

  test('keeps resolved async Vapor children synchronous in unstubbed VDOM mounts', async () => {
    const Bridge = defineVaporAsyncComponent(async () => StubbedChild)
    const mountParent = () =>
      mount(
        { render: () => h(StubParent, { name: 'Ada', mixed: true }) },
        {
          global: { plugins: [interop], components: { Bridge } }
        }
      )
    const first = mountParent()
    await flushPromises()
    expect(first.find('strong').exists()).toBe(true)
    const second = mountParent()
    expect(second.find('strong').exists()).toBe(true)
    expect(second.html()).not.toContain('<!--async component-->')
  })

  test('stubs transitions inside Vapor children of a VDOM mount by default', async () => {
    const wrapper = mount(
      {
        components: { StubParent },
        data: () => ({ hide: false }),
        template: `<button @click="hide = true">Hide</button>
          <StubParent name="Ada" transition :hide="hide" />`
      },
      { global: { plugins: [interop] } }
    )
    expect(wrapper.get('p').text()).toBe('transition content')

    // The awaited click should remove the panel without waiting for a CSS leave.
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('p').exists()).toBe(false)
    expect(wrapper.get('transition-group-stub > li').text()).toBe(
      'group content'
    )
  })

  test.each(['v-if', 'wrapper.unmount()'])(
    'unmounts the VDOM child of a stubbed Vapor Transition on %s',
    async removal => {
      const pulse = ref(0)
      const observed = vi.fn()
      const unmounted = vi.fn()
      const Child = defineComponent({
        setup() {
          watch(pulse, observed, { flush: 'sync' })
          onUnmounted(unmounted)
          return () => h('span', 'child')
        }
      })
      const wrapper = mount(
        {
          components: { ConditionalTransitionOutlet, Child },
          props: ['show'],
          template:
            '<ConditionalTransitionOutlet :show="show"><Child /></ConditionalTransitionOutlet>'
        },
        { props: { show: true }, global: { plugins: [interop] } }
      )
      expect(wrapper.get('transition-stub > span').text()).toBe('child')
      pulse.value++
      expect(observed).toHaveBeenCalledTimes(1)

      if (removal === 'v-if') await wrapper.setProps({ show: false })
      else wrapper.unmount()

      // Removing the DOM alone would leave the child's watcher running.
      pulse.value++
      expect(observed).toHaveBeenCalledTimes(1)
      expect(unmounted).toHaveBeenCalledTimes(1)
      expect(wrapper.findAllComponents(Child)).toHaveLength(0)
    }
  )

  test('honors transition stub opt-outs inside Vapor children of a VDOM mount', () => {
    const wrapper = mount(
      { render: () => h(StubParent, { name: 'Ada', transition: true }) },
      { global: { plugins: [interop], stubs: { transition: false } } }
    )

    expect(wrapper.get('main > p').text()).toBe('transition content')
    expect(wrapper.get('transition-group-stub > li').text()).toBe(
      'group content'
    )
  })

  test.each([
    ['transition', Transition, '.dynamic', 'dynamic content'],
    [
      'transition-group',
      TransitionGroup,
      '.dynamic-group',
      'dynamic group content'
    ]
  ] as const)(
    'keeps the slot of a dynamic %s stub in a Vapor child',
    (name, definition, slot, text) => {
      const Parent = { render: () => h(StubTransitions, { dynamic: true }) }
      const stubbed = mount(Parent, { global: { plugins: [interop] } })
      const live = mount(Parent, {
        global: { plugins: [interop], stubs: { [name]: false } }
      })

      const tag = `${name}-stub`
      expect(stubbed.getComponent(definition).element).toBe(
        stubbed.get(tag).element
      )
      expect(stubbed.get(`${tag} > ${slot}`).text()).toBe(text)
      expect(live.find(tag).exists()).toBe(false)
      expect(live.get(slot).text()).toBe(text)
    }
  )

  test.each([false, true])(
    'finds both compiled variants of each Vapor transition (stubbed: %s)',
    stubbed => {
      const wrapper = mount(StubTransitions, {
        experimentalVapor: true,
        global: {
          stubs: stubbed ? {} : { transition: false, 'transition-group': false }
        }
      })

      const roots = ['.optimized', '.general'].map(selector => {
        const content = wrapper.get(selector).element
        return stubbed ? content.closest('transition-stub') : content
      })
      expect(roots).not.toContain(null)
      expect(wrapper.findComponent(Transition).element).toBe(roots[0])
      expect(
        wrapper.findAllComponents(Transition).map(child => child.element)
      ).toEqual(roots)

      const groupRoots = stubbed
        ? ([
            'transition-group-stub.optimized-group',
            'transition-group-stub.general-group'
          ] as const)
        : (['ul.optimized-group', 'ol.general-group'] as const)
      expect(wrapper.findComponent(TransitionGroup).element).toBe(
        wrapper.get(groupRoots[0]).element
      )
      expect(
        wrapper.findAllComponents(TransitionGroup).map(child => child.element)
      ).toEqual(groupRoots.map(selector => wrapper.get(selector).element))
    }
  )

  test.each(['native', 'interop'] as const)(
    'finds custom VDOM stubs for compiled Vapor transitions (%s)',
    renderer => {
      const Replacement = { template: '<aside><slot /></aside>' }
      const global = {
        plugins: [interop],
        stubs: { transition: Replacement, 'transition-group': Replacement }
      }
      const wrapper: {
        findAll(selector: string): { element: Element }[]
        findAllComponents(
          definition: typeof Transition | typeof TransitionGroup
        ): { element: Node }[]
      } =
        renderer === 'native'
          ? mount(StubTransitions, { experimentalVapor: true, global })
          : mount({ render: () => h(StubTransitions) }, { global })

      const replacements = wrapper.findAll('aside').map(child => child.element)
      expect(replacements).toHaveLength(4)
      expect(
        wrapper.findAllComponents(Transition).map(child => child.element)
      ).toEqual(replacements.slice(0, 2))
      expect(
        wrapper.findAllComponents(TransitionGroup).map(child => child.element)
      ).toEqual(replacements.slice(2))
    }
  )

  test('uses the VNode transformer for a direct VDOM-to-Vapor child', () => {
    const childSetup = vi.fn<() => void>()
    const wrapper = shallowMount(
      { render: () => h(StubbedChild, { name: 'Ada' }) },
      {
        global: { plugins: [interop], provide: { childSetup } }
      }
    )
    expect(wrapper.getComponent(StubbedChild).attributes('name')).toBe('Ada')
    expect(wrapper.find('strong').exists()).toBe(false)
    expect(childSetup).not.toHaveBeenCalled()
  })

  test.each([
    { native: true, stubbedLast: false },
    { native: true, stubbedLast: true },
    { native: false, stubbedLast: false },
    { native: false, stubbedLast: true }
  ])(
    'uses the owning app for a Vapor render callback (native: $native, stubbed mount last: $stubbedLast)',
    async ({ native, stubbedLast }) => {
      const childSetup = vi.fn<(row?: string) => void>()
      const Child = {
        name: 'CellChild',
        props: { row: String },
        setup({ row }: { row?: string }) {
          childSetup(row)
          return () => h('strong', row)
        }
      }
      const renderCell = (row: string) => h(Child, { key: row, row })
      const VdomParent = {
        props: { row: String },
        render({ row }: { row: string }) {
          return h(StubRenderCell, { row, renderCell })
        }
      }
      const mountCell = (stub: boolean) => {
        const row = stub ? 'stubbed' : 'live'
        const global = { plugins: [interop], stubs: { CellChild: stub } }
        return native
          ? mount(StubRenderCell, {
              experimentalVapor: true,
              props: { row, renderCell },
              global
            })
          : mount(VdomParent, { props: { row }, global })
      }
      // Keep both apps live and reverse their creation order to catch a
      // dispatcher that uses the most recent mount's stubs for both apps.
      const first = mountCell(!stubbedLast)
      const last = mountCell(stubbedLast)
      const [stubbed, live] = stubbedLast ? [last, first] : [first, last]

      expect({
        stub: stubbed.find('cell-child-stub').exists(),
        real: stubbed.find('strong').exists(),
        setupRows: childSetup.mock.calls.flat().sort()
      }).toEqual({ stub: true, real: false, setupRows: ['live'] })
      expect(live.get('strong').text()).toBe('live')

      // Changing the VNode key forces a remount, so the setup spy checks
      // that app-local stubbing still holds after the initial render.
      await stubbed.setProps({ row: 'stubbed again' })
      await live.setProps({ row: 'live again' })
      expect(stubbed.get('cell-child-stub').attributes('row')).toBe(
        'stubbed again'
      )
      expect(live.get('strong').text()).toBe('live again')
      expect(childSetup.mock.calls).toEqual([['live'], ['live again']])
    }
  )

  test('stubs a VNode created during Vapor setup', () => {
    const childSetup = vi.fn<() => () => ReturnType<typeof h>>(
      () => () => h('strong', 'real child')
    )
    const Child = { name: 'CellChild', setup: childSetup }
    const wrapper = mount(StubRenderCell, {
      experimentalVapor: true,
      props: {
        row: 'setup row',
        renderCell: row => h(Child, { row }),
        createInSetup: true
      },
      global: { plugins: [interop], stubs: { CellChild: true } }
    })

    expect(wrapper.get('cell-child-stub').attributes('row')).toBe('setup row')
    expect(childSetup).not.toHaveBeenCalled()
  })

  test.each([
    ['VDOM', { template: '<slot />' }],
    ['Vapor', DiscoveryOutlet]
  ] as const)(
    'uses the Vapor author’s local alias inside a %s outlet',
    async (_, outlet) => {
      const wrapper = mount(SlottedRenderCell, {
        experimentalVapor: true,
        props: { row: 'first', renderCell: row => h(WithProps, { msg: row }) },
        global: {
          plugins: [interop],
          components: {
            Outlet: { ...outlet, components: { OutletCell: WithProps } }
          },
          stubs: { LocalCell: true, OutletCell: true }
        }
      })

      // The author calls it LocalCell; the outlet calls it OutletCell.
      expect(wrapper.get('local-cell-stub').attributes('msg')).toBe('first')
      await wrapper.setProps({ row: 'second' })
      expect(wrapper.get('local-cell-stub').attributes('msg')).toBe('second')
    }
  )

  test.each([
    ['VDOM', 'VDOM'],
    ['Vapor', 'VDOM'],
    ['Vapor', 'Vapor']
  ])(
    'keeps the %s author’s stubs in another app’s %s outlet',
    async (renderer, outletRenderer) => {
      let captured: Slot | undefined
      const Outlet = defineComponent({
        setup(_, { slots }) {
          captured = slots.default
          return () => renderSlot(slots, 'default')
        }
      })
      const plugins = renderer === 'Vapor' ? [interop] : []
      const options = {
        props: {
          row: 'first',
          renderCell: (row: string) => h(WithProps, { msg: row })
        },
        global: {
          plugins,
          components: { Outlet },
          stubs: { WithProps: { template: '<i class="author" />' } }
        }
      }
      const source =
        renderer === 'Vapor'
          ? mount(SlottedRenderCell, { ...options, experimentalVapor: true })
          : mount(
              {
                props: ['row', 'renderCell'],
                template: '<Outlet><component :is="renderCell(row)" /></Outlet>'
              },
              options
            )
      const SlotOutlet =
        outletRenderer === 'Vapor' ? DiscoveryOutlet : { template: '<slot />' }
      const receiver = mount(
        {
          render: () =>
            h('section', [
              h(resolveComponent('SlotOutlet'), null, { default: captured }),
              h(WithProps, { msg: 'local' })
            ])
        },
        {
          global: {
            plugins,
            components: { SlotOutlet },
            stubs: { WithProps: { template: '<b class="receiver" />' } }
          }
        }
      )

      // Both children render in the receiver, but only one was authored there.
      expect(receiver.get('.receiver').attributes('msg')).toBe('local')
      expect(receiver.get('.author').attributes('msg')).toBe('first')
      await source.setProps({ row: 'second' })
      expect(receiver.get('.author').attributes('msg')).toBe('second')
    }
  )

  test('uses the VDOM slot author to resolve a local stub alias inside Vapor', () => {
    const SlotChild = { render: () => h('strong', 'real slot child') }
    const wrapper = mount(
      {
        components: { Card, LocalAlias: SlotChild },
        template: '<Card><LocalAlias row="slot" /></Card>'
      },
      { global: { plugins: [interop], stubs: { LocalAlias: true } } }
    )

    // The Vapor outlet has no LocalAlias registration; the VDOM author does.
    expect(wrapper.get('section > local-alias-stub').attributes('row')).toBe(
      'slot'
    )
    expect(wrapper.find('strong').exists()).toBe(false)
  })

  describe('Vapor component transform', () => {
    test('keeps a VDOM bridge stub local to the native mount', () => {
      const Replacement = { render: () => h('em') }
      const Other = { render: () => h('p') }
      const previous = mount(
        { render: () => h(Other) },
        {
          global: {
            plugins: [interop],
            stubs: { Other: Replacement },
            components: { Other }
          }
        }
      )
      expect(previous.findComponent(Replacement).exists()).toBe(true)

      const Bridge = { render: () => h(StubbedChild, { name: 'Ada' }) }
      const mixed = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: {
          plugins: [interop],
          components: { Bridge },
          stubs: { StubbedChild: Replacement }
        }
      })
      expect(mixed.getComponent(StubbedChild).element.nodeName).toBe('EM')
      expect(previous.findComponent(Replacement).exists()).toBe(true)
    })

    test('renders a functional Vapor replacement through a VDOM bridge', () => {
      const Replacement = Object.assign(() => document.createElement('em'), {
        __vapor: true
      })
      const Bridge = { render: () => h(StubbedChild, { name: 'Ada' }) }
      const wrapper = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: {
          plugins: [interop],
          components: { Bridge },
          stubs: { StubbedChild: Replacement }
        }
      })
      expect(wrapper.find('em').exists()).toBe(true)
    })

    test('keeps an opted-out async child real without adding an alias for a custom stub', async () => {
      const childSetup = vi.fn<() => void>()
      const Bridge = defineVaporAsyncComponent(async () => StubbedChild)
      const options = {
        experimentalVapor: true as const,
        props: { name: 'Ada', mixed: true },
        global: { components: { Bridge }, provide: { childSetup } }
      }
      const custom = mount(StubParent, {
        ...options,
        global: { ...options.global, stubs: { Bridge: Greeting } }
      })
      expect(custom.findComponent(Bridge).exists()).toBe(true)
      expect(custom.findComponent(StubbedChild).exists()).toBe(false)

      const live = shallowMount(StubParent, {
        ...options,
        global: { ...options.global, stubs: { Bridge: false } }
      })
      await flushPromises()
      expect(live.find('strong').exists()).toBe(true)
      expect(childSetup).toHaveBeenCalledTimes(1)
      expect(custom.findComponent(StubbedChild).exists()).toBe(false)
    })

    test('honors an explicit stub for the resolved child of an opted-out async wrapper', async () => {
      const childSetup = vi.fn<() => void>()
      const Bridge = defineVaporAsyncComponent(async () => StubbedChild)
      const wrapper = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: {
          components: { Bridge },
          provide: { childSetup },
          stubs: { Bridge: false, StubbedChild: true }
        }
      })

      await flushPromises()
      expect(wrapper.getComponent(StubbedChild).element.nodeName).toBe(
        'STUBBED-CHILD-STUB'
      )
      expect(childSetup).not.toHaveBeenCalled()
    })

    test('finds a generated async stub by both definitions once its loader resolves', async () => {
      const load = vi.fn(async () => StubbedChild)
      const childSetup = vi.fn<() => void>()
      const Bridge = defineVaporAsyncComponent(load)
      const wrapper = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: { components: { Bridge }, provide: { childSetup } }
      })

      const stub = wrapper.getComponent(Bridge).element
      expect(wrapper.findComponent(StubbedChild).exists()).toBe(false)
      await flushPromises()
      expect(wrapper.getComponent(StubbedChild).element).toBe(stub)
      expect(wrapper.getComponent(Bridge).element).toBe(stub)
      expect(load).toHaveBeenCalledTimes(1)
      expect(childSetup).not.toHaveBeenCalled()
    })

    test('uses native generated stubs without the VDOM stub factory', () => {
      const createStubs = vi.fn(() => ({ render: () => h('em') }))
      const previous = config.plugins.createStubs
      config.plugins.createStubs = createStubs
      try {
        const wrapper = shallowMount(StubParent, {
          experimentalVapor: true,
          props: { name: 'Ada' }
        })
        expect(wrapper.get('stubbed-child-stub').attributes('name')).toBe('Ada')
        expect(createStubs).not.toHaveBeenCalled()
      } finally {
        config.plugins.createStubs = previous
      }
    })

    test('preserves the renderer of a functional Vapor built-in stub', () => {
      const replacement = Object.assign(() => document.createElement('em'), {
        __vapor: true
      })
      const wrapper = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', transition: true },
        // The PascalCase override must beat the inherited `transition: true`.
        global: { plugins: [interop], stubs: { Transition: replacement } }
      })
      expect(wrapper.find('em').exists()).toBe(true)
    })

    test('forwards click listeners on generated stubs', async () => {
      const onChildClick = vi.fn()
      const wrapper = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', onChildClick }
      })

      await wrapper.get('stubbed-child-stub').trigger('click')
      expect(onChildClick).toHaveBeenCalledTimes(1)
    })

    // Vite inlines Vue's NODE_ENV check in the browser bundle.
    test.skipIf(typeof process === 'undefined' || !process.versions?.node)(
      'skips inherited stubs but rejects explicit stubbing when Vue disables stubbing',
      ({ onTestFinished }) => {
        const oldStubs = config.global.stubs
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.stubEnv('NODE_ENV', 'production')
        // Keep the environment unchanged until auto-unmount has run.
        onTestFinished(() => {
          config.global.stubs = oldStubs
          vi.unstubAllEnvs()
        })
        const options = {
          experimentalVapor: true as const,
          props: { name: 'Ada' }
        }
        const unsupported =
          'require a Vue development build with Vapor stubbing support'

        // Automatic transition stubs alone must not log or consume the warning.
        expect(mount(Greeting, options).text()).toBe('Hello, Ada!')
        expect(warn).not.toHaveBeenCalled()

        config.global.stubs = { StubbedChild: true, UnrelatedChild: true }
        expect(mount(StubParent, options).get('strong').text()).toBe('Ada')
        expect(warn.mock.calls).toEqual([
          [expect.stringContaining('ignores stubs set in config.global.stubs')]
        ])
        expect(() => shallowMount(StubParent, options)).toThrow(unsupported)
        expect(() =>
          mount(StubParent, {
            ...options,
            global: { stubs: { StubbedChild: true } }
          })
        ).toThrow(unsupported)
      }
    )

    test.each([false, true])(
      'matches a late slot import alias against its author (dynamic: %s)',
      async dynamic => {
        const childSetup = vi.fn<() => void>()
        const wrapper = mount(StubAliasParent, {
          experimentalVapor: true,
          props: { show: false, dynamic },
          global: {
            stubs: { PrimaryAction: true },
            provide: { childSetup }
          }
        })
        expect(wrapper.findAll('strong')).toHaveLength(2)
        expect(wrapper.find('primary-action-stub').exists()).toBe(false)

        await wrapper.setProps({ show: true })
        const outlet = wrapper.findAllComponents(StubLocalOwner)[1]
        if (!(outlet instanceof VaporWrapper)) {
          throw new Error('Expected a Vapor slot outlet')
        }
        expect(outlet.get('primary-action-stub').attributes('name')).toBe(
          'slot author'
        )
        expect(
          outlet
            .findAllComponents(StubbedChild)
            .map(child => child.element.nodeName)
        ).toEqual(['STRONG', 'PRIMARY-ACTION-STUB'])
        expect(childSetup).toHaveBeenCalledTimes(2)
      }
    )

    test('prefers an owner-local registration opt-out over a definition stub', () => {
      const wrapper = shallowMount(StubLocalOwner, {
        experimentalVapor: true,
        global: { stubs: { LocalAction: false, StubbedChild: true } }
      })
      expect(wrapper.getComponent(StubbedChild).text()).toBe('outlet owner')
      expect(wrapper.get('strong').text()).toBe('outlet owner')
    })

    test('matches a configured app registration even when another alias was registered first', () => {
      const wrapper = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: {
          components: {
            Bridge: StubbedChild,
            OtherRegistration: StubbedChild
          },
          stubs: { OtherRegistration: true }
        }
      })

      expect(wrapper.getComponent(StubbedChild).element.nodeName).toBe(
        'OTHER-REGISTRATION-STUB'
      )
    })

    test('substitutes a custom Vapor stub without running the original setup', () => {
      const childSetup = vi.fn<() => void>()
      const wrapper = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada' },
        global: {
          provide: { childSetup },
          stubs: { 'stubbed-child': Greeting }
        }
      })

      expect(wrapper.getComponent(StubbedChild).text()).toBe('Hello, Ada!')
      expect(childSetup).not.toHaveBeenCalled()
    })

    // Both unmarked shapes can return native blocks without using VDOM.
    test.each([
      ['function', () => document.createTextNode('native stub')],
      ['setup object', { setup: () => document.createTextNode('native stub') }]
    ] as const)('renders an unmarked %s stub without interop', (_, stub) => {
      const wrapper = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada' },
        global: { stubs: { StubbedChild: stub } }
      })

      expect(wrapper.get('main').text()).toBe('native stub')
    })

    test('uses interop for a custom VDOM stub without leaking its lookup alias', () => {
      const Replacement = { render: () => h('em', 'replacement') }
      const stubbed = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada' },
        global: { plugins: [interop], stubs: { StubbedChild: Replacement } }
      })
      expect(stubbed.getComponent(StubbedChild).text()).toBe('replacement')

      // A VDOM stub registration must not alias the same definition in a native app.
      mount(
        { render: () => h(StubbedChild, { name: 'Ada' }) },
        {
          global: { stubs: { StubbedChild: Replacement } }
        }
      )
      const live = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: { plugins: [interop], components: { Bridge: Replacement } }
      })
      expect(live.getComponent(Replacement).text()).toBe('replacement')
      expect(live.findComponent(StubbedChild).exists()).toBe(false)
    })

    test('renders a custom VDOM stub for Vapor but shallow-stubs its recursive child', () => {
      const Dialog = { template: '<dialog />' }
      const Replacement = {
        name: 'Replacement',
        props: { nested: Boolean },
        template: `<div class="replacement">
          <Replacement v-if="!nested" nested /><slot />
        </div>`
      }
      // Render the same definition as an ordinary child in this mount.
      const Bridge = { render: () => h('aside', [h(Replacement)]) }
      const page = shallowMount(StubbedDialogPage, {
        experimentalVapor: true,
        global: {
          plugins: [interop],
          components: { Dialog, Bridge },
          stubs: { Dialog: Replacement, Bridge: false }
        }
      })

      const dialog = page.get('.replacement')
      expect(dialog.text()).toBe('Dialog content')
      expect(page.getComponent(Dialog).element).toBe(dialog.element)
      expect(dialog.find('replacement-stub').exists()).toBe(true)
      expect(page.find('aside > replacement-stub').exists()).toBe(true)
    })

    test('keeps generated stubs app-local and reactive, and honors false opt-outs', async () => {
      const childSetup = vi.fn<() => void>()
      const stubbed = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', hide: true },
        global: { provide: { childSetup } }
      })
      const live = mount(StubParent, {
        experimentalVapor: true,
        shallow: true,
        props: { name: 'Lin' },
        global: { provide: { childSetup }, stubs: { StubbedChild: false } }
      })

      expect(live.get('strong').text()).toBe('Lin')
      await stubbed.setProps({ hide: false })
      const child = stubbed.getComponent(StubbedChild)
      expect(child.element.nodeName).toBe('STUBBED-CHILD-STUB')
      expect(child.attributes('name')).toBe('Ada')
      await stubbed.setProps({ name: 'Grace' })
      expect(child.attributes('name')).toBe('Grace')
      expect(childSetup).toHaveBeenCalledTimes(1)
    })

    test('reuses the same generated stub instance under Vapor KeepAlive', async () => {
      const wrapper = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', keepAlive: true },
        global: { stubs: ['StubbedChild'] }
      })
      const element = wrapper.get('stubbed-child-stub').element
      await wrapper.setProps({ hide: true })
      expect(wrapper.findComponent(StubbedChild).exists()).toBe(false)
      await wrapper.setProps({ hide: false, name: 'Grace' })
      expect(wrapper.get('stubbed-child-stub').element).toBe(element)
      expect(element.getAttribute('name')).toBe('Grace')
    })

    test('stubs a static Vapor Teleport by its public name', () => {
      const wrapper = mount(StaticTeleported, {
        experimentalVapor: true,
        global: { stubs: { Teleport: true } }
      })

      expect(wrapper.get('teleport-stub > .static-teleported').text()).toBe(
        'teleported'
      )
      expect(document.body.querySelector('.static-teleported')).toBeNull()
    })

    test('keeps both native transitions real when opted out per mount', () => {
      const wrapper = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', transition: true },
        global: { stubs: { transition: false, 'transition-group': false } }
      })

      // Transition adds no wrapper; TransitionGroup renders its requested <ul>.
      expect(wrapper.get('main > p').text()).toBe('transition content')
      expect(wrapper.get('main > ul > li').text()).toBe('group content')
    })

    test('stubs both native transitions by default and keeps their slot content', () => {
      const wrapper = mount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', transition: true }
      })

      expect(wrapper.get('transition-stub > p').text()).toBe(
        'transition content'
      )
      expect(wrapper.get('transition-group-stub > li').text()).toBe(
        'group content'
      )
    })

    test('keeps a native transition group real when explicitly opted out of shallow stubbing', () => {
      const wrapper = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', transition: true },
        global: { stubs: { 'transition-group': false } }
      })

      expect(wrapper.get('ul > li').text()).toBe('group content')
    })

    test('uses public built-in names and keeps transition slots in native shallow mounts', () => {
      const transitions = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', transition: true }
      })
      expect(transitions.get('transition-stub > p').text()).toBe(
        'transition content'
      )
      expect(transitions.get('transition-group-stub > li').text()).toBe(
        'group content'
      )

      const cached = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', keepAlive: true }
      })
      expect(cached.find('keep-alive-stub').exists()).toBe(true)
    })

    test('uses the native transform inside a Vapor child of a VDOM parent', () => {
      const wrapper = mount(
        { render: () => h(StubParent, { name: 'Ada' }) },
        {
          global: { plugins: [interop], stubs: { StubbedChild: true } }
        }
      )

      expect(wrapper.get('stubbed-child-stub').attributes('name')).toBe('Ada')
      expect(wrapper.find('strong').exists()).toBe(false)
      // The VDOM wrapper finds the native stub by its original definition,
      // through the real Vapor parent.
      const stub = wrapper.getComponent(StubbedChild)
      expect(stub.element).toBe(wrapper.get('stubbed-child-stub').element)
      expect(wrapper.findAllComponents(StubbedChild)).toHaveLength(1)
      expect(
        wrapper.getComponent(StubParent).getComponent(StubbedChild).element
      ).toBe(stub.element)
    })

    test.each([false, true])(
      'obeys renderStubDefaultSlot in a Vapor descendant of a VDOM root (%s)',
      renderStubDefaultSlot => {
        const wrapper = mount(
          {
            render: () => h(StubAliasParent, { show: true, dynamic: false })
          },
          {
            global: {
              plugins: [interop],
              stubs: { LocalOwner: true },
              renderStubDefaultSlot
            }
          }
        )

        expect(
          wrapper.findAll('local-owner-stub').map(stub => stub.text())
        ).toEqual(['', renderStubDefaultSlot ? 'slot author' : ''])
      }
    )

    test('keeps VDOM transition slots in native shallow mounts', () => {
      const Bridge = {
        render: () => [
          h(Transition, null, () => h('p', 'transition content')),
          h(TransitionGroup, null, () => h('p', { key: 1 }, 'group content'))
        ]
      }
      const wrapper = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: {
          plugins: [interop],
          components: { Bridge },
          stubs: { Bridge: false }
        }
      })

      expect(wrapper.get('transition-stub > p').text()).toBe(
        'transition content'
      )
      expect(wrapper.get('transition-group-stub > p').text()).toBe(
        'group content'
      )
    })

    test('uses a custom VDOM TransitionGroup stub in a native shallow mount', () => {
      const Bridge = {
        render: () => h(TransitionGroup, null, () => h('p', { key: 1 }, 'slot'))
      }
      const Replacement = { render: () => h('em', 'replacement') }
      const wrapper = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: {
          plugins: [interop],
          components: { Bridge },
          stubs: { Bridge: false, 'transition-group': Replacement }
        }
      })

      expect(wrapper.get('em').text()).toBe('replacement')
    })

    test('uses the VNode transformer inside an opted-out VDOM child of a Vapor parent', () => {
      const Bridge = { render: () => h(StubbedChild, { name: 'Lin' }) }
      const wrapper = shallowMount(StubParent, {
        experimentalVapor: true,
        props: { name: 'Ada', mixed: true },
        global: {
          plugins: [interop],
          components: { Bridge },
          stubs: { Bridge: false }
        }
      })

      expect(wrapper.getComponent(StubbedChild).attributes('name')).toBe('Lin')
      expect(wrapper.find('strong').exists()).toBe(false)
    })
  })

  test('keeps an existing VDOM shallow mount stubbed across a Vapor mount', async () => {
    const Child = {
      props: ['label'],
      template: '<strong>{{ label }}</strong>'
    }
    const Parent = {
      components: { Child },
      props: ['label'],
      template: '<Child :label="label" />'
    }
    const vdom = shallowMount(Parent, { props: { label: 'Before' } })
    const vapor = mount(Greeting, {
      experimentalVapor: true,
      props: { name: 'Ada' }
    })

    // Force a VDOM update after the native mount: the child should still be a stub.
    await vdom.setProps({ label: 'After' })
    expect(vdom.get('child-stub').attributes('label')).toBe('After')
    expect(vdom.find('strong').exists()).toBe(false)
    expect(vapor.text()).toBe('Hello, Ada!')
  })
})
