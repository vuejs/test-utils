import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FunctionalComponent, SetupContext } from 'vue'
import {
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeUnmount,
  setDevtoolsHook
} from 'vue'
import EmitsEventSFC from './components/EmitsEventSFC.vue'
import EmitsEventScriptSetup from './components/EmitsEventScriptSetup.vue'

import { mount, shallowMount } from '../src'

describe('emitted', () => {
  it('captures events emitted via this.$emit', async () => {
    const Component = defineComponent({
      render() {
        return h('div', [
          h('button', { onClick: () => this.$emit('hello', 'foo', 'bar') })
        ])
      }
    })
    const wrapper = mount(Component)
    expect(wrapper.emitted()).toEqual({})
    expect(wrapper.emitted().hello).toEqual(undefined)

    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted().hello![0]).toEqual(['foo', 'bar'])

    wrapper.find('button').trigger('click')
    expect(wrapper.emitted().hello![1]).toEqual(['foo', 'bar'])
  })

  it('captures events emitted via ctx.emit', () => {
    const Component = defineComponent({
      name: 'ContextEmit',

      setup(props, ctx) {
        return () =>
          h('div', [
            h('button', { onClick: () => ctx.emit('hello', 'foo', 'bar') })
          ])
      }
    })
    const wrapper = mount(Component)
    expect(wrapper.emitted()).toEqual({})
    expect(wrapper.emitted().hello).toEqual(undefined)

    wrapper.find('button').trigger('click')
    expect(wrapper.emitted().hello![0]).toEqual(['foo', 'bar'])

    wrapper.find('button').trigger('click')
    expect(wrapper.emitted().hello![1]).toEqual(['foo', 'bar'])
  })

  it('captures events emitted via destructured emit', () => {
    const Component = defineComponent({
      name: 'ContextEmit',

      setup(props, { emit }) {
        return () =>
          h('div', [
            h('button', { onClick: () => emit('hello', 'foo', 'bar') })
          ])
      }
    })
    const wrapper = mount(Component)
    expect(wrapper.emitted()).toEqual({})
    expect(wrapper.emitted().hello).toEqual(undefined)

    wrapper.find('button').trigger('click')
    expect(wrapper.emitted().hello![0]).toEqual(['foo', 'bar'])

    wrapper.find('button').trigger('click')
    expect(wrapper.emitted().hello![1]).toEqual(['foo', 'bar'])
  })

  it('should propagate child native events', async () => {
    const Child = defineComponent({
      name: 'Button',
      setup(props) {
        return () => h('div', [h('input')])
      }
    })

    const Parent = defineComponent({
      name: 'Parent',
      setup() {
        return () =>
          h('div', [
            h(Child, {
              onClick: (event: Event) => event.stopPropagation()
            })
          ])
      }
    })

    const GrandParent: FunctionalComponent<{ level: number }> = (
      props,
      ctx
    ) => {
      return h(`h${props.level}`, [h(Parent)])
    }

    const wrapper = mount(GrandParent)
    const parentWrapper = wrapper.findComponent(Parent)
    const childWrapper = wrapper.findComponent(Child)
    const input = wrapper.find('input')

    expect(wrapper.emitted()).toEqual({})
    expect(parentWrapper.emitted()).toEqual({})
    expect(childWrapper.emitted()).toEqual({})

    await input.trigger('click')

    // Propagation should stop at Parent
    expect(childWrapper.emitted().click).toHaveLength(1)
    expect(parentWrapper.emitted().click).toEqual(undefined)
    expect(wrapper.emitted().click).toEqual(undefined)

    input.setValue('hey')

    expect(childWrapper.emitted().input).toHaveLength(1)
    expect(parentWrapper.emitted().input).toHaveLength(1)
    expect(wrapper.emitted().input).toHaveLength(1)
  })

  it('records each native event once across repeated component lookups', async () => {
    const Item = defineComponent({ render: () => h('button', 'click') })
    const root = mount({ render: () => h('div', [h(Item)]) })
    // Exercise three lookup paths for the same mounted instance before dispatching a click.
    const child = root.getComponent(Item)
    const found = root.findComponent(Item)
    const [listed] = root.findAllComponents(Item)

    await child.trigger('click')

    expect(child.emitted('click')).toHaveLength(1)
    expect(found.emitted('click')).toEqual(child.emitted('click'))
    expect(listed!.emitted('click')).toEqual(child.emitted('click'))

    // A second dispatch must still count, even when triggered through a different wrapper.
    await found.trigger('click')
    expect(child.emitted('click')).toHaveLength(2)
    root.unmount()
  })

  it('records once per instance when repeated lookups share a DOM root', () => {
    const Item = defineComponent({ render: () => h('button') })
    const root = mount({ render: () => h(Item) })
    const child = root.getComponent(Item)
    root.getComponent(Item)
    const button = child.element as HTMLButtonElement

    expect(root.element).toBe(button)
    button.click()
    expect(root.emitted('click')).toHaveLength(1)
    expect(child.emitted('click')).toHaveLength(1)

    root.unmount()
    button.click()
    expect(root.emitted('click')).toBeUndefined()
    expect(child.emitted('click')).toBeUndefined()
  })

  it.each(['root', 'child'])(
    'removes native listeners when a %s unmount hook throws',
    target => {
      const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const fail = () => {
        throw new Error('teardown failed')
      }
      const Item = defineComponent({
        beforeUnmount: target === 'child' ? fail : undefined,
        render: () => h('button')
      })
      const root = mount({
        beforeUnmount: target === 'root' ? fail : undefined,
        render: () => h('div', [h(Item)])
      })
      const child = root.getComponent(Item)
      const button = child.element as HTMLButtonElement
      const element = root.element as HTMLElement
      try {
        expect(() => root.unmount()).toThrow('teardown failed')
        expect(root.emitted('click')).toBeUndefined()
        expect(child.emitted('click')).toBeUndefined()
        // Neither instance has recorded an event before teardown.
        button.click()
        element.click()
        expect(root.emitted('click')).toBeUndefined()
        expect(child.emitted('click')).toBeUndefined()
      } finally {
        warning.mockRestore()
      }
    }
  )

  it('stops recording native events when a child is removed', async () => {
    const Item = defineComponent({ render: () => h('button', 'click') })
    const root = mount(
      defineComponent({
        props: { show: { type: Boolean, default: true } },
        render() {
          return h('div', this.show ? [h(Item)] : [])
        }
      })
    )
    const child = root.getComponent(Item)
    const button = child.element as HTMLButtonElement
    await child.trigger('click')

    await root.setProps({ show: false })
    // A retained DOM node can dispatch events even after Vue removes it.
    // Its old history should remain until app unmount, but must not grow.
    button.click()
    expect(child.emitted('click')).toHaveLength(1)

    await root.setProps({ show: true })
    const replacement = root.getComponent(Item)
    await replacement.trigger('click')
    expect(replacement.emitted('click')).toHaveLength(1)

    const replacementButton = replacement.element as HTMLButtonElement
    root.unmount()
    // Dispatch after unmount to check that the listener cannot recreate the cleared history.
    replacementButton.click()
    expect(child.emitted('click')).toBeUndefined()
    expect(replacement.emitted('click')).toBeUndefined()
  })

  it('records native events on a replacement root found by a new lookup', async () => {
    const Item = defineComponent({
      props: { tag: { type: String, default: 'button' } },
      render() {
        return h(this.tag, 'click')
      }
    })
    const wrapper = mount(Item)
    const oldButton = wrapper.element as HTMLButtonElement
    await wrapper.trigger('click')

    // Changing the tag replaces the DOM root without remounting the component.
    // The next lookup should listen to the new root and stop listening to the old one.
    await wrapper.setProps({ tag: 'div' })
    const found = wrapper.getComponent(Item)
    oldButton.click()
    expect(found.emitted('click')).toHaveLength(1)

    await found.trigger('click')
    expect(wrapper.emitted('click')).toHaveLength(2)
    wrapper.unmount()
  })

  it('should not propagate child custom events', () => {
    const Child = defineComponent({
      name: 'Child',
      emits: {
        hi: (foo: 'foo', bar: 'bar') => true
      },
      setup(props, { emit }) {
        return () =>
          h('div', [h('button', { onClick: () => emit('hi', 'foo', 'bar') })])
      }
    })

    const Parent = defineComponent({
      name: 'Parent',
      emits: ['hello'],
      setup(props, { emit }) {
        return () =>
          h(Child, {
            onHi: (...events: unknown[]) => emit('hello', ...events)
          })
      }
    })
    const wrapper = mount(Parent)
    const childWrapper = wrapper.findComponent(Child)

    expect(wrapper.emitted()).toEqual({})
    expect(childWrapper.emitted()).toEqual({})

    wrapper.find('button').trigger('click')

    // Parent should emit custom event 'hello' but not 'hi'
    expect(wrapper.emitted().hello![0]).toEqual(['foo', 'bar'])
    expect(wrapper.emitted().hi).toEqual(undefined)
    // Child should emit custom event 'hi'
    expect(childWrapper.emitted().hi![0]).toEqual(['foo', 'bar'])

    // Additional events should accumulate in the same format
    wrapper.find('button').trigger('click')
    expect(wrapper.emitted().hello![1]).toEqual(['foo', 'bar'])
    expect(wrapper.emitted().hi).toEqual(undefined)
    expect(childWrapper.emitted().hi![1]).toEqual(['foo', 'bar'])
  })

  it('should not propagate native events defined in emits', () => {
    const HiButton = defineComponent({
      name: 'HiButton',
      emits: ['hi', 'click'],
      setup(props, { emit }) {
        return () =>
          h('div', [h('button', { onClick: () => emit('hi', 'foo', 'bar') })])
      }
    })

    const wrapper = mount(HiButton)

    expect(wrapper.emitted()).toEqual({})

    wrapper.find('button').trigger('click')

    expect(wrapper.emitted().hi![0]).toEqual(['foo', 'bar'])
    expect(wrapper.emitted().click).toEqual(undefined)
  })

  it('should allow passing the name of an event', () => {
    const Component = defineComponent({
      name: 'ContextEmit',

      setup(props, ctx) {
        return () =>
          h('div', [
            h('button', { onClick: () => ctx.emit('hello', 'foo', 'bar') })
          ])
      }
    })
    const wrapper = mount(Component)

    // test what happens if you pass a none existent event
    expect(wrapper.emitted('hello')).toEqual(undefined)

    wrapper.find('button').trigger('click')
    expect((wrapper.emitted('hello') as unknown[])[0]).toEqual(['foo', 'bar'])

    wrapper.find('button').trigger('click')
    expect((wrapper.emitted('hello') as unknown[])[1]).toEqual(['foo', 'bar'])

    expect(wrapper.emitted('hello')).toHaveLength(2)
  })

  it('captures events emitted by functional components', () => {
    const Component: FunctionalComponent<
      { bar: string; level: number },
      { hello: (foo: string, bar: string) => void }
    > = (props, ctx) => {
      return h(`h${props.level}`, {
        onClick: () => ctx.emit('hello', 'foo', props.bar)
      })
    }

    const wrapper = mount(Component, {
      props: {
        bar: 'bar',
        level: 1
      }
    })

    wrapper.find('h1').trigger('click')
    expect(wrapper.emitted('hello')).toHaveLength(1)
    expect((wrapper.emitted('hello') as unknown[])[0]).toEqual(['foo', 'bar'])
  })

  it('captures an event emitted in setup', () => {
    const Comp = {
      setup(_: Record<string, any>, { emit }: { emit: SetupContext['emit'] }) {
        emit('foo')
      },
      template: '<div/>'
    }
    const wrapper = mount(Comp)
    expect(wrapper.emitted().foo).toBeTruthy()
  })

  it('captures composition event', async () => {
    const useCommonBindings = () => {
      const onCompositionStart = (evt: CompositionEvent) => {
        const instance = getCurrentInstance()!
        instance.emit('compositionStart', evt)
      }
      return { onCompositionStart }
    }
    const IxInput = defineComponent({
      setup() {
        return useCommonBindings()
      },
      template: `<input @compositionstart="(evt) => $emit('compositionStart', evt)" />`
    })

    const wrapper = mount({
      components: { IxInput },
      template: `<ix-input />`
    })

    await wrapper.find('input').trigger('compositionstart')

    expect(wrapper.emitted().compositionstart).not.toBe(undefined)
  })

  it('https://github.com/vuejs/test-utils/issues/436', async () => {
    const Foo = defineComponent({
      name: 'Foo',
      emits: ['foo'],
      setup(_, ctx) {
        return () =>
          h(
            'div',
            {
              onClick: () => {
                ctx.emit('foo', 'bar')
              }
            },
            'hello world'
          )
      }
    })

    const wrapper = mount(Foo)
    await wrapper.trigger('click')
    expect(wrapper.emitted('foo')).toHaveLength(1)
  })

  it('does not capture native events on component which render non-element root', async () => {
    const Foo = defineComponent({ template: 'plain-string' })
    const wrapper = mount(Foo)
    await wrapper.trigger('click')
    expect(wrapper.emitted('click')).toBeUndefined()
  })

  it('does not capture native events on component with multiple root element nodes', async () => {
    const Foo = defineComponent({ template: '<div>1</div><div>2</div>' })
    const wrapper = mount(Foo)
    await wrapper.find('div').trigger('click')
    expect(wrapper.emitted('click')).toBeUndefined()
  })

  it('capture native events on components which render multiple root nodes with only single element', async () => {
    const Foo = defineComponent({
      template: '<div>1</div><!-- comment node -->'
    })
    const wrapper = mount(Foo)
    await wrapper.find('div').trigger('click')
    expect(wrapper.emitted('click')).toHaveLength(1)
  })

  it('captures emitted events in SFC', async () => {
    const wrapper = mount(EmitsEventSFC)
    await wrapper.trigger('click')

    expect(wrapper.emitted().click).toHaveLength(1)
    expect(wrapper.emitted().bar).toHaveLength(2)
    expect(wrapper.emitted().bar![0]).toEqual(['mounted'])
    expect(wrapper.emitted().bar![1]).toEqual(['click'])
  })

  it('captures emitted events in script setup', async () => {
    const wrapper = mount(EmitsEventScriptSetup)
    await wrapper.trigger('click')

    expect(wrapper.emitted().click).toHaveLength(1)
    expect(wrapper.emitted().bar).toHaveLength(2)
    expect(wrapper.emitted().bar![0]).toEqual(['mounted'])
    expect(wrapper.emitted().bar![1]).toEqual(['click'])
  })

  it('does not clear all emitted event history on mount/unmount', async () => {
    const Foo = defineComponent({
      name: 'Foo',
      emits: ['foo'],
      setup(_, ctx) {
        return () =>
          h(
            'div',
            {
              onClick: () => {
                ctx.emit('foo', 'bar')
              }
            },
            'hello world'
          )
      }
    })

    const wrapper1 = mount(Foo)
    await wrapper1.trigger('click')
    expect(wrapper1.emitted('foo')).toHaveLength(1)

    const wrapper2 = mount(Foo)
    await wrapper2.trigger('click')
    expect(wrapper2.emitted('foo')).toHaveLength(1)
    expect(wrapper1.emitted('foo')).toHaveLength(1) // ensuring that subsequent mount does not clear event history for other wrappers

    wrapper1.unmount()
    wrapper2.unmount()
  })

  it('clears emitted event history of child components on unmount', async () => {
    const Child = defineComponent({
      name: 'Child',
      emits: ['foo'],
      setup(_, { emit }) {
        emit('foo', 'bar')
        return () => h('div', 'child')
      }
    })
    const Parent = defineComponent({
      name: 'Parent',
      render: () => h(Child)
    })

    const wrapper = mount(Parent)
    const child = wrapper.findComponent(Child)
    expect(child.emitted('foo')).toHaveLength(1)

    wrapper.unmount()

    // the child's history must be removed too, not only the root's
    expect(child.emitted('foo')).toBeUndefined()
  })

  it('clears history of a child removed before the root is unmounted', async () => {
    const Child = defineComponent({
      name: 'Child',
      emits: ['foo'],
      setup(_, { emit }) {
        emit('foo', 'bar')
        return () => h('div', 'child')
      }
    })
    const Parent = defineComponent({
      name: 'Parent',
      props: { show: { type: Boolean, default: true } },
      setup(props) {
        return () => (props.show ? h(Child) : h('div', 'empty'))
      }
    })

    const wrapper = mount(Parent)
    const child = wrapper.findComponent(Child)
    expect(child.emitted('foo')).toHaveLength(1)

    // remove the child before the root unmounts (v-if style). Its uid is now unreachable from the root's render tree, but its history is still stored.
    await wrapper.setProps({ show: false })
    expect(wrapper.findComponent(Child).exists()).toBe(false)
    expect(child.emitted('foo')).toHaveLength(1)

    wrapper.unmount()

    expect(child.emitted('foo')).toBeUndefined()
  })

  it('clears events emitted during unmount', async () => {
    const Component = defineComponent({
      emits: ['leave'],
      setup(_, { emit }) {
        onBeforeUnmount(() => emit('leave', 'bye'))
        return () => h('div', 'hello')
      }
    })

    const wrapper = mount(Component)
    wrapper.unmount()

    expect(wrapper.emitted('leave')).toBeUndefined()
    expect(wrapper.emitted()).toEqual({})
  })

  it('clears events emitted by child components during unmount', async () => {
    const Child = defineComponent({
      name: 'Child',
      emits: ['leave'],
      setup(_, { emit }) {
        onBeforeUnmount(() => emit('leave', 'bye'))
        return () => h('div', 'child')
      }
    })
    const Parent = defineComponent({
      name: 'Parent',
      render: () => h(Child)
    })

    const wrapper = mount(Parent)
    const child = wrapper.findComponent(Child)

    wrapper.unmount()

    expect(child.emitted('leave')).toBeUndefined()
  })

  describe('with a devtools hook', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    const Emitter = defineComponent({
      emits: ['hello'],
      render: () => h('div')
    })
    const createHook = () => ({
      emit: vi.fn<(event: string, ...payload: unknown[]) => void>(),
      cleanupBuffer: () => false
    })

    it('captures an event once after several mounts', () => {
      const hook = createHook()
      vi.stubGlobal('__VUE_DEVTOOLS_GLOBAL_HOOK__', hook)
      // what Vue does when the renderer is created with the hook present
      setDevtoolsHook(hook as any, {})

      mount(Emitter)
      mount(Emitter)
      const wrapper = mount(Emitter)
      wrapper.vm.$emit('hello', 'world')

      expect(wrapper.emitted('hello')).toEqual([['world']])
      wrapper.unmount()
      // the devtools hook still receives every event
      const events = hook.emit.mock.calls.map(([event]) => event)
      expect(events.filter(e => e === 'component:emit')).toHaveLength(1)
      expect(events).toContain('component:removed')
    })

    it('captures events when the hook is replaced', () => {
      // Vue keeps the hook it got when the renderer was created
      const first = createHook()
      vi.stubGlobal('__VUE_DEVTOOLS_GLOBAL_HOOK__', first)
      setDevtoolsHook(first as any, {})
      const second = createHook()
      vi.stubGlobal('__VUE_DEVTOOLS_GLOBAL_HOOK__', second)

      const wrapper = mount(Emitter)
      wrapper.vm.$emit('hello', 'world')

      expect(wrapper.emitted('hello')).toEqual([['world']])
      expect(second.emit).toHaveBeenCalledWith(
        'component:emit',
        expect.anything(),
        wrapper.vm.$,
        'hello',
        ['world']
      )
    })

    it('forwards events like Vue to partial hooks', () => {
      const hook = { emit: vi.fn<(event: string) => void>() }
      vi.stubGlobal('__VUE_DEVTOOLS_GLOBAL_HOOK__', hook)
      mount(Emitter).unmount()
      // Vue does not emit `component:removed` without cleanupBuffer
      const events = hook.emit.mock.calls.map(([event]) => event)
      expect(events).toContain('component:added')
      expect(events).not.toContain('component:removed')

      vi.stubGlobal('__VUE_DEVTOOLS_GLOBAL_HOOK__', {})
      const wrapper = mount(Emitter)
      wrapper.vm.$emit('hello', 'world')

      expect(wrapper.emitted('hello')).toEqual([['world']])
    })
  })
})

