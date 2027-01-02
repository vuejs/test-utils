import { afterEach, assert, describe, expect, test } from 'vitest'
import * as Vue from 'vue'
import {
  KeepAlive,
  type Plugin,
  Suspense,
  defineComponent,
  h,
  nextTick,
  ref
} from 'vue'
import {
  DOMWrapper,
  VaporWrapper,
  VueWrapper,
  config,
  enableAutoUnmount,
  flushPromises,
  mount
} from '../../src'
import ScriptSetupWithSlottedChild from '../components/ScriptSetupWithSlottedChild.vue'
import TemplateOnly from '../components/TemplateOnly.vue'
import Card from './Card.vue'
import CommentedCounter from './CommentedCounter.vue'
import CommentedMultiRootCounter from './CommentedMultiRootCounter.vue'
import ConditionalRoot from './ConditionalRoot.vue'
import Counter from './Counter.vue'
import DiscoveryAlias from './DiscoveryAlias.vue'
import DiscoveryFragments from './DiscoveryFragments.vue'
import DiscoveryOutlet from './DiscoveryOutlet.vue'
import DiscoveryParent from './DiscoveryParent.vue'
import DiscoveryScopes from './DiscoveryScopes.vue'
import DiscoveryTeleport from './DiscoveryTeleport.vue'
import DiscoveryTransitionOutlet from './DiscoveryTransitionOutlet.vue'
import DiscoveryVdomSlot from './DiscoveryVdomSlot.vue'
import PropsParent from './PropsParent.vue'
import RecursiveRoot from './RecursiveRoot.vue'

const interop = Reflect.get(Vue, 'vaporInteropPlugin') as Plugin
const createComponent = Reflect.get(Vue, 'createComponent') as (
  component: object,
  props: () => object
) => unknown

