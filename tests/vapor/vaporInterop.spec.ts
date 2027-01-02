import {
  afterEach,
  assert,
  beforeEach,
  describe,
  expect,
  test,
  vi
} from 'vitest'
import * as Vue from 'vue'
import {
  type App,
  type Plugin,
  Suspense,
  type VNode,
  defineAsyncComponent,
  defineComponent,
  h,
  inject,
  ref
} from 'vue'
import {
  VueWrapper,
  config,
  enableAutoUnmount,
  flushPromises,
  mount
} from '../../src'
import { getObservedChildren } from '../../src/emit'
import { getVaporRootNodes } from '../../src/utils/getRootNodes'
import Async from './Async.vue'
import Card from './Card.vue'
import CommentedRoot from './CommentedRoot.vue'
import ConditionalRoot from './ConditionalRoot.vue'
import Counter from './Counter.vue'
import Directed from './Directed.vue'
import DiscoveryParent from './DiscoveryParent.vue'
import ExposedCounter from './ExposedCounter.vue'
import GlobalDefaults from './GlobalDefaults.vue'
import Greeting from './Greeting.vue'
import ListRoot from './ListRoot.vue'
import StubParent from './StubParent.vue'
import StubbedChild from './StubbedChild.vue'
import Teleported from './Teleported.vue'
import Unexposed from './Unexposed.vue'
import Item from './AnonymousVapor.vue'
import VaporSlotInVdom from './VaporSlotInVdom.vue'

// Keep Vue 3.5 type checks working without importing a 3.6-only export by name.
const interop = (Vue as unknown as { vaporInteropPlugin: Plugin })
  .vaporInteropPlugin

