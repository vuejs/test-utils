import { afterEach, describe, expect, expectTypeOf, test, vi } from 'vitest'
import { type App, type HTMLAttributes, nextTick, ref, watchEffect } from 'vue'
import { config, enableAutoUnmount, mount, renderToString } from '../../src'
import Async from './Async.vue'
import ConditionalRoot from './ConditionalRoot.vue'
import Counter from './Counter.vue'
import Directed from './Directed.vue'
import DirectiveSources from './DirectiveSources.vue'
import ExposedCounter from './ExposedCounter.vue'
import ForwardedAttrs from './ForwardedAttrs.vue'
import Greeting from './Greeting.vue'
import InjectedMessage from './InjectedMessage.vue'
import ListRoot from './ListRoot.vue'
import ModelPicker from './ModelPicker.vue'
import ModelPickerParent from './ModelPickerParent.vue'
import Teleported from './Teleported.vue'
import Unexposed from './Unexposed.vue'

describe('Vapor native mount', () => {
  enableAutoUnmount(afterEach)

  describe('mounting and plugins', () => {
    test('requires explicit opt-in to mount a compiled Vapor root', () => {
      // Without the flag, mount should reject the root rather than try VDOM rendering.
      expect(() => mount(Counter, { props: { label: 'Count' } })).toThrow(
        'Mount Vapor components with experimentalVapor: true'
      )
    })

    test('rejects the Vapor opt-in for a VDOM root', () => {
      expect(() =>
        mount({ template: '<p>VDOM</p>' }, { experimentalVapor: true })
      ).toThrow(
        'experimentalVapor: true is only supported for Vapor components'
      )
    })

    test('rejects an async Vapor root mounted without Suspense', () => {
      // The native mount has no parent Suspense boundary to await setup.
      expect(() => mount(Async, { experimentalVapor: true })).toThrow(
        'inside <Suspense>'
      )
    })

    test('renders the initial prop of a compiled Vapor component', () => {
      // A pure Vapor root needs no interop plugin.
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' }
      })

      expect(wrapper.text()).toBe('Hello, Ada!')
    })

    test('installs caller plugins on the native Vapor app', () => {
      const install = vi.fn<(app: App) => void>()
      mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' },
        global: { plugins: [{ install }] }
      })

      // A VDOM host could render the same greeting; the plugin must receive the Vapor app.
      expect(install).toHaveBeenCalledWith(
        expect.objectContaining({ vapor: true })
      )
    })

    test('makes a plugin-provided value available during Vapor setup', () => {
      // The component injects the message during setup, so the plugin must run first.
      const wrapper = mount(InjectedMessage, {
        experimentalVapor: true,
        global: {
          plugins: [(app: App) => app.provide('message', 'From the plugin')]
        }
      })

      expect(wrapper.text()).toBe('From the plugin')
    })
  })

  describe('exposed instance', () => {
    test('infers the vm type from defineExpose', () => {
      const wrapper = mount(ExposedCounter, { experimentalVapor: true })

      // count is an unwrapped number; the private label is not part of the type.
      expectTypeOf(wrapper.vm).toEqualTypeOf<{ count: number }>()
    })

    test('returns an empty vm when the component does not call defineExpose', () => {
      // Greeting uses the name prop in its template but exposes nothing to callers.
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' }
      })

      expect(wrapper.vm).toEqual({})
    })

    test('reads an exposed ref through vm as a live, unwrapped value', async () => {
      const wrapper = mount(ExposedCounter, { experimentalVapor: true })
      const vm = wrapper.vm

      // The same vm should read the current count, not a snapshot taken at mount.
      expect(vm.count).toBe(0)
      await wrapper.get('button').trigger('click')
      expect(vm.count).toBe(1)
    })

    test('keeps private setup state and Vue instance properties off vm', () => {
      const { vm } = mount(ExposedCounter, { experimentalVapor: true })

      // The template reads label, but defineExpose only publishes count.
      expect(vm).not.toHaveProperty('label')
      expect(vm).not.toHaveProperty('$')
      expect(vm).not.toHaveProperty('$el')
    })
  })

  describe('props, attrs and listeners', () => {
    test('passes mount attrs to the rendered Vapor root', () => {
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' },
        attrs: { id: 'greeting' }
      })

      // The id belongs on the rendered paragraph, not its mount container.
      expect(wrapper.get('p').attributes('id')).toBe('greeting')
      expect(wrapper.props()).toEqual({ name: 'Ada' })
      expect(wrapper.props('name')).toBe('Ada')
    })

    test('adds a fallthrough class with no initial attrs', async () => {
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' }
      })
      const root = wrapper.get('p')
      expect(root.classes()).toEqual([])

      await wrapper.setProps({ name: 'Grace', class: 'active' })

      expect(root.text()).toBe('Hello, Grace!')
      expect(root.classes()).toEqual(['active'])
    })

    test('forwards a late attribute through $attrs with inheritAttrs disabled', async () => {
      const wrapper = mount(ForwardedAttrs, { experimentalVapor: true })
      const button = wrapper.get('button')
      expect(button.attributes('id')).toBeUndefined()

      const attrs: HTMLAttributes = { id: 'forwarded' }
      await wrapper.setProps(attrs)

      expect(button.attributes('id')).toBe('forwarded')
      expect(wrapper.get('section').attributes('id')).toBeUndefined()
    })

    test('adds a native click listener with no initial props or attrs', async () => {
      const wrapper = mount(ExposedCounter, { experimentalVapor: true })
      const button = wrapper.get('button')
      const onClick = vi.fn<(event: MouseEvent) => void>()
      const attrs: HTMLAttributes = { onClick }

      await button.trigger('click')
      expect(onClick).not.toHaveBeenCalled()
      await wrapper.setProps(attrs)
      expect(onClick).not.toHaveBeenCalled()
      await button.trigger('click')

      expect(onClick).toHaveBeenCalledExactlyOnceWith(expect.any(MouseEvent))
    })

    test('reads a cast Boolean prop and its updated value', async () => {
      const wrapper = mount(ConditionalRoot, {
        experimentalVapor: true,
        attrs: { show: '' }
      })

      expect(wrapper.props('show')).toBe(true)
      await wrapper.setProps({ show: false })
      expect(wrapper.props()).toEqual({ show: false })
    })

    test('passes the emitted change payload to the mount listener', async () => {
      const onChange = vi.fn<(value: number) => void>()
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Count', onChange }
      })

      // A DOM click makes Counter emit a component event with the new count.
      await wrapper.get('button').trigger('click')
      expect(onChange).toHaveBeenCalledExactlyOnceWith(1)
    })

    test('preserves component state when setProps changes a prop', async () => {
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Before' }
      })

      // A remount would update the label but reset the count to zero.
      await wrapper.get('button').trigger('click')
      await wrapper.setProps({ label: 'After' })
      expect(wrapper.text()).toBe('After:1')
    })

    test('preserves a ref passed through setProps', async () => {
      const observe = vi.fn<(value: number) => void>()
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Count', observe }
      })

      // Counter's effect reads signal.value, so later writes must reach it too.
      const signal = ref(4)
      await wrapper.setProps({ signal })
      signal.value = 7
      await nextTick()
      expect(observe.mock.calls).toEqual([[0], [4], [7]])
    })
  })

  describe('DOM queries', () => {
    test('includes the component root in findAll results', () => {
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' }
      })

      // Greeting's only <p> is its root; a descendants-only search would miss it.
      expect(wrapper.findAll('p')).toHaveLength(1)
    })

    test('scopes DOM queries to the single rendered root', () => {
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Count' }
      })

      const selector = ':scope > button'
      expect(wrapper.findAll(selector).map(node => node.text())).toEqual([
        'Count:0'
      ])
      expect(wrapper.find(selector).text()).toBe('Count:0')
      expect(wrapper.get(selector).text()).toBe('Count:0')
    })

    test('returns an empty wrapper when find has no match', () => {
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' }
      })

      // Unlike get(), find() lets callers check for a missing element without throwing.
      expect(wrapper.find('button').exists()).toBe(false)
    })

    test('reads the current attribute from the component root', async () => {
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'First counter' }
      })

      // Counter binds its label prop to aria-label on the root <section>.
      expect(wrapper.attributes('aria-label')).toBe('First counter')
      await wrapper.setProps({ label: 'Renamed counter' })
      expect(wrapper.attributes('aria-label')).toBe('Renamed counter')
    })

    test('reads classes from the component root', () => {
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Count' }
      })

      // The counter class belongs to the root <section>, not the mount container.
      expect(wrapper.classes()).toEqual(['counter'])
    })

    test('returns the rendered root markup from html()', () => {
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' }
      })

      // Include the component's <p>, but not its mount container.
      expect(wrapper.html()).toBe('<p>Hello, Ada!</p>')
    })

    test('reads the updated text after a click', async () => {
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Count' }
      })

      // Awaiting trigger() should be enough to see the rendered update.
      expect(wrapper.text()).toBe('Count:0')
      await wrapper.get('button').trigger('click')
      expect(wrapper.text()).toBe('Count:1')
    })
  })

  describe('directives', () => {
    test('stubs registry directives without changing direct imports or later mounts', () => {
      const original = config.global.stubs
      const write = (text: string) => (el: Element) => {
        el.textContent = text
      }
      const options = {
        experimentalVapor: true as const,
        global: {
          plugins: [
            (app: App) => {
              app.directive('appLabel', write('App'))
            }
          ]
        }
      }
      const labels = (
        stubs?: Record<string, boolean | ((el: Element) => void)>
      ) =>
        mount(DirectiveSources, {
          ...options,
          global: { ...options.global, stubs }
        })
          .findAll('p')
          .map(p => p.text())

      config.global.stubs = {
        ...original,
        vAppLabel: true,
        vLocalLabel: true,
        vLabel: true
      }
      try {
        // The paragraphs use an app registration, a local registration, and
        // a direct import. Only the first two go through directive stubbing.
        expect(labels()).toEqual(['', '', 'Original'])
        expect(
          labels({ vAppLabel: false, vLocalLabel: write('Local stub') })
        ).toEqual(['App', 'Local stub', 'Original'])
        expect(
          labels({ vAppLabel: write('App stub'), vLocalLabel: false })
        ).toEqual(['App stub', 'Original', 'Original'])
        // The two overrides above must not mutate the shared defaults.
        expect(labels()).toEqual(['', '', 'Original'])
      } finally {
        config.global.stubs = original
      }
      expect(labels()).toEqual(['App', 'Original', 'Original'])
    })

    test('uses the app directive only when the template resolves it globally', () => {
      const replacement = (el: Element) => {
        el.textContent = 'Replacement'
      }
      const wrapper = mount(DirectiveSources, {
        experimentalVapor: true,
        global: {
          directives: {
            appLabel: replacement,
            localLabel: replacement,
            label: replacement
          }
        }
      })

      // The other paragraphs use a component-local registration and a direct import.
      expect(wrapper.findAll('p').map(p => p.text())).toEqual([
        'Replacement',
        'Original',
        'Original'
      ])
    })

    test('passes the template binding to a global Vapor directive', () => {
      const wrapper = mount(Directed, {
        experimentalVapor: true,
        props: { label: 'Hello' },
        global: {
          directives: {
            label(el, value, arg, modifiers) {
              // The template uses v-label:prefix.strong on its paragraph.
              if (modifiers?.strong) el.textContent = `${arg?.()}: ${value?.()}`
            }
          }
        }
      })

      expect(wrapper.get('p').text()).toBe('prefix: Hello')
    })

    test('updates a directive effect when its bound prop changes', async () => {
      const observe = vi.fn()
      const wrapper = mount(Directed, {
        experimentalVapor: true,
        props: { label: 'Before' },
        global: {
          directives: {
            label(el, value) {
              // Reading the getter inside the effect tracks the bound prop.
              watchEffect(() => {
                el.textContent = value?.()
                observe(el.textContent)
              })
            }
          }
        }
      })

      await wrapper.setProps({ label: 'After' })
      expect(observe.mock.calls).toEqual([['Before'], ['After']])
      expect(wrapper.text()).toBe('After')
    })

    test('calls the cleanup returned by a directive on unmount', () => {
      const cleanup = vi.fn()
      const wrapper = mount(Directed, {
        experimentalVapor: true,
        props: { label: 'Hello' },
        global: { directives: { label: () => cleanup } }
      })

      // The returned function is for disposal, not part of mounting.
      expect(cleanup).not.toHaveBeenCalled()
      wrapper.unmount()
      expect(cleanup).toHaveBeenCalledOnce()
    })

    test('stops directive effects on unmount', async () => {
      const signal = ref(0)
      const observe = vi.fn()
      const wrapper = mount(Directed, {
        experimentalVapor: true,
        props: { label: 'Hello' },
        global: {
          directives: {
            label() {
              watchEffect(() => observe(signal.value))
            }
          }
        }
      })

      // The same external ref changes on both sides of unmount; only the first write is observed.
      signal.value = 1
      await nextTick()
      wrapper.unmount()
      signal.value = 2
      await nextTick()
      expect(observe.mock.calls).toEqual([[0], [1]])
    })
  })

  describe('multiple roots', () => {
    test('returns matches across multiple roots in DOM order', () => {
      const wrapper = mount(Unexposed, { experimentalVapor: true })

      // The first <b> is nested inside a <p>; the second <b> is itself a root.
      expect(wrapper.findAll('b').map(node => node.text())).toEqual([
        'first',
        'second'
      ])
    })

    test('find returns the first match across multiple roots', () => {
      const wrapper = mount(Unexposed, { experimentalVapor: true })

      // The nested <b> comes before the root-level <b> in the document.
      expect(wrapper.find('b').text()).toBe('first')
    })

    test('scopes DOM queries to each rendered root as the root count changes', async () => {
      const wrapper = mount(ListRoot, { experimentalVapor: true })
      const selector = ':scope > span'

      expect(wrapper.get(selector).text()).toBe('1')
      expect(wrapper.find(':scope > p').exists()).toBe(false)

      await wrapper.setProps({ count: 2 })

      expect(wrapper.findAll(selector).map(node => node.text())).toEqual([
        '1',
        '2'
      ])
      expect(wrapper.find(':scope > p').exists()).toBe(false)
      expect(wrapper.findAll('p + p').map(node => node.text())).toEqual(['2'])

      await wrapper.setProps({ count: 0 })

      expect(wrapper.findAll(selector)).toEqual([])

      await wrapper.setProps({ count: 1 })

      expect(wrapper.findAll(selector).map(node => node.text())).toEqual(['1'])
    })

    test('reads text from all component roots in order', () => {
      const wrapper = mount(Unexposed, { experimentalVapor: true })

      // Reading just the first root would omit the second sibling's text.
      expect(wrapper.text()).toBe('firstsecond')
    })
  })

  describe('Teleport', () => {
    test('finds Teleport content only inside the mount container', async () => {
      const wrapper = mount(Teleported, { experimentalVapor: true })

      // The paragraph exists in the body, outside this wrapper's container.
      expect(document.body.querySelector('.teleported')?.textContent).toBe(
        'teleported'
      )
      expect(wrapper.find('.teleported').exists()).toBe(false)
      await wrapper.setProps({ disabled: true })
      expect(wrapper.get('.teleported').text()).toBe('teleported')
    })

    test('reads Teleport text only while it is rendered in place', async () => {
      const wrapper = mount(Teleported, { experimentalVapor: true })

      // Disabling the Teleport moves the same text back into the container.
      expect(wrapper.text()).toBe('')
      await wrapper.setProps({ disabled: true })
      expect(wrapper.text()).toBe('teleported')
    })

    test('includes Teleport markup only while it is rendered in place', async () => {
      const wrapper = mount(Teleported, { experimentalVapor: true })

      // Check the paragraph, not the anchor comments Vue leaves in the container.
      const paragraph = '<p class="teleported">teleported</p>'
      expect(wrapper.html()).not.toContain('<p')
      await wrapper.setProps({ disabled: true })
      expect(wrapper.html()).toContain(paragraph)
    })

    test('removes content from the Teleport target on unmount', async () => {
      const wrapper = mount(Teleported, { experimentalVapor: true })
      await wrapper.setProps({ disabled: true })
      await wrapper.setProps({ disabled: false })

      // The paragraph is back in the body, so removing the mount container alone is not enough.
      expect(document.body.querySelector('.teleported')).not.toBeNull()
      wrapper.unmount()
      expect(document.body.querySelector('.teleported')).toBeNull()
    })
  })

  describe('conditional roots', () => {
    test('reports visibility as the conditional root appears', async () => {
      const wrapper = mount(ConditionalRoot, {
        experimentalVapor: true,
        props: { show: false }
      })

      // An anchor alone is not visible; the rendered button is.
      expect(wrapper.isVisible()).toBe(false)
      await wrapper.setProps({ show: true })
      expect(wrapper.isVisible()).toBe(true)
    })

    test('includes the inactive conditional root anchor in html()', () => {
      const wrapper = mount(ConditionalRoot, {
        experimentalVapor: true,
        props: { show: false }
      })

      // Vue leaves a comment where the button will be inserted.
      expect(wrapper.html()).toContain('<!--if-->')
    })

    test('uses the newly rendered button as the wrapper element', async () => {
      const wrapper = mount(ConditionalRoot, {
        experimentalVapor: true,
        props: { show: false }
      })

      expect(wrapper.find('button').exists()).toBe(false)
      await wrapper.setProps({ show: true })
      // The button, not its sibling anchor or their container, is the current root.
      expect(wrapper.element).toBe(wrapper.get('button').element)
    })

    test('triggers a click on the conditional root button', async () => {
      const onSelect = vi.fn()
      const wrapper = mount(ConditionalRoot, {
        experimentalVapor: true,
        props: { show: false, onSelect }
      })
      await wrapper.setProps({ show: true })

      // Trigger on the wrapper itself; only the button emits select on click.
      await wrapper.trigger('click')
      expect(onSelect).toHaveBeenCalledOnce()
    })
  })

  describe('unmount', () => {
    test('reports that the wrapper no longer exists after unmount', () => {
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        props: { name: 'Ada' }
      })

      // Unmount here so the test can observe the transition before auto-unmount.
      expect(wrapper.exists()).toBe(true)
      wrapper.unmount()
      expect(wrapper.exists()).toBe(false)
    })

    test('removes the mount container from attachTo on manual unmount', () => {
      const host = document.createElement('div')
      const wrapper = mount(Greeting, {
        experimentalVapor: true,
        attachTo: host,
        props: { name: 'Ada' }
      })

      // Emptying the component without removing its container would leave a child.
      expect(host.textContent).toBe('Hello, Ada!')
      wrapper.unmount()
      expect(host.childElementCount).toBe(0)
    })

    test('stops component effects on unmount', async () => {
      const signal = ref(0)
      const observe = vi.fn()
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Count', signal, observe }
      })

      // Only writes made while the component is mounted reach its effect.
      signal.value = 3
      await nextTick()
      wrapper.unmount()
      signal.value = 7
      await nextTick()
      expect(observe.mock.calls).toEqual([[0], [3]])
    })

    test('does not repeat manual cleanup during auto-unmount', ({
      onTestFinished
    }) => {
      const cleanup = vi.fn()
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Count', cleanup }
      })

      wrapper.unmount()
      expect(cleanup).toHaveBeenCalledOnce()
      // The suite's auto-unmount runs in afterEach, before onTestFinished.
      onTestFinished(() => {
        expect(cleanup).toHaveBeenCalledOnce()
      })
    })

    test('automatically unmounts an attached Vapor root', ({
      onTestFinished
    }) => {
      const host = document.createElement('div')
      const wrapper = mount(Unexposed, {
        experimentalVapor: true,
        attachTo: host
      })

      expect(host.textContent).toBe('firstsecond')
      // Leave the wrapper mounted so only the suite's auto-unmount can remove it.
      onTestFinished(() => {
        expect(wrapper.exists()).toBe(false)
        expect(host.childElementCount).toBe(0)
      })
    })

    test('still auto-unmounts a VDOM root after manual Vapor unmount', ({
      onTestFinished
    }) => {
      const vapor = mount(ExposedCounter, { experimentalVapor: true })
      const vdom = mount({ template: '<p>VDOM</p>' })

      // Unmounting one wrapper must not unregister the other from auto-unmount.
      vapor.unmount()
      expect(vdom.exists()).toBe(true)
      onTestFinished(() => {
        expect(vdom.exists()).toBe(false)
      })
    })
  })

  describe('unsupported options', () => {
    test('rejects rendering a client-compiled Vapor root to a string', () => {
      expect(() => renderToString(ExposedCounter)).toThrow(
        'renderToString requires a Vapor component compiled for SSR'
      )
    })

    test('rejects the DOM mounting opt-in for renderToString', () => {
      expect(() =>
        // @ts-expect-error The Vapor opt-in is for DOM mounting, not SSR.
        renderToString(ExposedCounter, { experimentalVapor: true })
      ).toThrow(
        'experimentalVapor is only supported for DOM mounting, not renderToString'
      )
    })

    test('rejects a data override at mount time', () => {
      expect(() =>
        mount(ExposedCounter, {
          experimentalVapor: true,
          // @ts-expect-error Vapor roots do not accept Options API data overrides.
          data: () => ({ count: 5 })
        })
      ).toThrow('does not support: data')
    })

    test.each([
      { option: 'mocks', global: { mocks: { $t: () => 'translated' } } },
      { option: 'mixins', global: { mixins: [{}] } },
      {
        option: 'renderStubDefaultSlot',
        global: { renderStubDefaultSlot: true }
      },
      // Function directives are supported; object directives are not.
      {
        option: 'directives',
        global: { directives: { Focus: { mounted() {} } } }
      }
    ])(
      'rejects explicit VDOM-only global.$option on a Vapor mount',
      ({ option, global }) => {
        expect(() =>
          // @ts-expect-error Exercise the runtime error a JavaScript caller would see.
          mount(ExposedCounter, { experimentalVapor: true, global })
        ).toThrow(`Vapor mounting does not support: global.${option}`)
      }
    )

    test('rejects VDOM object directive stubs in native Vapor mounts', () => {
      expect(() =>
        mount(ExposedCounter, {
          experimentalVapor: true,
          global: { stubs: { vFocus: { mounted() {} } } }
        })
      ).toThrow('does not support: global.stubs (object directives)')
    })
  })

  describe('component setValue', () => {
    test('emits default and named model updates from the mounted root', async () => {
      const onModelUpdate = vi.fn<(value: string) => void>()
      const onDayUpdate = vi.fn<(value: number) => void>()
      const wrapper = mount(ModelPicker, {
        experimentalVapor: true,
        props: {
          modelValue: 'initial',
          day: 1,
          'onUpdate:modelValue': onModelUpdate,
          'onUpdate:day': onDayUpdate
        }
      })

      const update = wrapper.setValue('selected')
      expectTypeOf(update).toEqualTypeOf<Promise<void>>()
      expect(update).toBeInstanceOf(Promise)
      await update
      expect(onModelUpdate.mock.calls).toEqual([['selected']])
      expect(onDayUpdate).not.toHaveBeenCalled()

      await wrapper.setValue(23, 'day')
      expect(onDayUpdate.mock.calls).toEqual([[23]])
      expect(onModelUpdate.mock.calls).toEqual([['selected']])
    })

    test('updates both models in the parent of a discovered child without a DOM input', async () => {
      const onModelUpdate = vi.fn<(value: string) => void>()
      const onDayUpdate = vi.fn<(value: number) => void>()
      const parent = mount(ModelPickerParent, {
        experimentalVapor: true,
        props: { onModelUpdate, onDayUpdate }
      })
      const picker = parent.getComponent(ModelPicker)
      const output = parent.get('output')
      expect(output.text()).toBe('initial:1')

      await picker.setValue('selected')
      expect(output.text()).toBe('selected:1')
      expect(onModelUpdate.mock.calls).toEqual([['selected']])
      expect(onDayUpdate).not.toHaveBeenCalled()

      await picker.setValue(23, 'day')
      expect(output.text()).toBe('selected:23')
      expect(onDayUpdate.mock.calls).toEqual([[23]])
      expect(onModelUpdate.mock.calls).toEqual([['selected']])
    })
  })

  describe('unsupported wrapper methods', () => {
    test('rejects ref selectors for findAllComponents', () => {
      const wrapper = mount(ExposedCounter, { experimentalVapor: true })

      expect(() => wrapper.findAllComponents({ ref: 'child' })).toThrow(
        'Ref selectors are not supported for findAllComponents'
      )
    })

    test('finds DOM refs on a native Vapor root', () => {
      const wrapper = mount(Counter, {
        experimentalVapor: true,
        props: { label: 'Count' }
      })

      expect(wrapper.find({ ref: 'button' }).element).toBe(
        wrapper.get('button').element
      )
      expect(wrapper.get({ ref: 'button' }).text()).toBe('Count:0')
      expect(wrapper.find({ ref: 'missing' }).exists()).toBe(false)
      expect(() => wrapper.get({ ref: 'missing' })).toThrow(
        'Unable to get ref missing within:'
      )
    })

    test('rejects setData on a mounted Vapor component', () => {
      const wrapper = mount(ExposedCounter, { experimentalVapor: true })

      // Exposing count on vm does not make it Options API data.
      expect(() => wrapper.setData({ count: 5 })).toThrow(
        'setData is not supported for Vapor'
      )
    })
  })

  describe('failed mount cleanup', () => {
    test('unmounts the Vapor app when a wrapper extension throws', () => {
      const { VaporWrapper } = config.plugins
      const originalPlugins = VaporWrapper.installedPlugins.slice()
      const host = document.createElement('div')
      const sibling = host.appendChild(document.createElement('p'))
      const cleanup = vi.fn<() => void>()
      const error = new Error('wrapper extension failed')
      let app: App | undefined

      try {
        VaporWrapper.install(() => {
          throw error
        })
        expect(() =>
          mount(Greeting, {
            experimentalVapor: true,
            attachTo: host,
            props: { name: 'Ada' },
            global: {
              plugins: [
                instance => {
                  app = instance
                  app.onUnmount(cleanup)
                }
              ]
            }
          })
        ).toThrow(error)

        expect(cleanup).toHaveBeenCalledOnce()
        expect(Array.from(host.children)).toEqual([sibling])
      } finally {
        VaporWrapper.installedPlugins = originalPlugins
        if (!cleanup.mock.calls.length) app?.unmount()
      }
    })

    test('removes the attached container when setup reports an error', () => {
      const host = document.createElement('div')
      // Counter calls observe from its first setup effect.
      const observe = () => {
        throw new Error('setup failed')
      }

      expect(() =>
        mount(Counter, {
          experimentalVapor: true,
          attachTo: host,
          props: { label: 'Count', observe }
        })
      ).toThrow('setup failed')
      expect(host.childElementCount).toBe(0)
    })

    test('preserves existing host children when the Vapor renderer throws', () => {
      const host = document.createElement('div')
      const sibling = host.appendChild(document.createElement('p'))
      const component = {
        __vapor: true,
        // A non-async setup returning a Promise reaches the renderer rather than the async setup guard.
        setup: () => Promise.resolve(document.createElement('span'))
      }

      expect(() =>
        mount(component, { experimentalVapor: true, attachTo: host })
      ).toThrow(Error)
      expect(host.childElementCount).toBe(1)
      expect(host.firstElementChild).toBe(sibling)
    })
  })
})