describe('Vapor component discovery', () => {
  enableAutoUnmount(afterEach)

  test('scopes component lookups from native Vapor DOM wrappers', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['a', 'b'] }
    })
    const div = root.get('div')
    const first = div.get('section[aria-label="a"]')
    const second = div.get('section[aria-label="b"]')
    const button = second.get('button')

    const counters = div.findAllComponents(Counter)
    expect(counters.map(counter => counter.text())).toEqual(['a:0', 'b:0'])
    expect(counters[0]).toBeInstanceOf(VaporWrapper)
    expect(
      first.findAllComponents(Counter).map(counter => counter.text())
    ).toEqual(['a:0'])
    // A single lookup must rank only the matches in scope, even when the first
    // match in the mount is outside it.
    expect(second.findComponent(Counter).text()).toBe('b:0')
    expect(first.getComponent(Counter).element).toBe(first.element)
    expect(second.getComponent({ name: 'Counter' }).text()).toBe('b:0')
    expect(second.getComponent('.counter').text()).toBe('b:0')
    expect(div.findComponent({ ref: 'counter' }).exists()).toBe(false)
    expect(button.findComponent(Counter).exists()).toBe(false)
    expect(button.findComponent('.counter').exists()).toBe(false)
    expect(() => button.getComponent(Counter)).toThrow(
      'Unable to get specified component'
    )
    expect(button.findAllComponents(Counter)).toEqual([])
  })

  test('queries a teleported child without widening the root wrapper', async () => {
    const root = mount(DiscoveryTeleport, { experimentalVapor: true })
    const child = root.getComponent(Counter)
    const button = child.get('button')

    expect(child.get('section').getComponent(Counter).element).toBe(
      child.element
    )
    expect(button.findComponent(Counter).exists()).toBe(false)
    expect(document.body.querySelector('.teleported-sibling')).not.toBeNull()
    expect(child.findAll('button').map(wrapper => wrapper.element)).toEqual([
      button.element
    ])
    expect(root.find('button').exists()).toBe(false)
    await button.trigger('click')
    expect(child.get('button').text()).toBe('teleported:1')

    await root.setProps({ teleportDisabled: true })
    expect(root.get('button').element).toBe(button.element)
    expect(child.get('button').element).toBe(button.element)
  })

  test('orders teleported matches at their destination in the document', async () => {
    const root = mount(DiscoveryTeleport, {
      experimentalVapor: true,
      attachTo: document.body,
      props: { inline: true }
    })
    const labels = () =>
      root.findAllComponents(Counter).map(child => child.text())
    expect(labels()).toEqual(['inline:0', 'teleported:0'])

    await root.setProps({ teleportDisabled: true })
    expect(labels()).toEqual(['teleported:0', 'inline:0'])
  })

  test.each(['inline', 'teleported'] as const)(
    'puts the detached mount before the Teleport destination when %s mounts first',
    async first => {
      const root = mount(DiscoveryTeleport, {
        experimentalVapor: true,
        props: {
          inline: first === 'inline',
          hideTeleported: first === 'inline'
        }
      })
      expect(root.findComponent(Counter).text()).toBe(`${first}:0`)

      await root.setProps({ inline: true, hideTeleported: false })
      expect(
        root.findAllComponents(Counter).map(child => child.text())
      ).toEqual(['inline:0', 'teleported:0'])
      expect(root.findComponent(Counter).text()).toBe('inline:0')
    }
  )

  test('extends native roots and discovered children without changing VDOM or DOM extensions', () => {
    const {
      VaporWrapper: vaporPlugins,
      VueWrapper: vuePlugins,
      DOMWrapper
    } = config.plugins
    const originalVaporPlugins = vaporPlugins.installedPlugins.slice()
    const vdomPlugins = vuePlugins.installedPlugins.slice()
    const domPlugins = DOMWrapper.installedPlugins.slice()
    const Bridge = defineComponent({ render: () => h('article', 'mixed') })
    const setupTexts: string[] = []

    try {
      vaporPlugins.install(wrapper => {
        setupTexts.push(wrapper.text())
        return { getText: (selector: string) => wrapper.get(selector).text() }
      })
      vuePlugins.install(wrapper => ({ rootTag: wrapper.vm.$el.nodeName }))
      DOMWrapper.install(() => ({ isDOMResult: true }))

      const root = mount(DiscoveryScopes, {
        experimentalVapor: true,
        props: { showScope: false },
        global: { plugins: [interop], components: { Bridge } }
      })

      expect(setupTexts).toEqual(['outside:0mixed'])
      expect(root).toHaveProperty('getText', expect.any(Function))
      expect(root).not.toHaveProperty('rootTag')
      expect(root).not.toHaveProperty('isDOMResult')
      const [child] = root.findAllComponents(Counter)
      assert(child instanceof VaporWrapper)
      assert('getText' in child)
      const getText = child.getText
      assert(typeof getText === 'function')
      expect(getText('button')).toBe('outside:0')
      expect(() => getText('article')).toThrow('Unable to get')

      const bridge = root.getComponent(Bridge)
      expect(bridge).toHaveProperty('rootTag', 'ARTICLE')
      expect(bridge).not.toHaveProperty('getText')
      const output = root.get('button')
      expect(output).toHaveProperty('isDOMResult', true)
      expect(output).not.toHaveProperty('getText')
      expect(root.findComponent('aside').exists()).toBe(false)
      expect(root.find('aside').exists()).toBe(false)
      expect(setupTexts).toEqual(['outside:0mixed', 'outside:0'])

      const foundAgain = root.findComponent(Counter)
      expect(foundAgain).not.toBe(child)
      expect(foundAgain).toHaveProperty('getText', expect.any(Function))
      expect(setupTexts).toEqual(['outside:0mixed', 'outside:0', 'outside:0'])
    } finally {
      vaporPlugins.installedPlugins = originalVaporPlugins
      vuePlugins.installedPlugins = vdomPlugins
      DOMWrapper.installedPlugins = domPlugins
    }
  })

  test('keeps the mounted app live when a discovered child extension throws', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first'] }
    })
    const registry = config.plugins.VaporWrapper
    const plugins = registry.installedPlugins.slice()
    const error = new Error('child extension failed')
    try {
      registry.install(() => {
        throw error
      })
      expect(() => root.getComponent(Counter)).toThrow(error)
    } finally {
      registry.installedPlugins = plugins
    }
    expect(root.exists()).toBe(true)
    await root.setProps({ ids: ['second'] })
    expect(root.getComponent(Counter).text()).toBe('second:0')
  })

  test('resolves component refs on the current wrapper only', async () => {
    const Bridge = defineComponent({
      setup(_, { expose }) {
        expose({ ready: true })
        return () => h('article', 'mixed')
      }
    })
    const root = mount(DiscoveryScopes, {
      experimentalVapor: true,
      props: { showScope: true },
      global: { plugins: [interop], components: { Bridge } }
    })
    const scope = root.getComponent({ ref: 'scope' })
    assert(!(scope instanceof VueWrapper))
    expect(root.getComponent({ ref: 'counter' }).text()).toBe('outside:0')
    expect(scope.findComponent({ ref: 'counter' }).text()).toBe('inside:0')
    expect(root.find({ ref: 'scope' }).exists()).toBe(false)
    expect(root.find({ ref: 'output' }).exists()).toBe(false)
    expect(scope.get({ ref: 'output' }).element).toBe(
      scope.get('output').element
    )
    expect(root.findComponent({ ref: 'bridge' }).exists()).toBe(false)
    expect(scope.findComponent({ ref: 'output' }).exists()).toBe(false)
    const bridge = scope.getComponent({ ref: 'bridge' })
    assert(bridge instanceof VueWrapper)
    expect(bridge.vm).toHaveProperty('ready', true)
    expect(bridge.element).toBe(scope.get('article').element)

    await root.setProps({ showScope: false })
    expect(root.findComponent({ ref: 'scope' }).exists()).toBe(false)
    expect(scope.findComponent({ ref: 'counter' }).exists()).toBe(false)
    expect(() => root.getComponent({ ref: 'scope' })).toThrow(
      'Unable to get component with ref scope'
    )
  })

  test('ignores refs held by a deactivated KeepAlive child', async () => {
    const shown = ref(true)
    const Bridge = {
      render: () =>
        h(KeepAlive, null, {
          default: () =>
            shown.value ? h(DiscoveryParent, { ids: ['cached'] }) : null
        })
    }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })
    const scope = root.findComponent(DiscoveryParent)
    assert(!(scope instanceof VueWrapper))
    const selector = { ref: 'counter' }
    const counter = scope.getComponent(selector)

    shown.value = false
    await nextTick()
    expect(scope.exists()).toBe(true)
    expect(scope.findComponent(selector).exists()).toBe(false)
    expect(counter.html()).toBe('')
    expect(counter.find('button').exists()).toBe(false)

    shown.value = true
    await nextTick()
    expect(scope.getComponent(selector).vm).toBe(counter.vm)
    expect(counter.get('button').text()).toBe('cached:0')
  })

  test('uses the first rendered component with a ref in v-for', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'] }
    })
    expect(root.getComponent({ ref: 'counter' }).text()).toBe('first:0')
    await root.setProps({ ids: ['second', 'first'] })
    expect(root.getComponent({ ref: 'counter' }).text()).toBe('second:0')
    await root.setProps({ ids: ['second'] })
    expect(root.getComponent({ ref: 'counter' }).text()).toBe('second:0')
    await root.setProps({ ids: [] })
    expect(root.findComponent({ ref: 'counter' }).exists()).toBe(false)
  })

  test('matches a component definition, not a copy with the same name', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first'] }
    })

    // The copy has the same name and setup function, but a different identity.
    expect(root.findComponent({ ...Counter }).exists()).toBe(false)
    expect(root.findComponent(Counter).exists()).toBe(true)
  })

  test('scopes DOM queries to the matched child', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'] }
    })
    const child = root.findComponent(Counter)

    // The parent output and the other counter are outside this child's roots.
    expect(child.element).toBe(root.get('[aria-label="first"]').element)
    expect(child.find('output').exists()).toBe(false)
    expect(child.find('[aria-label="second"]').exists()).toBe(false)
  })

  test('triggers the sole rendered root after a template comment', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { components: { Bridge: CommentedCounter } }
    })
    const child = root.getComponent(CommentedCounter)

    expect(child.get('button').text()).toBe('0')
    await child.trigger('click')
    expect(child.get('button').text()).toBe('1')
    expect(child.element).toBe(child.get('button').element)
    expect(child.html({ raw: true })).toBe('<!--note--><button>1</button>')
  })

  test('triggers the first rendered root of a multi-root child after a template comment', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { components: { Bridge: CommentedMultiRootCounter } }
    })
    const child = root.getComponent(CommentedMultiRootCounter)
    const first = child.get('button.first')

    expect(first.text()).toBe('0')
    await child.trigger('click')
    expect(first.text()).toBe('1')
    expect(child.element).toBe(first.element)
  })

  test('exposes only the matched child’s live bindings', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'] }
    })
    const child = root.findComponent(Counter)

    // Writing the exposed ref updates this counter, not its same-type sibling.
    expect(child.vm).toEqual({ count: 0 })
    child.vm.count = 1
    await nextTick()
    expect(child.get('button').text()).toBe('first:1')
    expect(root.get('[aria-label="second"]').text()).toBe('second:0')
  })

  test('finds the first rendered match after a keyed move', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'] }
    })

    // Moving the existing instances changes DOM order, not mount order.
    await root.setProps({ ids: ['second', 'first'] })
    expect(root.get('section').text()).toBe('second:0')
    expect(root.findComponent(Counter).text()).toBe('second:0')
  })

  test('finds the surviving sibling after the first match is removed', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'] }
    })
    const child = root.findComponent(Counter)

    // Removing the first instance invalidates its wrapper, not the lookup.
    await root.setProps({ ids: ['second'] })
    expect(child.exists()).toBe(false)
    expect(child.find('button').exists()).toBe(false)
    expect(root.findComponent(Counter).text()).toBe('second:0')
  })

  test('gets the first rendered match after a keyed move', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'] }
    })

    // The first match is now the second counter in DOM order.
    await root.setProps({ ids: ['second', 'first'] })
    expect(root.getComponent(Counter).text()).toBe('second:0')
  })

  test('throws with the mount HTML when getComponent finds no match', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [] }
    })

    // A valid selector with no match throws from getComponent itself.
    expect(() => root.getComponent(Counter)).toThrow(
      /Unable to get specified component within: [\s\S]*<output>outside the child<\/output>/
    )
  })

  test('lists all live matches in DOM order after a keyed move', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second', 'removed'] }
    })

    await root.setProps({ ids: ['second', 'first'] })
    expect(root.findAllComponents(Counter).map(child => child.text())).toEqual([
      'second:0',
      'first:0'
    ])
    expect(
      root.findAllComponents({ name: 'Counter' }).map(child => child.text())
    ).toEqual(['second:0', 'first:0'])
  })

  test('lists newly inserted components before existing list items', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['b'] }
    })
    const labels = () =>
      root.findAllComponents(Counter).map(child => child.text())

    await root.setProps({ ids: ['a', 'b'] })
    expect(labels()).toEqual(['a:0', 'b:0'])
    await root.setProps({ leading: true })
    expect(labels()).toEqual(['leading:0', 'a:0', 'b:0'])
  })

  test('returns an empty list for a definition with no matches', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first'] }
    })

    // A same-name copy is a valid selector, but does not match by identity.
    expect(root.findAllComponents({ ...Counter })).toEqual([])
  })

  test('uses the DOM anchor of a component with an empty conditional root', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], conditional: true, show: true },
      global: { components: { Bridge: ConditionalRoot } }
    })

    // Mount the empty component later, at an anchor before the existing sibling.
    await root.setProps({ mixed: true })
    expect(
      root
        .findAllComponents(ConditionalRoot)
        .map(child => child.find('button').exists())
    ).toEqual([false, true])
    expect(root.getComponent(ConditionalRoot).find('button').exists()).toBe(
      false
    )
  })

  test('puts an indexed component without a DOM position after rendered matches', async () => {
    const Empty = { __vapor: true as const, name: 'Counter', setup: () => [] }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { components: { Bridge: Empty } }
    })
    const empty = root.getComponent(Empty)
    expect(empty.html()).toBe('')

    await root.setProps({ ids: ['rendered'] })
    const selector = { name: 'Counter' }
    expect(root.findAllComponents(selector).map(child => child.text())).toEqual(
      ['rendered:0', '']
    )
    expect(root.findComponent(selector).text()).toBe('rendered:0')
  })

  test('lists distinct descendants even when they share a DOM root', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { components: { Bridge: RecursiveRoot } }
    })

    // Both instances render the same span but expose their own depth.
    const children = root.findAllComponents(RecursiveRoot)
    expect(children.map(child => child.vm.depth)).toEqual([1, 0])
    expect(root.findComponent(RecursiveRoot).vm.depth).toBe(1)
    for (const child of children) {
      expect(child.element).toBe(root.get('span').element)
    }

    // CSS selects the outermost descendant sharing the element; it never selects itself.
    const outer = children.find(child => child.vm.depth === 1)
    assert(outer && !(outer instanceof VueWrapper))
    expect(root.findAllComponents('span')).toHaveLength(1)
    const match = root.getComponent('span')
    assert('vm' in match)
    expect(match.vm).toBe(outer.vm)
    const nested = outer.getComponent('span')
    assert('vm' in nested)
    expect(nested.vm).toHaveProperty('depth', 0)
  })

  test('finds implicit recursive instances by definition after directive stubbing', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: {
        components: { Bridge: RecursiveRoot },
        stubs: { vLeaf: true }
      }
    })

    // Prove the directive was stubbed before checking that both recursive
    // instances still match the original component definition.
    expect(root.get('span').attributes('data-leaf')).toBeUndefined()
    expect(
      root.findAllComponents(RecursiveRoot).map(child => child.vm.depth)
    ).toEqual([1, 0])
  })

  test('matches CSS against component root elements in DOM order', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first', 'second'], mixed: true },
      global: { components: { Bridge: CommentedMultiRootCounter } }
    })

    await root.setProps({ ids: ['second', 'first'] })
    expect(
      root.findAllComponents('.counter').map(child => child.text())
    ).toEqual(['second:0', 'first:0'])
    expect(root.findComponent('.counter').text()).toBe('second:0')
    expect(root.findComponent('.counter button').exists()).toBe(false)
    expect(() => root.getComponent('.counter button')).toThrow(
      'Unable to get component with selector .counter button'
    )
    // The matching button is the second element root of the component.
    expect(root.getComponent('button:not(.first)').text()).toBe('0second')
    expect(root.findAllComponents('button')).toHaveLength(1)
  })

  test('matches the components rendered by root lists and slots', () => {
    const root = mount(DiscoveryFragments, { experimentalVapor: true })

    expect(
      root.findAllComponents('.counter').map(child => child.element)
    ).toEqual(root.findAll('.counter').map(child => child.element))
    for (const label of ['list-2', 'slotted']) {
      const selector = `[aria-label="${label}"]`
      const child = root.getComponent(selector)
      assert(child instanceof VaporWrapper)
      expect(child.props('label')).toBe(label)
      expect(child.element).toBe(root.get(selector).element)
    }
  })

  test('matches a component through a slot flattened by Transition', () => {
    const root = mount(DiscoveryFragments, {
      experimentalVapor: true,
      global: { stubs: { transition: false } }
    })

    expect(
      root.findAllComponents('.transitioned').map(child => child.element)
    ).toEqual([root.get('.transitioned').element])
  })

  test('does not match a Vapor slot outlet by its VDOM slot content', () => {
    const Bridge = {
      render: () =>
        h(DiscoveryOutlet, null, {
          default: () => h('section', { class: 'vdom-slot' })
        })
    }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })

    const outlet = root.getComponent(DiscoveryOutlet)
    expect(outlet.get('.vdom-slot').element).toBe(
      root.get('.vdom-slot').element
    )
    expect(root.findAllComponents('.vdom-slot')).toHaveLength(0)
  })

  test('matches a Vapor Transition outlet by its VDOM slot content', () => {
    const Bridge = {
      render: () =>
        h('div', [
          h(DiscoveryTransitionOutlet, null, {
            default: () => h('section', { class: 'vdom-slot' })
          })
        ])
    }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: {
        plugins: [interop],
        components: { Bridge },
        stubs: { transition: false }
      }
    })

    const outlet = root.getComponent('.vdom-slot')
    expect(outlet).toBeInstanceOf(VaporWrapper)
    expect(outlet.element).toBe(root.get('.vdom-slot').element)
  })

  test('returns an ancestor CSS match before its nested match on different roots', () => {
    const root = mount(DiscoveryScopes, {
      experimentalVapor: true,
      props: { showScope: true },
      global: { components: { Bridge: CommentedCounter } }
    })
    const selector = 'div, [aria-label="inside"]'
    const inner = root.get('[aria-label="inside"]').element
    const outer = root.getComponent({ ref: 'scope' }).element

    expect(
      root.findAllComponents(selector).map(child => child.element)
    ).toEqual([outer, inner])
    expect(root.findComponent(selector).element).toBe(outer)
    expect(root.getComponent(selector).element).toBe(outer)
  })

  test('finds a nested instance but never the scope itself, even with a shared DOM root', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { components: { Bridge: RecursiveRoot } }
    })
    const parent = root
      .findAllComponents(RecursiveRoot)
      .find(child => child.vm.depth === 1)
    assert(parent && !(parent instanceof VueWrapper))

    // The recursive child and its parent both render the same span.
    const leaf = parent.findComponent(RecursiveRoot)
    assert(!(leaf instanceof VueWrapper))
    expect(leaf.vm.depth).toBe(0)
    expect(leaf.element).toBe(parent.element)
    expect(leaf.findComponent(RecursiveRoot).exists()).toBe(false)
  })

  // <!-- <i>item</i> -->
  const Item = defineComponent({
    name: 'Counter',
    render: () => h('i', 'item')
  })
  const LocalItem = { render: () => h('b', 'local') }
  // <!-- <article><Item /><Counter label="through VDOM" /><LocalItem /></article> -->
  const Bridge = {
    components: { Item, OtherLocalName: LocalItem, LocalItem },
    render: () =>
      h('article', [
        h(Item),
        h(Counter, { label: 'through VDOM' }),
        h(LocalItem)
      ])
  }

  test('limits child lookups to its subtree across the interop boundary', () => {
    const root = mount(DiscoveryScopes, {
      experimentalVapor: true,
      props: { showScope: true },
      global: { plugins: [interop], components: { Bridge } }
    })
    const scope = root.findComponent(DiscoveryParent)
    assert(!(scope instanceof VueWrapper))

    // The first app-wide counter is outside; the VDOM bridge also has a sibling match.
    expect(root.findComponent(Counter).text()).toBe('outside:0')
    expect(scope.findComponent(Counter).text()).toBe('inside:0')
    expect(scope.findAllComponents(Counter).map(child => child.text())).toEqual(
      ['inside:0', 'through VDOM:0']
    )
    expect(root.findAllComponents(Item)).toHaveLength(2)
    expect(scope.getComponent(Item).text()).toBe('item')
    expect(scope.findAllComponents(Item)).toHaveLength(1)
  })

  test('matches each descendant’s own name without changing definition lookup', () => {
    const root = mount(DiscoveryScopes, {
      experimentalVapor: true,
      props: { showScope: true },
      global: { plugins: [interop], components: { Bridge } }
    })
    const scope = root.getComponent(DiscoveryParent)
    assert(!(scope instanceof VueWrapper))

    // Counter gets its name from the SFC; Item declares the same name explicitly.
    const selector = { name: 'counter' }
    expect(root.findComponent(selector).text()).toBe('outside:0')
    expect(root.getComponent(selector).text()).toBe('outside:0')
    expect(root.findAllComponents(selector).map(child => child.text())).toEqual(
      [
        'outside:0',
        'inside:0',
        'item',
        'through VDOM:0',
        'item',
        'through VDOM:0'
      ]
    )
    expect(scope.findComponent(selector).text()).toBe('inside:0')
    expect(scope.getComponent(selector).text()).toBe('inside:0')
    expect(
      scope.findAllComponents(selector).map(child => child.text())
    ).toEqual(['inside:0', 'item', 'through VDOM:0'])
    expect(scope.findAllComponents(Item).map(child => child.text())).toEqual([
      'item'
    ])
    expect(scope.findComponent({ name: 'discovery-parent' }).exists()).toBe(
      false
    )
    expect(() => scope.getComponent({ name: 'ConfirmDialog' })).toThrow(
      'Unable to get component with name ConfirmDialog within:'
    )
    expect(scope.findComponent({ name: 'Item' }).exists()).toBe(false)
    expect(scope.getComponent({ name: 'local-item' }).text()).toBe('local')
    expect(root.findAllComponents({ name: 'Bridge' })).toHaveLength(2)
  })

  test('matches a definition with an inherited render method by identity', () => {
    const Same = () => h('i', 'functional')
    class Options {
      name = 'Same'
      render() {
        return h('b', 'options')
      }
    }
    const definition = new Options()
    const Bridge = { render: () => h('div', [h(Same), h(definition)]) }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })

    expect(root.getComponent({ name: 'Same' }).text()).toBe('functional')
    expect(root.getComponent(definition).text()).toBe('options')
  })

  test.each([
    ['Vapor parent', DiscoveryAlias, 'template-only', 'Template only'],
    [
      'Vapor parent (getter)',
      DiscoveryAlias,
      'direct-alias',
      'anonymous widget'
    ],
    [
      'VDOM slot owner',
      ScriptSetupWithSlottedChild,
      'template-only',
      'Template only'
    ],
    [
      'VDOM slot owner (Vapor child)',
      DiscoveryVdomSlot,
      'vapor-alias',
      'anonymous Vapor'
    ]
  ] as const)(
    'finds an unnamed child by its import alias in a %s',
    (_, Bridge, name, text) => {
      const root = mount(DiscoveryParent, {
        experimentalVapor: true,
        props: { ids: [], mixed: true },
        global: { plugins: [interop], components: { Bridge } }
      })

      expect(root.getComponent({ name }).text()).toBe(text)
    }
  )

  test('uses definition lookup for a slot provider alias unavailable through a native Vapor outlet', () => {
    const root = mount(DiscoveryAlias, {
      experimentalVapor: true,
      global: { plugins: [interop] }
    })

    const outlet = root.getComponent(DiscoveryOutlet)
    assert(!(outlet instanceof VueWrapper))
    const instances = root.findAllComponents(TemplateOnly)
    expect(instances).toHaveLength(2)
    const slotted = outlet.getComponent(TemplateOnly).element
    const direct = instances.find(child => child.element !== slotted)
    assert(direct)
    expect(outlet.findAllComponents(TemplateOnly)).toHaveLength(1)
    expect(outlet.findComponent({ name: 'slotted-alias' }).exists()).toBe(false)

    // Aliases match by definition: both aliases find only the directly rendered instance.
    for (const name of ['template-only', 'slotted-alias']) {
      const matches = root.findAllComponents({ name })
      // Compare identity: both instances render equal nodes.
      expect(matches.map(child => child.element === direct.element)).toEqual([
        true
      ])
    }
  })

  describe('mounting-option slots', () => {
    const Icon = defineComponent({ name: 'SlotIcon', template: '<i>icon</i>' })
    const Item = defineComponent({
      name: 'SlotItem',
      components: { Icon },
      props: { label: { type: String, required: true } },
      emits: ['pick'],
      template: `<p class="item" @click="$emit('pick', label)">{{ label }}<Icon /></p>`
    })
    const VdomCard = defineComponent({
      data: () => ({ count: 0 }),
      template: `
        <article>
          <header><slot name="title" /></header>
          <section><slot /></section>
          <button @click="count++">Increment</button>
          <slot name="details" :count="count" />
        </article>`
    })
    type Slots = Record<string, string | (() => unknown)>
    const global = {
      plugins: [interop],
      components: { SlotItem: Item, VaporCounter: Counter }
    }
    // Run the same lookups on both renderers, so Vapor stays on par with VDOM.
    const renderers = [
      {
        renderer: 'VDOM',
        mountCard: (slots: Slots) =>
          mount(VdomCard, { slots, global }) as VueWrapper
      },
      {
        renderer: 'Vapor',
        mountCard: (slots: Slots) =>
          mount(Card, {
            experimentalVapor: true,
            slots,
            global
          }) as unknown as VueWrapper
      }
    ]

    describe.each(renderers)('in a $renderer mount', ({ mountCard }) => {
      test.each([
        {
          type: 'render functions',
          slots: {
            default: () => [
              h(Item, { label: 'a' }),
              h(Counter, { label: 'b' }),
              h(Item, { label: 'c' })
            ],
            title: () => h(Item, { label: 'title' })
          }
        },
        {
          type: 'strings',
          slots: {
            default:
              '<SlotItem label="a" /><VaporCounter label="b" /><SlotItem label="c" />',
            title: '<SlotItem label="title" />'
          }
        }
      ])('finds components rendered by $type', ({ slots }) => {
        const root = mountCard(slots)
        const labels = (
          wrapper: Pick<VueWrapper, 'findAllComponents'>,
          selector: string | { name: string }
        ) =>
          wrapper
            .findAllComponents(selector)
            .map(child => child.props('label') as string)

        // Matches follow the DOM order, not the order of the slots option.
        expect(
          root.findAllComponents(Item).map(child => child.props('label'))
        ).toEqual(['title', 'a', 'c'])
        expect(labels(root, { name: 'slot-item' })).toEqual(['title', 'a', 'c'])
        expect(labels(root, '.item')).toEqual(['title', 'a', 'c'])
        expect(labels(root, { name: 'Counter' })).toEqual(['b'])
        expect(labels(root, '.counter')).toEqual(['b'])
        expect(root.getComponent(Counter)).toBeInstanceOf(VaporWrapper)

        // DOM wrappers only see the slot rendered inside them.
        expect(labels(root.get('header'), '.item')).toEqual(['title'])
        expect(labels(root.get('section'), { name: 'SlotItem' })).toEqual([
          'a',
          'c'
        ])
        expect(root.get('button').findComponent(Item).exists()).toBe(false)
      })

      test('searches and records events inside a slot component', async () => {
        const root = mountCard({
          default: () => [h(Item, { label: 'a' }), h(Item, { label: 'b' })]
        })
        expect(root.findAllComponents(Icon)).toHaveLength(2)

        const item = root.findAllComponents(Item)[1]!
        expect(item).toBeInstanceOf(VueWrapper)
        expect(item.findAllComponents(Icon)).toHaveLength(1)
        await item.trigger('click')
        expect(item.emitted('pick')).toEqual([['b']])
        expect(root.emitted('pick')).toBeUndefined()
      })

      test('returns a DOM wrapper for a functional slot component', () => {
        const Badge = () => h('b', 'badge')
        const root = mountCard({ default: () => h(Badge) })

        const badge = root.getComponent(Badge)
        expect(badge).toBeInstanceOf(DOMWrapper)
        expect(badge.text()).toBe('badge')
      })

      test('tracks a component toggled by a slot prop', async () => {
        const root = mountCard({
          details: '<SlotItem v-if="params.count === 1" label="one" />'
        })
        expect(root.findComponent(Item).exists()).toBe(false)

        await root.get('button').trigger('click')
        const item = root.findComponent(Item)
        expect(item.props('label')).toBe('one')

        await root.get('button').trigger('click')
        expect(root.findAllComponents(Item)).toEqual([])
        expect(root.findAllComponents('.item')).toEqual([])
        expect(item.exists()).toBe(false)
      })
    })

    test('finds an unnamed slot component by the alias the mounted component registers', () => {
      const Unnamed = { render: () => h('li', 'item') }
      const createSlot = Reflect.get(Vue, 'createSlot') as () => unknown
      const root = mount(
        {
          __vapor: true,
          components: { ListItem: Unnamed },
          setup: () => createSlot()
        },
        {
          experimentalVapor: true,
          slots: { default: () => h(Unnamed) },
          global
        }
      )

      expect(root.getComponent({ name: 'ListItem' }).text()).toBe('item')
    })

    test('finds native slot components and their descendants without interop', () => {
      const root = mount(Card, {
        experimentalVapor: true,
        slots: {
          default: () =>
            createComponent(DiscoveryParent, () => ({ ids: ['a', 'b'] })),
          title: () => createComponent(Counter, () => ({ label: 'title' }))
        },
        // DiscoveryParent always resolves Bridge, but doesn't render it here.
        global: { components: { Bridge: Counter } }
      })
      const texts = (matches: { text(): string }[]) =>
        matches.map(match => match.text())

      expect(texts(root.findAllComponents(Counter))).toEqual([
        'title:0',
        'a:0',
        'b:0'
      ])
      const slotted = ['a:0', 'b:0']
      const parent = root.getComponent(DiscoveryParent)
      assert(parent instanceof VaporWrapper)
      expect(texts(parent.findAllComponents(Counter))).toEqual(slotted)
      const section = root.get('article > section')
      expect(texts(section.findAllComponents(Counter))).toEqual(slotted)
      expect(texts(section.findAllComponents('.counter'))).toEqual(slotted)
    })
  })

  test('does not search a replacement subtree through a removed Vapor wrapper', async () => {
    const root = mount(DiscoveryScopes, {
      experimentalVapor: true,
      props: { showScope: true },
      global: { plugins: [interop], components: { Bridge } }
    })
    const removed = root.findComponent(DiscoveryParent)
    assert(!(removed instanceof VueWrapper))
    await root.setProps({ showScope: false })
    await root.setProps({ showScope: true })

    const replacement = root.findComponent(DiscoveryParent)
    assert(!(replacement instanceof VueWrapper))
    expect(replacement.findComponent(Counter).exists()).toBe(true)
    expect(removed.findComponent(Counter).exists()).toBe(false)
    expect(removed.findAllComponents(Counter)).toEqual([])
    expect(() => removed.getComponent(Counter)).toThrow(
      'Unable to get specified component'
    )
  })

  test('uses VaporWrapper for both roots and children but guards mount controls', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first'] }
    })
    const child = root.findComponent(Counter)

    expect(root).toBeInstanceOf(VaporWrapper)
    expect(child).toBeInstanceOf(VaporWrapper)
    expect(() => child.setProps({ label: 'changed' })).toThrow(
      'You can only use setProps on your mounted component'
    )
    expect(() => child.unmount()).toThrow(
      'wrapper.unmount() can only be called by the root wrapper'
    )
    expect(root.exists()).toBe(true)
    expect(child.text()).toBe('first:0')
  })

  test('reads live child props that differ from the root props', async () => {
    const root = mount(PropsParent, { experimentalVapor: true })
    const child = root.getComponent(Counter)
    const childProps = child.props()

    expect(root.props()).toEqual({ label: 'default' })
    expect(childProps.label).toBe('child: default')
    expect(child.attributes('data-test')).toBe('child')
    expect(childProps).not.toHaveProperty('data-test')

    await root.setProps({ label: 'updated' })

    expect(root.props('label')).toBe('updated')
    expect(child.props('label')).toBe('child: updated')
    expect(childProps.label).toBe('child: updated')
  })

  test('does not expose fallthrough attrs as props on a functional Vapor child', () => {
    const Child = Object.assign(
      (_props: { class?: string }) => document.createElement('p'),
      { __vapor: true as const }
    )
    const createComponent = Reflect.get(Vue, 'createComponent') as (
      component: typeof Child,
      props: { class: string }
    ) => unknown
    const root = mount(
      {
        __vapor: true,
        setup: () => createComponent(Child, { class: 'fallthrough' })
      },
      { experimentalVapor: true }
    )
    const child = root.getComponent(Child)

    expect(child.classes()).toContain('fallthrough')
    expect(child.props()).toEqual({})
    expect(child.props('class')).toBeUndefined()
  })

  test('rejects unsupported child APIs explicitly rather than omitting methods', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first'] }
    })
    const child = root.getComponent(Counter)

    expect(() => child.setData({ count: 2 })).toThrow(
      'setData is not supported for Vapor'
    )
    expect(child.vm.count).toBe(0)
  })

  test('clears matches when the mount is unmounted', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first'] }
    })
    const child = root.findComponent(Counter)

    // Unmount invalidates existing child wrappers and clears future lookups.
    root.unmount()
    expect(child.exists()).toBe(false)
    expect(root.findComponent(Counter).exists()).toBe(false)
  })

  test('does not match a child from a different app', () => {
    const first = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: ['first'] }
    })
    const second = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [] }
    })

    // The first app has a counter, but the second app does not.
    expect(first.findComponent(Counter).exists()).toBe(true)
    expect(second.findComponent(Counter).exists()).toBe(false)
  })

  test('finds and removes a Vapor child across a VDOM bridge', async () => {
    // <!-- <article><Counter label="mixed" /></article> -->
    const Bridge = {
      render: () => h('article', [h(Counter, { label: 'mixed' })])
    }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })

    // The counter has a VDOM parent but still belongs to this Vapor app.
    const child = root.findComponent(Counter)
    expect(child.element).toBe(root.get('article section').element)
    await root.setProps({ mixed: false })
    expect(child.exists()).toBe(false)
  })

  test('returns a VueWrapper for a VDOM child of a native Vapor root', () => {
    // <!-- <article>{{ label }}</article> -->
    const Bridge = defineComponent({
      name: 'Bridge',
      props: { label: { type: String, default: 'mixed' } },
      render() {
        return h('article', this.label)
      }
    })
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })

    // A same-name copy does not match; the actual child exposes VDOM props.
    expect(root.findComponent({ ...Bridge }).exists()).toBe(false)
    const child = root.getComponent(Bridge)
    expect(child.props('label')).toBe('mixed')
    expect(child.element).toBe(root.get('article').element)
    expect(root.getComponent({ ref: 'bridge' }).element).toBe(child.element)
  })

  test('returns a DOM wrapper for a functional VDOM child', () => {
    // <!-- <article>functional</article> -->
    const Bridge = () => h('article', 'functional')
    Bridge.displayName = 'FunctionalChild'
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })

    // There is no public component instance for the functional child.
    const child = root.getComponent(Bridge)
    expect(child.element).toBe(root.get('article').element)
    expect(child).not.toHaveProperty('vm')
    const namedChild = root.getComponent({ name: 'functional-child' })
    expect(namedChild.element).toBe(child.element)
    expect(namedChild).not.toHaveProperty('vm')
    const cssChild = root.getComponent('article')
    expect(cssChild.element).toBe(child.element)
    expect(cssChild).not.toHaveProperty('vm')
  })

  test('lists VDOM matches only while their Vapor branch is mounted', async () => {
    // <!-- <span>{{ label }}</span> -->
    const Item = defineComponent({
      props: { label: String },
      render() {
        return h('span', this.label)
      }
    })
    // <!-- <article><Item label="one" /><Item label="two" /></article> -->
    const Bridge = {
      render: () =>
        h('article', [h(Item, { label: 'one' }), h(Item, { label: 'two' })])
    }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })

    // An interop subtree can hold multiple live instances of one definition.
    const items = root.findAllComponents(Item)
    expect(items.map(item => item.props('label'))).toEqual(['one', 'two'])
    await root.setProps({ mixed: false })
    expect(items.map(item => item.exists())).toEqual([false, false])
    expect(root.findAllComponents(Item)).toEqual([])
  })

  test('excludes cached branches and their descendants until reactivation', async () => {
    const shown = ref(true)
    // <!-- <span>{{ label }}</span> -->
    const Item = defineComponent({
      props: { label: String },
      render() {
        return h('span', this.label)
      }
    })
    // <!-- <article><Item label="cached" /><Counter label="counter" /></article> -->
    const Cached = {
      render: () =>
        h('article', [
          h(Item, { label: 'cached' }),
          h(Counter, { label: 'counter' })
        ])
    }
    /*
    <!--
    <div>
      <KeepAlive><Cached v-if="shown" /></KeepAlive>
      <Item label="active" />
    </div>
    -->
    */
    const Bridge = {
      render: () =>
        h('div', [
          h(KeepAlive, null, {
            default: () => (shown.value ? h(Cached) : null)
          }),
          h(Item, { label: 'active' })
        ])
    }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })
    const counter = root.getComponent(Counter)
    counter.vm.count = 7
    expect(root.findComponent(Item).props('label')).toBe('cached')

    shown.value = false
    await nextTick()
    // Only the cached root is marked deactivated; its VDOM and Vapor
    // descendants must also disappear from discovery, but not from the cache.
    expect(root.find('article').exists()).toBe(false)
    expect(root.findComponent(Cached).exists()).toBe(false)
    expect(root.findComponent(Counter).exists()).toBe(false)
    expect(root.findAllComponents('.counter')).toEqual([])
    expect(() => root.getComponent(Counter)).toThrow(
      'Unable to get specified component'
    )
    expect(root.findAllComponents(Counter)).toEqual([])
    expect(root.getComponent(Item).props('label')).toBe('active')
    expect(
      root.findAllComponents(Item).map(item => item.props('label'))
    ).toEqual(['active'])

    shown.value = true
    await nextTick()
    expect(root.getComponent(Counter).vm).toBe(counter.vm)
    expect(root.getComponent(Counter).vm.count).toBe(7)
    expect(
      root.findAllComponents(Item).map(item => item.props('label'))
    ).toEqual(['cached', 'active'])
  })

  test.each(['fallback', 'previous branch'])(
    'finds only the %s while Suspense is pending',
    async active => {
      const pending = ref(active === 'fallback')
      let resolve!: () => void
      const promise = new Promise<void>(done => (resolve = done))
      // <!-- <span>{{ label }}</span> -->
      const Item = defineComponent({
        props: { label: String },
        render() {
          return h('span', this.label)
        }
      })
      // <!-- <i>ready</i> (after async setup completes) -->
      const Async = {
        async setup() {
          await promise
          return () => h('i', 'ready')
        }
      }
      /*
    <!--
    <Suspense>
      <div v-if="pending"><Item label="content" /><Counter label="mixed" /><Async /></div>
      <Item v-else label="previous branch" />
      <template #fallback><Item label="fallback" /></template>
    </Suspense>
    -->
    */
      const Bridge = {
        render: () =>
          h(Suspense, null, {
            default: () =>
              pending.value
                ? h('div', [
                    h(Item, { label: 'content' }),
                    h(Counter, { label: 'mixed' }),
                    h(Async)
                  ])
                : h(Item, { label: 'previous branch' }),
            fallback: () => h(Item, { label: 'fallback' })
          })
      }
      const root = mount(DiscoveryParent, {
        experimentalVapor: true,
        props: { ids: [], mixed: true },
        global: { plugins: [interop], components: { Bridge } }
      })

      pending.value = true
      await nextTick()

      // The content instance is mounted but only the active branch is discoverable.
      expect(root.getComponent(Bridge).getComponent(Item).text()).toBe(active)
      expect(root.findComponent(Item).text()).toBe(active)
      expect(root.findAllComponents(Item).map(item => item.text())).toEqual([
        active
      ])
      expect(root.findComponent(Counter).exists()).toBe(false)

      resolve()
      await flushPromises()
      expect(root.getComponent(Item).text()).toBe('content')
      expect(root.getComponent(Counter).text()).toBe('mixed:0')
      expect(root.findAllComponents(Item).map(item => item.text())).toEqual([
        'content'
      ])
    }
  )

  test('returns a VDOM wrapper when rendering is inherited', () => {
    // <!-- <article>inherited</article> -->
    const Bridge = { extends: { render: () => h('article', 'inherited') } }
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })
    const child = root.getComponent(Bridge)
    // Both possible wrappers have props(), so consumers need no shape check.
    expect(child.props()).toEqual({})
    expect(child.vm).toHaveProperty('$el', root.get('article').element)
  })

  test('records VDOM child emits without adding them to the Vapor root history', async () => {
    // <!-- <button @click="$emit('select', 7)">select</button> -->
    const Bridge = defineComponent({
      emits: { select: (value: number) => typeof value === 'number' },
      setup(_, { emit }) {
        return () => h('button', { onClick: () => emit('select', 7) }, 'select')
      }
    })
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], mixed: true },
      global: { plugins: [interop], components: { Bridge } }
    })
    const child = root.findComponent(Bridge)

    // The event belongs to the VDOM instance, not the native mount root.
    await child.get('button').trigger('click')
    expect(child.emitted('select')).toEqual([[7]])
    expect(root.emitted('select')).toBeUndefined()

    root.unmount()
    expect(child.emitted('select')).toBeUndefined()
  })

  test('keeps reading the child’s roots as its conditional DOM changes', async () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], conditional: true, show: false }
    })
    const child = root.findComponent(ConditionalRoot)

    // The button is replaced by an anchor without unmounting the component.
    expect(child.find('button').exists()).toBe(false)
    await root.setProps({ show: true })
    expect(child.get('button').element).toBe(root.get('button').element)
    await root.setProps({ show: false })
    expect(child.find('button').exists()).toBe(false)
    expect(child.exists()).toBe(true)
  })

  test('returns an empty vm for a child without exposed bindings', () => {
    const root = mount(DiscoveryParent, {
      experimentalVapor: true,
      props: { ids: [], conditional: true, show: true }
    })

    // The child has props and an emit binding, but exposes neither.
    expect(root.findComponent(ConditionalRoot).vm).toEqual({})
  })
})