describe('Vapor interop', () => {
  enableAutoUnmount(afterEach)
  afterEach(() => vi.restoreAllMocks())

  test('keeps Vapor directive replacements out of VDOM and stubs VDOM-local no-ops', () => {
    const VdomLeaf = defineComponent({
      directives: {
        local: (el: Element) => {
          el.textContent = 'real local'
        }
      },
      template: '<p v-local></p>'
    })
    const GlobalChild = defineComponent({
      components: { VdomLeaf, Directed },
      directives: VdomLeaf.directives,
      template:
        '<p v-label="\'VDOM\'"></p><p v-local></p><VdomLeaf /><Directed label="nested" />'
    })
    const original = config.global.stubs
    config.global.stubs = {
      ...original,
      vLabel: {
        vapor(el, getter) {
          // Calling the getter makes this fail if VDOM passes a binding object.
          el.textContent = `stub ${getter?.()}`
        }
      },
      vLocal: true
    }
    const label = (el: Element) => {
      el.textContent = 'real app'
    }
    const plugin = (app: App) => app.directive('label', label)
    try {
      const root = mount(GlobalDefaults, {
        experimentalVapor: true,
        global: {
          plugins: [interop, plugin],
          components: { GlobalChild }
        }
      })
      // In order: the VDOM app directive, two VDOM-local no-ops, and the
      // Vapor replacement on a child reached through VDOM.
      expect(root.findAll('p').map(p => p.text())).toEqual([
        'real app',
        '',
        '',
        'stub nested'
      ])
      expect(
        mount(GlobalChild, { global: { plugins: [interop, plugin] } })
          .get('p')
          .text()
      ).toBe('real app')

      const renderVaporLabel = (stubs?: { vLabel: false }) =>
        mount(Directed, {
          experimentalVapor: true,
          props: { label: 'Vapor' },
          global: { directives: { label }, stubs }
        }).text()
      expect(renderVaporLabel()).toBe('stub Vapor')
      expect(renderVaporLabel({ vLabel: false })).toBe('real app')
      // Opting out for one mount leaves the shared replacement in place.
      expect(renderVaporLabel()).toBe('stub Vapor')
    } finally {
      config.global.stubs = original
    }
  })

  describe('interop plugin', () => {
    test('does not render a VDOM child in a Vapor root without interop', () => {
      const GlobalChild = { setup: () => () => h('b', 'VDOM') }
      const wrapper = mount(GlobalDefaults, {
        experimentalVapor: true,
        global: { components: { GlobalChild } }
      })

      // Registering the child by name does not enable the VDOM renderer.
      expect(wrapper.find('b').exists()).toBe(false)
    })

    test.each([
      { form: 'directly', plugin: interop },
      { form: 'as a tuple', plugin: [interop] as [Plugin] }
    ])(
      'renders a VDOM child when interop is registered $form',
      ({ plugin }) => {
        const warn = vi.spyOn(console, 'warn')
        const GlobalChild = { setup: () => () => h('b', 'VDOM') }
        const wrapper = mount(GlobalDefaults, {
          experimentalVapor: true,
          global: { components: { GlobalChild }, plugins: [plugin] }
        })

        // Both supported plugin forms should render the child without warnings.
        expect(wrapper.get('b').text()).toBe('VDOM')
        expect(warn).not.toHaveBeenCalled()
      }
    )
  })

  describe('Vapor slots in VDOM components', () => {
    const Dialog = defineComponent({
      setup:
        (_, { slots }) =>
        () =>
          h('dialog', [...(slots.default?.() ?? []), h('footer', [h(Item)])])
    })

    function mountForwardedSlotList() {
      const List = defineComponent({
        setup:
          (_, { slots }) =>
          () =>
            h(
              'article',
              Array.from({ length: 8 }, () => h(Dialog, null, slots))
            )
      })
      const page = mount(VaporSlotInVdom, {
        experimentalVapor: true,
        global: { plugins: [interop], components: { Bridge: List } }
      })
      const list = page.getComponent(List)
      assert(list instanceof VueWrapper)
      return list
    }

    test('finds all items across forwarded slot consumers', () => {
      expect(mountForwardedSlotList().findAllComponents(Item)).toHaveLength(24)
    })

    // Only source-mode mounts populate the index imported by this test.
    test.runIf(__USE_BUILD__)(
      'scans the index once across forwarded slot consumers',
      () => {
        const list = mountForwardedSlotList()
        const index = getObservedChildren(list.vm.$.appContext.app)
        assert(index)
        const scans = vi.spyOn(index, 'values')

        list.findAllComponents(Item)
        expect(scans).toHaveBeenCalledTimes(1)
      }
    )

    test('finds slot components within both the VDOM consumer and the queried element', () => {
      const page = mount(VaporSlotInVdom, {
        experimentalVapor: true,
        global: { plugins: [interop], components: { Bridge: Dialog } }
      })
      const dialog = page.getComponent(Dialog)
      assert(dialog instanceof VueWrapper)
      const paragraph = page.get('p')
      const first = dialog.get('dialog > span').element
      const second = paragraph.get('span').element
      const own = dialog.get('footer span').element
      const outside = page.get('aside span').element

      expect(page.findAllComponents(Item).map(item => item.element)).toEqual([
        first,
        second,
        own,
        outside
      ])
      expect.soft(dialog.findComponent(Item).exists()).toBe(true)
      expect
        .soft(dialog.findAllComponents(Item).map(item => item.element))
        .toEqual([first, second, own])
      const nested = paragraph.findComponent(Item)
      expect.soft(nested.exists() && nested.element).toBe(second)
      expect(
        paragraph.findAllComponents(Item).map(item => item.element)
      ).toEqual([second])
    })

    test('follows the slot consumer across Teleport without including foreign content', async () => {
      const host = document.body.appendChild(document.createElement('div'))
      const target = document.body.appendChild(document.createElement('div'))
      target.id = 'vapor-slot-destination'
      try {
        const page = mount(VaporSlotInVdom, {
          experimentalVapor: true,
          attachTo: host,
          props: { teleport: true },
          global: { plugins: [interop], components: { Bridge: Dialog } }
        })
        await Vue.nextTick()
        const dialog = page.getComponent(Dialog)
        assert(dialog instanceof VueWrapper)
        const paragraph = dialog.get('p')
        const [inside, foreign] = paragraph.findAll('span')
        const teleported = target.querySelector('span')
        expect(foreign).toBeDefined()
        expect(teleported).not.toBeNull()

        const items = dialog.findAllComponents(Item).map(item => item.element)
        expect(items).toHaveLength(4)
        expect(items[0]).toBe(dialog.get('dialog > span').element)
        expect(items[1]).toBe(teleported)
        expect(items[2]).toBe(inside!.element)
        expect(items[3]).toBe(dialog.get('footer span').element)
        const scoped = paragraph.findAllComponents(Item)
        expect(scoped).toHaveLength(1)
        expect(scoped[0]!.element).toBe(inside!.element)
      } finally {
        host.remove()
        target.remove()
      }
    })

    test('serializes only the Vapor slot when it is the VDOM component root', () => {
      const Provider = defineComponent({
        setup:
          (_, { slots }) =>
          () =>
            slots.default?.()
      })
      const page = mount(VaporSlotInVdom, {
        experimentalVapor: true,
        global: { plugins: [interop], components: { Bridge: Provider } }
      })
      const provider = page.getComponent(Provider)
      assert(provider instanceof VueWrapper)

      expect(provider.html({ raw: true })).toBe(
        '<span>anonymous Vapor</span><!--if--><p id="vapor-slot-target"><span>anonymous Vapor</span></p>'
      )
      expect.soft(provider.text()).toBe('anonymous Vaporanonymous Vapor')
      expect(
        provider.findAllComponents(Item).map(item => item.element)
      ).toEqual([page.get('main > span').element, page.get('p span').element])
    })
  })

  describe('Vapor children of VDOM parents', () => {
    test('renders and finds async Vapor setup only after VDOM Suspense resolves', async () => {
      const Parent = {
        render: () => h(Suspense, null, { default: () => h(Async) })
      }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // The child has no rendered text until Suspense resolves its setup promise.
      expect(wrapper.text()).toBe('')
      expect(wrapper.findComponent(Async).exists()).toBe(false)
      await flushPromises()
      expect(wrapper.html()).toBe('<p>async</p>')
      expect(wrapper.getComponent(Async).html()).toBe('<p>async</p>')
    })

    test('uses the single Vapor root as the VDOM wrapper element', () => {
      const Parent = { render: () => h(Greeting, { name: 'Ada' }) }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // Parent adds no DOM of its own; the paragraph is its root too.
      expect(wrapper.element).toBe(wrapper.get('p').element)
    })

    test('does not count a Vapor template comment as another root', () => {
      const Parent = { render: () => h(CommentedRoot) }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      expect(wrapper.html({ raw: true })).toBe('<p>single</p><!--note-->')
      expect(wrapper.element).toBe(wrapper.get('p').element)
    })

    test('does not count the anchor of a one-item Vapor v-for as another root', () => {
      const Parent = { render: () => h(ListRoot) }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // A root v-for can expose a text anchor as $el instead of the list item.
      expect(wrapper.element).toBe(wrapper.get('p').element)
    })

    test('serializes the Vapor conditional anchor in DOM order', async () => {
      const Parent = defineComponent({
        props: { show: Boolean },
        setup: props => () => h(ConditionalRoot, { show: props.show })
      })
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      expect(wrapper.html()).toBe('<!--if-->')
      await wrapper.setProps({ show: true })
      expect(wrapper.html({ raw: true })).toBe(
        '<button>select</button><!--if-->'
      )
      expect(wrapper.element).toBe(wrapper.get('button').element)
    })

    test('has no roots before a Vapor instance has a block', () => {
      expect(getVaporRootNodes({ vapor: true, block: null })).toEqual([])
    })

    test('updates a Vapor child when its VDOM parent receives new props', async () => {
      const Parent = defineComponent({
        props: { label: { type: String, required: true } },
        setup: props => () => h(Counter, { label: props.label })
      })
      const wrapper = mount(Parent, {
        props: { label: 'Before' },
        global: { plugins: [interop] }
      })

      // The updated label comes from the parent; the count belongs to the child.
      await wrapper.get('button').trigger('click')
      await wrapper.setProps({ label: 'After' })
      expect(wrapper.html()).toContain('<button>After:1</button>')
    })

    test('records a click from a Vapor child on the VDOM wrapper', async () => {
      const Parent = { render: () => h(Counter, { label: 'Count' }) }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // Click the nested button rather than dispatching the event on Parent.
      await wrapper.get('button').trigger('click')
      expect(wrapper.emitted('click')).toHaveLength(1)
    })

    test('reads text from all Vapor roots through the VDOM wrapper', () => {
      const Parent = { render: () => h(Unexposed) }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // The two words come from separate sibling roots.
      expect(wrapper.text()).toBe('firstsecond')
    })

    test('uses the shared container as the VDOM wrapper element for multiple Vapor roots', () => {
      const Parent = { render: () => h(Unexposed) }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // Neither sibling alone represents the whole component.
      expect(wrapper.element).toBe(wrapper.get('p').element.parentElement)
    })

    test('exposes Vapor Teleport content only while it is rendered in place', async () => {
      // Render the Vapor child directly so VueWrapper has to collect its roots.
      const Parent = defineComponent({
        props: { disabled: Boolean },
        setup: props => () => h(Teleported, { disabled: props.disabled })
      })
      const wrapper = mount(Parent, { global: { plugins: [interop] } })
      const selector = '.teleported'
      const paragraph = '<p class="teleported">teleported</p>'
      const start = '<!--teleport start-->'
      const end = '<!--teleport end-->'

      // The paragraph is mounted in the target, not missing from the render.
      const teleported = document.body.querySelector(selector)
      expect(teleported?.textContent).toBe('teleported')
      expect(wrapper.find(selector).exists()).toBe(false)
      expect(wrapper.text()).toBe('')
      expect(wrapper.html({ raw: true })).toBe(start + end)

      // Disabling Teleport moves the same node into the parent's mount container.
      await wrapper.setProps({ disabled: true })
      expect(document.body.querySelector(selector)).toBeNull()
      expect(wrapper.get(selector).element).toBe(teleported)
      expect(wrapper.text()).toBe('teleported')
      expect(wrapper.html({ raw: true })).toBe(start + paragraph + end)

      // Once the node moves back to the target, the wrapper must stop reporting it.
      await wrapper.setProps({ disabled: false })
      expect(document.body.querySelector(selector)).toBe(teleported)
      expect(wrapper.find(selector).exists()).toBe(false)
      expect(wrapper.text()).toBe('')
      expect(wrapper.html({ raw: true })).toBe(start + end)
    })
  })

  describe('component discovery', () => {
    const texts = (wrappers: { text(): string }[]) =>
      wrappers.map(wrapper => wrapper.text())
    const devtoolsHook = () =>
      (globalThis as { __VUE_DEVTOOLS_GLOBAL_HOOK__?: unknown })
        .__VUE_DEVTOOLS_GLOBAL_HOOK__

    test('returns an empty wrapper for a missing component name in a mixed tree', () => {
      const Parent = { render: () => h(Unexposed) }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // Searching past a Vapor child for another name is still an ordinary miss.
      expect(wrapper.findComponent({ name: 'Missing' }).exists()).toBe(false)
    })

    test('finds the VDOM parent when its root is a Vapor child', async () => {
      const Parent = defineComponent({
        props: { label: String },
        render: () => h(Unexposed)
      })
      const wrapper = mount(Parent, {
        props: { label: 'Before' },
        global: { plugins: [interop] }
      })

      // Only the parent declares label, so this distinguishes it from its child.
      await wrapper.setProps({ label: 'After' })
      expect(wrapper.findComponent(Parent).props('label')).toBe('After')
    })

    describe('across Vapor boundaries', () => {
      // Two Counters after a VDOM component that shares Counter's name.
      const SameName = defineComponent({
        name: 'Counter',
        render: () => h('aside', 'different component')
      })
      const mountCounters = () =>
        mount(
          defineComponent({
            props: { show: Boolean, label: { type: String, required: true } },
            setup: props => () =>
              h('main', [
                h(SameName),
                props.show ? h(Counter, { label: props.label }) : null,
                h(Counter, { label: 'Second' })
              ])
          }),
          {
            props: { show: true, label: 'First' },
            global: { plugins: [interop] }
          }
        )

      test('finds a Vapor child by its definition or its name', () => {
        const wrapper = mountCounters()

        const child = wrapper.findComponent(Counter)
        expect(child.element).toBe(wrapper.get('section').element)
        expect(wrapper.getComponent(Counter).vm).toBe(child.vm)
        expect(texts(wrapper.findAllComponents(Counter))).toEqual([
          'First:0',
          'Second:0'
        ])
        expect(wrapper.findComponent(SameName).text()).toBe(
          'different component'
        )
        // A copy with the same name is a different definition.
        const Named = Object.assign({}, Counter, { name: 'Counter' })
        expect(wrapper.findAllComponents(Named)).toEqual([])
        // A name matches every component called Counter, in render order.
        expect(texts(wrapper.findAllComponents({ name: 'Counter' }))).toEqual([
          'different component',
          'First:0',
          'Second:0'
        ])
        expect(wrapper.findComponent({ name: 'Counter' }).text()).toBe(
          'different component'
        )
        expect(wrapper.getComponent('.counter').text()).toBe('First:0')
      })

      test('gives a found Vapor child its props, exposed state and events', async () => {
        const wrapper = mountCounters()
        const child = wrapper.findComponent(Counter)
        expect(child.props()).toEqual({ label: 'First' })

        await child.get('button').trigger('click')
        expect(child.vm).toEqual({ count: 1 })
        expect(child.emitted('change')).toEqual([[1]])
        expect(child.emitted('click')).toEqual([[expect.any(MouseEvent)]])
        // The child's emit is not the root's.
        expect(wrapper.emitted('change')).toBeUndefined()

        await wrapper.setProps({ label: 'After' })
        expect(child.props()).toEqual({ label: 'After' })
        expect(child.text()).toBe('After:1')
        expect(() => child.setProps({ label: 'x' })).toThrow(
          'You can only use setProps on your mounted component'
        )
      })

      test('drops a Vapor child once its parent stops rendering it', async () => {
        const wrapper = mountCounters()
        const child = wrapper.findComponent(Counter)

        await wrapper.setProps({ show: false })
        expect(child.exists()).toBe(false)
        expect(wrapper.findComponent(Counter).text()).toBe('Second:0')
      })

      test('finds components behind a Vapor boundary in render order', () => {
        const Parent = {
          render: () =>
            h('main', [
              h(Counter, { label: 'before' }),
              h('aside', [h(DiscoveryParent, { ids: ['a', 'b'] })]),
              h(Counter, { label: 'after' })
            ])
        }
        const wrapper = mount(Parent, { global: { plugins: [interop] } })

        expect(texts(wrapper.findAllComponents(Counter))).toEqual([
          'before:0',
          'a:0',
          'b:0',
          'after:0'
        ])
        // A DOM wrapper and a Vapor child each limit results to their subtree.
        expect(texts(wrapper.get('aside').findAllComponents(Counter))).toEqual([
          'a:0',
          'b:0'
        ])
        const parent = wrapper.getComponent(DiscoveryParent)
        expect(parent.findAllComponents(Counter)).toHaveLength(2)
        expect(parent.getComponent(Counter).vm).toBe(
          wrapper.findAllComponents(Counter)[1]!.vm
        )
      })

      test('finds components by name and CSS behind a Vapor boundary', () => {
        const Parent = {
          render: () =>
            h('main', [
              h(Counter, { label: 'before' }),
              h('aside', [h(DiscoveryParent, { ids: ['a', 'b'] })]),
              h(Counter, { label: 'after' })
            ])
        }
        const wrapper = mount(Parent, { global: { plugins: [interop] } })
        const all = ['before:0', 'a:0', 'b:0', 'after:0']

        // Both selectors give the same order as a definition lookup.
        expect(texts(wrapper.findAllComponents({ name: 'Counter' }))).toEqual(
          all
        )
        expect(texts(wrapper.findAllComponents('.counter'))).toEqual(all)
        const aside = wrapper.get('aside')
        for (const selector of [{ name: 'Counter' }, '.counter']) {
          expect(texts(aside.findAllComponents(selector))).toEqual([
            'a:0',
            'b:0'
          ])
        }
        // A CSS match on a Vapor root wraps that Vapor component.
        const parent = wrapper.getComponent('div')
        expect(parent).not.toBeInstanceOf(VueWrapper)
        expect(parent.element).toBe(
          wrapper.getComponent(DiscoveryParent).element
        )
        expect(wrapper.findComponent({ name: 'Missing' }).exists()).toBe(false)
      })

      test('resolves a CSS match on the root to the Vapor child rendering it', () => {
        const Parent = defineComponent({
          props: { label: String },
          render: () => h(Counter, { label: 'child' })
        })
        const wrapper = mount(Parent, {
          props: { label: 'parent' },
          global: { plugins: [interop] }
        })

        // Like VDOM, findComponent returns the rendered child, and
        // findAllComponents leaves out a child sharing the wrapper's root.
        const found = wrapper.findComponent('section')
        expect(found).not.toBeInstanceOf(VueWrapper)
        expect(found.element).toBe(wrapper.findComponent(Counter).element)
        expect(wrapper.findAllComponents('section')).toEqual([])
      })

      test('finds newly inserted Vapor descendants in DOM order from a VDOM wrapper', async () => {
        const Parent = defineComponent({
          props: { ids: Array<string>, leading: Boolean },
          setup: props => () =>
            h('main', [
              h(DiscoveryParent, {
                ids: props.ids ?? [],
                leading: props.leading
              }),
              h(Counter, { label: 'after' })
            ])
        })
        const wrapper = mount(Parent, {
          props: { ids: ['b'] },
          global: { plugins: [interop] }
        })
        const labels = () => texts(wrapper.findAllComponents(Counter))

        expect(labels()).toEqual(['b:0', 'after:0'])
        await wrapper.setProps({ ids: ['a', 'b'] })
        expect(labels()).toEqual(['a:0', 'b:0', 'after:0'])
        expect(wrapper.findComponent(Counter).text()).toBe('a:0')

        await wrapper.setProps({ leading: true })
        expect(labels()).toEqual(['leading:0', 'a:0', 'b:0', 'after:0'])
      })

      test('finds only live VDOM descendants across a Vapor boundary', async () => {
        const show = ref(true)
        const Leaf = defineComponent({
          props: { label: { type: String, default: 'Inside' } },
          setup: props => () => h('b', props.label)
        })
        const Branch = defineComponent({
          setup: () => () => h('section', show.value ? [h(GlobalDefaults)] : [])
        })
        const Parent = {
          render: () => h('main', [h(Branch), h(Leaf, { label: 'Outside' })])
        }
        const wrapper = mount(Parent, {
          global: {
            // Interop installed by another plugin still enables discovery.
            plugins: [{ install: (app: App) => app.use(interop) }],
            components: { GlobalChild: Leaf }
          }
        })
        const branch = wrapper.getComponent(Branch)
        const vapor = branch.findComponent(GlobalDefaults)
        expect(branch.getComponent(Leaf).props('label')).toBe('Inside')
        expect(vapor.getComponent(Leaf).text()).toBe('Inside')
        expect(texts(wrapper.findAllComponents(Leaf))).toEqual([
          'Inside',
          'Outside'
        ])

        show.value = false
        await Vue.nextTick()
        expect(vapor.exists()).toBe(false)
        expect(branch.findComponent(Leaf).exists()).toBe(false)
        expect(texts(wrapper.findAllComponents(Leaf))).toEqual(['Outside'])
      })

      test('keeps recording a Vapor child after another Vapor app is created', async () => {
        const show = ref(true)
        const Parent = {
          render: () =>
            h(
              'main',
              show.value ? [h(DiscoveryParent, { ids: ['first'] })] : []
            )
        }
        const wrapper = mount(Parent, { global: { plugins: [interop] } })
        const child = wrapper.findComponent(Counter)
        await child.get('button').trigger('click')

        // Vue reloads the DevTools hook whenever any Vapor app is created.
        const { createVaporApp } = Vue as unknown as {
          createVaporApp: (component: object) => unknown
        }
        createVaporApp(Greeting)
        await child.get('button').trigger('click')
        expect(child.emitted('change')).toEqual([[1], [2]])

        show.value = false
        await Vue.nextTick()
        expect(child.exists()).toBe(false)
      })

      test('finds no Vapor child after the mount is unmounted', () => {
        const wrapper = mount(
          { render: () => h('main', [h(Counter, { label: 'a' })]) },
          { global: { plugins: [interop] } }
        )
        wrapper.unmount()
        expect(wrapper.findAllComponents(Counter)).toEqual([])
      })
    })

    describe('from DOM and fragment wrappers', () => {
      test('scopes a CSS match to the Vapor root that matched', () => {
        const wrapper = mount(
          { render: () => h('main', [h(Unexposed)]) },
          { global: { plugins: [interop] } }
        )

        // Unexposed renders <p><b>first</b></p><b>second</b>. Only the second
        // <b> is a root, and it sits next to the <p>, not inside it.
        expect(wrapper.get('p').findAllComponents('b')).toEqual([])
        expect(wrapper.get('p').findComponent('b').exists()).toBe(false)
        expect(wrapper.get('main').findAllComponents('b')).toHaveLength(1)
      })

      test('finds a Vapor child through any root inside the DOM wrapper', () => {
        const wrapper = mount(
          { render: () => h('main', [h(Unexposed)]) },
          { global: { plugins: [interop] } }
        )
        const second = wrapper.get('main > b')

        // The <p> root matches first but lies outside; the second <b> is inside.
        expect(second.findAllComponents('p, b')).toHaveLength(1)
        expect(second.getComponent('p, b').element).toBe(
          wrapper.get('p').element
        )
      })

      test('ignores root sharing with components outside a fragment wrapper', () => {
        const Fragment = () => [h(Counter, { label: 'inside' })]
        const wrapper = mount(
          { render: () => h('main', [h(GlobalDefaults)]) },
          {
            global: {
              plugins: [interop],
              components: { GlobalChild: Fragment }
            }
          }
        )
        const fragment = wrapper.getComponent(Fragment)

        // GlobalDefaults also renders the <section>, but it is outside this
        // lookup, so CSS finds the Counter like a definition lookup does.
        expect(texts(fragment.findAllComponents('.counter'))).toEqual([
          'inside:0'
        ])
        expect(fragment.getComponent('.counter').text()).toBe('inside:0')
        expect(texts(fragment.findAllComponents(Counter))).toEqual(['inside:0'])
      })

      test.each([
        {
          place: 'inside a VDOM element',
          render: () => h('main', [h(DiscoveryParent, { ids: ['a'] })])
        },
        {
          place: 'as the VDOM root',
          render: () => h(DiscoveryParent, { ids: ['a'] })
        }
      ])('finds components from Vapor DOM rendered $place', ({ render }) => {
        const wrapper = mount({ render }, { global: { plugins: [interop] } })
        // A Vapor parent renders this div, so it has no VDOM owner of its own.
        expect(wrapper.get('div').getComponent(Counter).text()).toBe('a:0')
      })

      test('finds an empty Vapor child only from the DOM around it', () => {
        const Empty = { __vapor: true as const, setup: () => [] }
        const wrapper = mount(
          {
            render: () =>
              h('main', [h(Empty), h('aside', [h(Empty)]), h('p', 'none')])
          },
          { global: { plugins: [interop] } }
        )

        // An empty block has no nodes, so its interop anchor places it.
        expect(wrapper.findAllComponents(Empty)).toHaveLength(2)
        expect(wrapper.get('aside').findAllComponents(Empty)).toHaveLength(1)
        expect(wrapper.get('p').findAllComponents(Empty)).toEqual([])
      })

      test('finds components from teleported Vapor DOM', () => {
        const target = document.body.appendChild(document.createElement('div'))
        target.id = 'vapor-target'
        try {
          const wrapper = mount(
            {
              render: () =>
                h('main', [
                  h(Vue.Teleport, { to: '#vapor-target' }, [
                    h(DiscoveryParent, { ids: ['teleported'] })
                  ])
                ])
            },
            { global: { plugins: [interop], stubs: { teleport: false } } }
          )

          // The teleported div has no VDOM ancestor inside the mount.
          const div = wrapper.getComponent(DiscoveryParent).get('div')
          expect(target.contains(div.element)).toBe(true)
          expect(div.getComponent(Counter).text()).toBe('teleported:0')
        } finally {
          target.remove()
        }
      })

      test('limits functional fragment lookups to its own Vapor children', () => {
        const Functional = () => [h(Counter, { label: 'inside' })]
        const wrapper = mount(
          {
            render: () =>
              h('main', [h(Counter, { label: 'outside' }), h(Functional)])
          },
          { global: { plugins: [interop] } }
        )

        // Its only root is Vapor DOM, which has no owner to find the fragment by.
        const fragment = wrapper.getComponent(Functional)
        expect(fragment.text()).toBe('inside:0')
        expect(texts(fragment.findAllComponents(Counter))).toEqual(['inside:0'])
        expect(fragment.getComponent(Counter).text()).toBe('inside:0')
      })

      test('finds Vapor children a functional fragment adds after a re-render', async () => {
        const Functional = (props: { items: string[] }) =>
          props.items.map(id => h(Counter, { key: id, label: id }))
        Functional.props = ['items']
        const wrapper = mount(
          {
            props: ['items'],
            render: (ctx: { items: string[] }) =>
              h('main', [h(Functional, { items: ctx.items })])
          },
          { props: { items: ['a'] }, global: { plugins: [interop] } }
        )

        const fragment = wrapper.getComponent(Functional)
        await wrapper.setProps({ items: ['a', 'b'] })
        expect(texts(fragment.findAllComponents(Counter))).toEqual([
          'a:0',
          'b:0'
        ])
      })

      test('does not resolve sibling refs from DOM without a component owner', () => {
        const Leaf = { name: 'Leaf', render: () => h('p') }
        // Neither v-html content nor Vapor DOM has a component owner.
        const vdom = mount({
          render: () =>
            h('main', [
              h('div', { innerHTML: '<aside></aside>' }),
              h(Leaf, { ref: 'other' })
            ])
        })
        expect(vdom.get('aside').findComponent({ ref: 'other' }).exists()).toBe(
          false
        )

        const interopMount = mount(
          {
            render: () =>
              h('main', [h(Counter, { label: 'a' }), h(Leaf, { ref: 'other' })])
          },
          { global: { plugins: [interop] } }
        )
        expect(
          interopMount.get('button').findComponent({ ref: 'other' }).exists()
        ).toBe(false)
      })
    })

    describe('with stubs', () => {
      test('finds stubbed Vapor children and functional VDOM descendants', () => {
        const Parent = {
          render: () =>
            h('main', [h(Counter, { label: 'x' }), h(GlobalDefaults)])
        }
        const Functional = () => h('i', 'functional')
        const wrapper = mount(Parent, {
          global: {
            plugins: [interop],
            stubs: { Counter: true },
            components: { GlobalChild: Functional }
          }
        })

        // As with VDOM stubs, the original definition finds the stub's VDOM wrapper.
        const stub = wrapper.getComponent(Counter)
        expect(stub).toBeInstanceOf(VueWrapper)
        expect(stub.html()).toBe('<counter-stub label="x"></counter-stub>')
        expect(stub.props()).toEqual({ label: 'x' })
        // A functional component inside a Vapor child is found as DOM.
        const functional = wrapper
          .getComponent(GlobalDefaults)
          .getComponent(Functional)
        expect(functional.text()).toBe('functional')
        expect(wrapper.findAllComponents(Functional)).toHaveLength(1)
      })

      test('finds originals replaced by custom stubs of the other renderer', () => {
        const vdomStubbed = mount(
          { render: () => h('main', [h(Counter, { label: 'a' })]) },
          { global: { plugins: [interop], stubs: { Counter: Greeting } } }
        )
        expect(vdomStubbed.getComponent(Counter).html()).toContain('Hello')

        const Replacement = { render: () => h('i', 'replacement') }
        const vaporStubbed = mount(
          { render: () => h('main', [h(StubParent, { name: 'Ada' })]) },
          {
            global: { plugins: [interop], stubs: { StubbedChild: Replacement } }
          }
        )
        expect(vaporStubbed.getComponent(StubbedChild).text()).toBe(
          'replacement'
        )
      })

      test.each([
        { resolved: 'VDOM', mount: 'a plain', plugins: [] as Plugin[] },
        { resolved: 'VDOM', mount: 'an interop', plugins: [interop] },
        { resolved: 'Vapor', mount: 'an interop', plugins: [interop] }
      ])(
        'finds a stubbed async component by its resolved $resolved definition in $mount mount',
        async ({ resolved, plugins }) => {
          const Leaf =
            resolved === 'Vapor'
              ? Counter
              : defineComponent({ name: 'ResolvedLeaf', render: () => h('p') })
          const Lazy = defineAsyncComponent(() => Promise.resolve(Leaf))
          const wrapper = mount(
            {
              components: { Lazy },
              template: '<main><Lazy label="a" /></main>'
            },
            { global: { plugins, stubs: { Lazy: true } } }
          )
          await flushPromises()
          expect(wrapper.find('lazy-stub').exists()).toBe(true)
          expect(wrapper.findAllComponents(Leaf as object)).toHaveLength(1)
        }
      )

      test('does not match a real component that is also a custom stub', () => {
        // The stub for Original is a copy of Counter, next to a real Counter.
        const Original = { name: 'Original', render: () => h('i') }
        const original = mount(
          {
            render: () =>
              h('main', [h(Original), h(Counter, { label: 'real' })])
          },
          { global: { plugins: [interop], stubs: { Original: Counter } } }
        )
        expect(original.findAllComponents(Original)).toHaveLength(1)

        // The same with the renderers swapped: Counter stubbed by a VDOM component.
        const Replacement = { name: 'Replacement', render: () => h('b') }
        const counter = mount(
          {
            render: () =>
              h('main', [h(Counter, { label: 'a' }), h(Replacement)])
          },
          { global: { plugins: [interop], stubs: { Counter: Replacement } } }
        )
        expect(counter.findAllComponents(Counter)).toHaveLength(1)
      })

      test("does not match a Vapor definition through an earlier mount's stub", () => {
        const Original = { name: 'Original', render: () => h('i', 'actual') }
        const Host = { render: () => h('main', [h(Original)]) }
        mount(Host, {
          global: { plugins: [interop], stubs: { Original: Counter } }
        }).unmount()

        const plain = mount(Host, { global: { plugins: [interop] } })
        expect(plain.findComponent(Counter).exists()).toBe(false)
      })

      test('ignores stubs that another mount registered for a real component', () => {
        const Replacement = { name: 'Replacement', render: () => h('b') }
        const wrapper = mount(
          { render: () => h('div', [h(GlobalDefaults)]) },
          {
            global: {
              plugins: [interop],
              components: { GlobalChild: Replacement }
            }
          }
        )
        // A plain mount maps the real Replacement back to Counter globally.
        mount(
          { render: () => h('div', [h(Counter, { label: 'a' })]) },
          { global: { stubs: { Counter: Replacement } } }
        ).unmount()

        expect(wrapper.findAllComponents(Counter)).toEqual([])
        expect(wrapper.findAllComponents(Replacement)).toHaveLength(1)
      })
    })

    // Vite inlines Vue's NODE_ENV check in the browser bundle.
    describe.skipIf(typeof process === 'undefined' || !process.versions?.node)(
      'without DevTools',
      () => {
        beforeEach(({ onTestFinished }) => {
          vi.stubEnv('NODE_ENV', 'production')
          // Keep production mode through auto-unmount: these instances never registered for HMR.
          onTestFinished(() => {
            vi.unstubAllEnvs()
          })
        })

        test('does not search slot content inside a Vapor child', () => {
          for (const slots of [
            () => [h(Counter, { label: 's' })],
            () => ({ default: () => h(Counter, { label: 's' }) })
          ]) {
            const wrapper = mount(
              { render: () => h('div', [h(Card, null, slots())]) },
              { global: { plugins: [interop] } }
            )
            expect(wrapper.text()).toContain('s:0')
            // Array and function slots both render inside the Vapor child.
            expect(wrapper.findAllComponents(Counter)).toEqual([])
            wrapper.unmount()
          }
        })

        test('resolves a ref to a Vapor child inside a resolved Suspense', () => {
          const Parent = {
            components: { Counter },
            template: '<Suspense><Counter label="inside" ref="c" /></Suspense>'
          }
          const wrapper = mount(Parent, { global: { plugins: [interop] } })

          expect(wrapper.getComponent({ ref: 'c' }).text()).toBe('inside:0')
        })

        test('finds only direct Vapor children by name, CSS and ref', () => {
          const Parent = {
            components: { Counter, DiscoveryParent },
            template: `<main><Counter label="direct" ref="direct" />
                <DiscoveryParent :ids="['behind']" /></main>`
          }
          const wrapper = mount(Parent, { global: { plugins: [interop] } })

          // The VNode tree reaches a direct child; only the index reaches past it.
          expect(texts(wrapper.findAllComponents({ name: 'Counter' }))).toEqual(
            ['direct:0']
          )
          expect(texts(wrapper.findAllComponents('.counter'))).toEqual([
            'direct:0'
          ])
          expect(wrapper.getComponent({ ref: 'direct' }).text()).toBe(
            'direct:0'
          )
        })
      }
    )

    describe('lookup cost', () => {
      test('scans the instance index once per lookup', () => {
        const wrapper = mount(
          {
            render: () =>
              h(
                'main',
                Array.from({ length: 8 }, () => h(Greeting, { name: 'a' }))
              )
          },
          { global: { plugins: [interop] } }
        )
        // Count reads of this app's instance index, however the build bundles it.
        const app = wrapper.vm.$.appContext.app
        const values = Map.prototype.values
        let scans = 0
        vi.spyOn(Map.prototype, 'values').mockImplementation(function (
          this: Map<unknown, unknown>
        ) {
          let isIndex = false
          this.forEach(value => {
            isIndex ||=
              (value as { appContext?: { app: unknown } })?.appContext?.app ===
              app
          })
          if (isIndex) scans++
          return values.call(this)
        })
        wrapper.findAllComponents(Counter)
        expect(scans).toBe(1)
      })

      test('checks each indexed match once across many Vapor siblings', () => {
        const size = 64
        const wrapper = mount(
          {
            render: () =>
              h(
                'div',
                Array.from({ length: size }, () => h(Greeting, { name: 'a' }))
              )
          },
          { global: { plugins: [interop] } }
        )
        let reads = 0
        for (const vnode of wrapper.vm.$.subTree.children as VNode[]) {
          const instance = vnode.component!
          const parent = instance.parent
          Object.defineProperty(instance, 'parent', {
            configurable: true,
            get: () => (reads++, parent)
          })
        }
        expect(wrapper.findAllComponents(Greeting)).toHaveLength(size)
        // A pairwise check of boundaries and matches reads size squared times.
        expect(reads).toBeLessThan(size * 8)
      })
    })

    describe('restoring global state', () => {
      test('releases the DevTools hook when a VueWrapper extension throws', () => {
        const hook = devtoolsHook()
        config.plugins.VueWrapper.install(() => {
          throw new Error('extension failed')
        })
        try {
          expect(() =>
            mount({ render: () => h('p') }, { global: { plugins: [interop] } })
          ).toThrow('extension failed')
        } finally {
          config.plugins.VueWrapper.reset()
        }
        mount(
          { render: () => h('p') },
          { global: { plugins: [interop] } }
        ).unmount()
        expect(devtoolsHook()).toBe(hook)
      })

      test('tears down the app when restoring a frozen app config throws', () => {
        const hook = devtoolsHook()
        const host = document.body.appendChild(document.createElement('div'))
        const unmounted = vi.fn()
        // Freezing after mount makes restoring app.config.errorHandler throw.
        const freezeAfterMount = (app: App) => {
          app.use(interop)
          const appMount = app.mount
          app.mount = (...args: Parameters<App['mount']>) => {
            const vm = appMount(...args)
            Object.freeze(app.config)
            return vm
          }
        }
        try {
          expect(() =>
            mount(
              { render: () => h(Counter, { label: 'a' }), unmounted },
              { attachTo: host, global: { plugins: [freezeAfterMount] } }
            )
          ).toThrow('errorHandler')
          expect(unmounted).toHaveBeenCalledOnce()
          expect(host.childNodes).toHaveLength(0)
          expect(devtoolsHook()).toBe(hook)
        } finally {
          host.remove()
        }
      })

      test('restores global state when app.unmount is read-only', () => {
        const hook = devtoolsHook()
        let locked: App | undefined
        const lockUnmount = (app: App) => {
          app.use(interop)
          Object.defineProperty(app, 'unmount', { writable: false })
          locked = app
        }
        expect(() =>
          mount(
            { render: () => h('i') },
            { global: { plugins: [lockUnmount] } }
          )
        ).toThrow(TypeError)
        expect(locked!.config.errorHandler).toBeUndefined()
        expect(devtoolsHook()).toBe(hook)
      })
    })
  })

  describe('template refs', () => {
    test('returns an empty wrapper for an unknown component ref', () => {
      const Parent = { render: () => h(Unexposed, { ref: 'child' }) }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // A different ref names the Vapor child; the requested ref is absent.
      expect(wrapper.findComponent({ ref: 'missing' }).exists()).toBe(false)
    })

    test('resolves an element ref as DOM rather than as a component', () => {
      const Parent = {
        render: () => h('div', [h(Unexposed), h('input', { ref: 'field' })])
      }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // Both selectors address the same ref, but only the DOM query should match.
      expect(wrapper.find({ ref: 'field' }).element).toBe(
        wrapper.get('input').element
      )
      expect(wrapper.findComponent({ ref: 'field' }).exists()).toBe(false)
    })

    test.each([
      { kind: 'exposed', Child: ExposedCounter, inList: false },
      { kind: 'unexposed', Child: Unexposed, inList: false },
      { kind: 'exposed', Child: ExposedCounter, inList: true },
      { kind: 'unexposed', Child: Unexposed, inList: true }
    ])(
      'resolves refs to an $kind Vapor child (v-for: $inList)',
      ({ Child, inList }) => {
        const Parent = {
          components: { Child },
          template: inList
            ? '<Child v-for="n in 2" :key="n" ref="child" />'
            : '<Child ref="child" />'
        }
        const wrapper = mount(Parent, { global: { plugins: [interop] } })

        // The ref holds the child's exposed bindings, or a list of them;
        // either way it resolves to the first Vapor child.
        const first = wrapper.findAllComponents(Child)[0]!
        const found = wrapper.getComponent({ ref: 'child' })
        expect(found.vm).toBe(first.vm)
        expect(found.element).toBe(first.element)
        expect(wrapper.findComponent({ ref: 'missing' }).exists()).toBe(false)
      }
    )

    test('finds no Vapor child in a deactivated KeepAlive pane', async () => {
      const show = ref(true)
      const Pane = {
        components: { Counter },
        template: '<Counter label="pane" ref="c" />'
      }
      const Parent = {
        render: () =>
          h(Vue.KeepAlive, null, [show.value ? h(Pane) : h('i', 'other')])
      }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })
      const pane = wrapper.getComponent(Pane)
      const found = () => [
        pane.findComponent(Counter).exists(),
        pane.findComponent({ ref: 'c' }).exists(),
        pane.findComponent('.counter').exists()
      ]
      expect(found()).toEqual([true, true, true])

      // Ref and root CSS lookups agree with the definition lookup.
      show.value = false
      await Vue.nextTick()
      expect(found()).toEqual([false, false, false])

      show.value = true
      await Vue.nextTick()
      expect(found()).toEqual([true, true, true])
    })

    test('finds VDOM component refs alongside a Vapor sibling', () => {
      const Child = defineComponent({
        props: { value: { type: Number, required: true } },
        setup(props, { expose }) {
          expose({ count: ref(props.value) })
          return () => h('span')
        }
      })
      const Parent = {
        components: { Child, Unexposed },
        template: `<Unexposed /><Child ref="single" :value="3" />
      <Child v-for="n in [7, 9]" :key="n" ref="list" :value="n" />`
      }
      const wrapper = mount(Parent, { global: { plugins: [interop] } })

      // A single ref resolves directly; a v-for ref resolves to its first child.
      expect(wrapper.findComponent({ ref: 'single' }).vm.count).toBe(3)
      expect(wrapper.findComponent({ ref: 'list' }).vm.count).toBe(7)
    })
  })

  describe('inherited mount defaults', () => {
    beforeEach(() => {
      const original = config.global
      config.global = { ...original }
      return () => {
        config.global = original
      }
    })

    test('ignores inherited mocks on Vapor mounts but keeps them for VDOM mounts', () => {
      config.global.mocks = { $t: () => 'translated' }
      const GlobalChild = defineComponent({
        render() {
          return h(
            'p',
            typeof this.$t === 'function' ? this.$t('child') : 'untranslated'
          )
        }
      })

      // Use the same VDOM component under both apps so only the mount mode changes.
      const vapor = mount(GlobalDefaults, {
        experimentalVapor: true,
        global: { components: { GlobalChild }, plugins: [interop] }
      })
      expect(vapor.text()).toBe('untranslated')
      expect(mount(GlobalChild).text()).toBe('translated')
    })

    test('ignores inherited mixins on Vapor mounts but keeps them for VDOM mounts', () => {
      config.global.mixins = [{ provide: { message: 'from mixin' } }]
      const GlobalChild = {
        setup: () => {
          const message = inject('message', 'no mixin')
          return () => h('p', message)
        }
      }

      // Only an ancestor with the inherited mixin can supply this message.
      const vapor = mount(GlobalDefaults, {
        experimentalVapor: true,
        global: { components: { GlobalChild }, plugins: [interop] }
      })
      expect(vapor.text()).toBe('no mixin')
      expect(mount(GlobalChild).text()).toBe('from mixin')
    })

    test.each(['provide', 'plugins'] as const)(
      'inherits global.%s on both Vapor and VDOM mounts',
      option => {
        if (option === 'provide')
          config.global.provide = { message: 'provided' }
        else
          config.global.plugins = [
            (app: App) => app.provide('message', 'provided')
          ]
        const GlobalChild = {
          setup: () => {
            const message = inject('message', 'missing')
            return () => h('p', message)
          }
        }

        // The explicit interop plugin must not displace the inherited defaults.
        const vapor = mount(GlobalDefaults, {
          experimentalVapor: true,
          global: { components: { GlobalChild }, plugins: [interop] }
        })
        expect(vapor.text()).toBe('provided')
        expect(mount(GlobalChild).text()).toBe('provided')
      }
    )

    test.each([
      ['render function', { render: () => h('em', 'replacement') }],
      ['template', { template: '<em>replacement</em>' }]
    ] as const)(
      'requires interop only when a configured VDOM stub with a %s is rendered in Vapor',
      (_, Replacement) => {
        config.global.stubs = { StubbedChild: Replacement }
        const options = {
          experimentalVapor: true as const,
          props: { name: 'Ada' }
        }

        // An unused VDOM replacement should not make an unrelated mount fail.
        expect(mount(Greeting, options).text()).toBe('Hello, Ada!')
        expect(() => mount(StubParent, options)).toThrow(
          'The "StubbedChild" stub is a VDOM component. Add vaporInteropPlugin to global.plugins'
        )
        config.global.plugins = [interop]
        expect(mount(StubParent, options).get('em').text()).toBe('replacement')
      }
    )

    test('inherits component stubs on Vapor mounts and keeps per-mount overrides local', () => {
      const GlobalChild = {
        template: '<strong>real child</strong><span><slot /></span>'
      }
      config.global.components = { GlobalChild }
      config.global.stubs = { GlobalChild: true }
      config.global.renderStubDefaultSlot = true

      const mountVapor = (stubs?: Record<string, boolean | Vue.Component>) =>
        mount(GlobalDefaults, {
          experimentalVapor: true,
          global: { plugins: [interop], stubs }
        })

      expect(mountVapor().get('global-child-stub').text()).toBe('')
      const replacement = { template: '<em>local stub</em>' }
      expect(mountVapor({ GlobalChild: replacement }).get('em').text()).toBe(
        'local stub'
      )
      const live = mountVapor({ GlobalChild: false })
      expect(live.get('strong').text()).toBe('real child')
      // The real child confirms the slot was supplied in the same mount path.
      expect(live.get('span').text()).toBe('slot content')
      expect(mountVapor().get('global-child-stub').text()).toBe('')

      // Without resetting config, a VDOM parent should get the stub with its slot.
      const vdom = mount({
        template: '<GlobalChild>slot content</GlobalChild>'
      })
      expect(vdom.get('global-child-stub').text()).toBe('slot content')
    })
  })
})