describe('emit', () => {
  const Child = defineComponent({
    name: 'Child',
    emits: ['ready'],
    template: '<div>child</div>'
  })

  it('emits a custom event from a child found with findComponent', async () => {
    const onReady = vi.fn<(api: unknown, extra: unknown) => void>()
    const Parent = defineComponent({
      components: { Child },
      data: () => ({ api: null as unknown }),
      methods: {
        handleReady(api: unknown, extra: unknown) {
          onReady(api, extra)
          this.api = api
        }
      },
      template: '<Child @ready="handleReady" /><span>{{ api }}</span>'
    })
    const wrapper = mount(Parent)
    const child = wrapper.findComponent(Child)

    await child.emit('ready', 'grid-api', 2)

    expect(onReady).toHaveBeenCalledWith('grid-api', 2)
    expect(child.emitted('ready')).toEqual([['grid-api', 2]])
    // the returned promise waits for the parent to re-render
    expect(wrapper.find('span').text()).toBe('grid-api')
  })

  it('emits from a child stubbed by shallowMount', async () => {
    const Parent = defineComponent({
      components: { Child },
      data: () => ({ isReady: false }),
      template: '<Child @ready="isReady = true" /><p v-if="isReady">ready</p>'
    })
    const wrapper = shallowMount(Parent)

    await wrapper.findComponent(Child).emit('ready')

    expect(wrapper.find('p').exists()).toBe(true)
  })

  it('emits from a <script setup> component', async () => {
    const onBar = vi.fn<(value: string) => void>()
    const wrapper = mount(EmitsEventScriptSetup, {
      props: { onBar }
    })

    await wrapper.emit('bar', 'manual')

    expect(onBar).toHaveBeenLastCalledWith('manual')
    expect(wrapper.emitted('bar')).toEqual([['mounted'], ['manual']])
  })

  it('emits from a mounted functional component', async () => {
    const onChange = vi.fn<(value: number) => void>()
    const Functional: FunctionalComponent = () => h('div')
    const wrapper = mount(Functional, { props: { onChange } })

    await wrapper.emit('change', 1)

    expect(onChange).toHaveBeenCalledWith(1)
    expect(wrapper.emitted('change')).toEqual([[1]])
  })

  it('does nothing once the component is unmounted', async () => {
    const onReady = vi.fn<() => void>()
    const wrapper = mount(Child, { props: { onReady } })
    wrapper.unmount()

    await wrapper.emit('ready')

    expect(onReady).not.toHaveBeenCalled()
    expect(wrapper.emitted('ready')).toBeUndefined()
  })
})
