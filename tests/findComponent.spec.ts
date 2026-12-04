import { describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { DOMWrapper, mount } from '../src'
import { DOMWrapper, config, mount } from '../src'
import Hello from './components/Hello.vue'
import ComponentWithoutName from './components/ComponentWithoutName.vue'
import ScriptSetupWithChildren from './components/ScriptSetupWithChildren.vue'
import ScriptSetupWithSlottedChild from './components/ScriptSetupWithSlottedChild.vue'

const compC = defineComponent({
  name: 'ComponentC',
  template: '<div class="C">C</div>'
})

const compD = defineComponent({
  name: 'ComponentD',
  template: '<comp-c class="c-as-root-on-d" />',
  components: { compC }
})

const compB = defineComponent({
  name: 'component-b',
  template: `
    <div class="B">
      TextBefore
      <comp-c />
      TextAfter
      <comp-c />
      <comp-d id="compD" />
    </div>`,
  components: { compC, compD }
})

const compA = defineComponent({
  name: 'A',
  template: `
    <div class="A">
      <comp-b />
      <hello ref="hello" />
      <div class="domElement" />
    </div>`,
  components: { compB, Hello }
})

describe('findComponent', () => {
  it('does not find plain dom elements', () => {
    const wrapper = mount(compA)
    expect(wrapper.findComponent('.domElement').exists()).toBeFalsy()
  })

  it('finds component by ref', () => {
    const wrapper = mount(compA)
    // find by ref
    expect(wrapper.findComponent({ ref: 'hello' }).exists()).toBe(true)
  })

  it('does not find plain dom element by ref', () => {
    const ComponentWithRefOnDomElement = defineComponent({
      template: '<div ref="hello">Hello!</div>'
    })
    const wrapper = mount(ComponentWithRefOnDomElement)

    expect(wrapper.findComponent({ ref: 'hello' }).exists()).toBe(false)
  })

  it('does not find svg element by ref', () => {
    const ComponentWithRefOnSvgElement = defineComponent({
      template: '<svg ref="hello"><circle /></svg>'
    })
    const wrapper = mount(ComponentWithRefOnSvgElement)

    expect(wrapper.findComponent({ ref: 'hello' }).exists()).toBe(false)
  })

  it('finds component by dom selector', () => {
    const wrapper = mount(compA)
    // find by DOM selector
    expect(wrapper.findComponent<typeof compC>('.C').vm).toHaveProperty(
      '$options.name',
      'ComponentC'
    )
  })

  it('does allows using complicated DOM selector query', () => {
    const wrapper = mount(compA)
    expect(wrapper.findComponent<typeof compC>('.B > .C').vm).toHaveProperty(
      '$options.name',
      'ComponentC'
    )
  })

  it('finds component by name', () => {
    const wrapper = mount(compA)
    expect(wrapper.findComponent({ name: 'Hello' }).text()).toBe('Hello world')
    expect(wrapper.findComponent({ name: 'ComponentB' }).exists()).toBeTruthy()
    expect(wrapper.findComponent({ name: 'component-c' }).exists()).toBeTruthy()
  })

  it('finds component within script setup by name', () => {
    const wrapper = mount(ScriptSetupWithChildren)
    expect(wrapper.findComponent({ name: 'Hello' }).text()).toBe('Hello world')
    expect(
      wrapper.findComponent({ name: 'ComponentWithInput' }).exists()
    ).toBeTruthy()
    expect(
      wrapper.findComponent({ name: 'component-with-input' }).exists()
    ).toBeTruthy()
  })

  it('finds component within script setup without name', () => {
    const wrapper = mount(ScriptSetupWithChildren)
    expect(wrapper.findComponent({ name: 'ScriptSetup' }).exists()).toBeTruthy()
    expect(
      wrapper.findComponent({ name: 'ComponentWithoutName' }).exists()
    ).toBeTruthy()
    expect(
      wrapper.findComponent({ name: 'component-without-name' }).exists()
    ).toBeTruthy()
  })

  it('sees setup state component alias changes after mount', async () => {
    const First = defineComponent({
      render: () => h('div', 'first')
    })
    const Second = defineComponent({
      render: () => h('div', 'second')
    })

    const Parent = defineComponent({
      setup() {
        return { Active: First, tick: ref(0) }
      },
      render() {
        return h('div', [String((this as any).tick), h((this as any).Active)])
      }
    })

    const wrapper = mount(Parent)
    expect(wrapper.findComponent({ name: 'Active' }).text()).toBe('first')

    ;(wrapper.vm.$ as any).setupState.Active = Second
    ;(wrapper.vm as any).tick++
    await nextTick()

    expect(wrapper.findComponent({ name: 'Active' }).text()).toBe('second')
  })

  it('finds root component', async () => {
    const Comp = defineComponent({
      name: 'C',
      template: `
        <input v-model="msg" />
        {{ msg }}
      `,
      data() {
        return { msg: 'foo' }
      }
    })
    const wrapper = mount(Comp)
    expect(wrapper.findComponent(Comp).exists()).toBe(true)
    await wrapper.find('input').setValue('bar')
    expect(wrapper.html()).toContain('bar')
  })

  it('finds the matched instance when a component renders another as its root', () => {
    const Child = defineComponent({
      name: 'Child',
      props: { label: String },
      render: () => h('div')
    })
    const Parent = defineComponent({
      name: 'Parent',
      props: { label: String },
      render: () => h(Child, { label: 'child' })
    })
    const wrapper = mount(Parent, { props: { label: 'parent' } })

    expect(wrapper.findComponent(Parent).props('label')).toBe('parent')
    expect(wrapper.findComponent({ name: 'Parent' }).props('label')).toBe(
      'parent'
    )
    expect(wrapper.findComponent(Child).props('label')).toBe('child')
    expect(wrapper.findComponent({ name: 'Child' }).props('label')).toBe(
      'child'
    )
  })

  describe('a component wrapping another one with the same name', () => {
    const LibButton = defineComponent({
      name: 'Button',
      props: { unstyled: Boolean },
      render: () => h('button')
    })
    // like a Button.vue using <script setup>, named after its file
    const AppButton = defineComponent({
      __name: 'Button',
      setup: () => () => h(LibButton, { unstyled: true })
    })

    it('finds the wrapped component rendered at the root', () => {
      const wrapper = mount(AppButton)

      expect(wrapper.findComponent(LibButton).props('unstyled')).toBe(true)
      expect(wrapper.getComponent(LibButton).props('unstyled')).toBe(true)
      expect(wrapper.findComponent({ name: 'Button' }).vm).toBe(wrapper.vm)
    })

    it('finds the wrapped component rendered deeper', () => {
      const wrapper = mount(() => h('div', [h(AppButton)]))

      expect(wrapper.findComponent(LibButton).props('unstyled')).toBe(true)
      expect(
        wrapper
          .findComponent(AppButton)
          .findComponent(LibButton)
          .props('unstyled')
      ).toBe(true)
    })

    it('finds the stub of the wrapped component', () => {
      const wrapper = mount(AppButton, { shallow: true })

      expect(wrapper.findComponent(LibButton).vm).not.toBe(wrapper.vm)
    })

    it('only wraps the component it returns', () => {
      const wrapper = mount(() => h('div', [h(AppButton), h(AppButton)]))
      const wrapped: unknown[] = []
      config.plugins.VueWrapper.install(found => {
        wrapped.push(found.vm)
        return {}
      })

      try {
        const found = wrapper.findComponent(LibButton)
        expect(wrapped).toEqual([found.vm])
      } finally {
        config.plugins.VueWrapper.reset()
      }
    })
  })

  it('finds root component when recursion is used', async () => {
    const Comp = defineComponent({
      props: ['depth'],
      name: 'Comp',
      template: `
        <Comp :depth="depth + 1" v-if="depth < 2" />
        Depth {{ depth }}
      `
    })
    const wrapper = mount(Comp, { props: { depth: 0 } })
    expect(wrapper.findComponent(Comp).props('depth')).toBe(0)
  })

  it('finds root component without name', async () => {
    const Comp = defineComponent({
      template: `
        <input v-model="msg" />
        {{ msg }}
      `,
      data() {
        return { msg: 'foo' }
      }
    })
    const wrapper = mount(Comp)
    expect(wrapper.findComponent(Comp).exists()).toBe(true)
    await wrapper.find('input').setValue('bar')
    expect(wrapper.html()).toContain('bar')
  })

  it('finds component without a name by using its object definition', () => {
    const Component = {
      template: '<div><component-without-name/></div>',
      components: {
        ComponentWithoutName
      }
    }
    const wrapper = mount(Component)
    expect(wrapper.findComponent(ComponentWithoutName).exists()).toBe(true)
  })

  it('finds a component by its definition with shallow', () => {
    const Component = {
      template: '<div><other-name /></div>',
      components: {
        OtherName: Hello
      }
    }
    const wrapper = mount(Component, { shallow: true })
    expect(wrapper.findComponent(Hello).exists()).toBe(true)
  })

  it('finds a component by its definition when using stub without name', () => {
    const StubWithoutName = {
      template: '<div>stub-without-name</div>'
    }

    const Component = {
      template: '<div><other-name /></div>',
      components: {
        OtherName: Hello
      }
    }

    const wrapper = mount(Component, {
      global: { stubs: { Hello: StubWithoutName } }
    })
    expect(wrapper.findComponent(Hello).exists()).toBe(true)
  })

  it('finds a component by its definition when stub is reused', () => {
    const reusedStub = { template: '<div>universal stub</div>' }

    const wrapper = mount(compA, {
      global: {
        stubs: {
          Hello: reusedStub,
          compB: reusedStub
        }
      }
    })

    expect(wrapper.findComponent(Hello).exists()).toBe(true)
    expect(wrapper.findAllComponents(Hello)).toHaveLength(1)
    expect(wrapper.findComponent(compB).exists()).toBe(true)
    expect(wrapper.findAllComponents(compB)).toHaveLength(1)
  })

  it('finds a component by its stub', () => {
    const HelloStub = defineComponent({ template: '<div>universal stub</div>' })

    const wrapper = mount(compA, {
      global: {
        stubs: {
          Hello: HelloStub
        }
      }
    })

    expect(wrapper.findComponent(HelloStub).exists()).toBe(true)
  })

  it('finds a component without a name by its locally assigned name', () => {
    const Component = {
      template: '<div><component-without-name/></div>',
      components: {
        ComponentWithoutName
      }
    }
    const wrapper = mount(Component)
    expect(
      wrapper.findComponent({ name: 'ComponentWithoutName' }).exists()
    ).toBe(true)
  })

  it('finds a component without a name by its locally assigned name in a slot', () => {
    const Item = { render: () => h('li', 'item') }
    const List = defineComponent({
      render() {
        return h('ul', [this.$slots.default?.(), this.$slots.footer?.()])
      }
    })
    const Component = {
      template: `
        <List><Item class="default" /></List>
        <List><template #footer><Item class="footer" /></template></List>
        <transition><Item class="transition" /></transition>
      `,
      components: { Item, List }
    }
    const wrapper = mount(Component)
    expect(
      wrapper.findAllComponents({ name: 'Item' }).map(w => w.classes())
    ).toEqual([['default'], ['footer'], ['transition']])
  })

  it('finds a component without a name by its script setup import in a slot', () => {
    const wrapper = mount(ScriptSetupWithSlottedChild)
    expect(wrapper.findComponent({ name: 'TemplateOnly' }).exists()).toBe(true)
  })

  it('finds a component without a name registered by the mounted component in a slot from mounting options', () => {
    const Item = { render: () => h('li', 'item') }
    const List = defineComponent({
      components: { Item },
      render() {
        return h('ul', this.$slots.default?.())
      }
    })
    const wrapper = mount(List, { slots: { default: () => h(Item) } })
    expect(wrapper.findComponent({ name: 'Item' }).exists()).toBe(true)
  })

  it('finds component by imported SFC file', () => {
    const wrapper = mount(compA)
    expect(wrapper.findComponent(Hello).text()).toBe('Hello world')
    expect(wrapper.findComponent(compC).text()).toBe('C')
  })

  it('finds component in a Suspense', async () => {
    const AsyncComponent = defineComponent({
      template: '{{ result }}',
      async setup() {
        return { result: 'Hello world' }
      }
    })
    const SuspenseComponent = defineComponent({
      template: `<Suspense>
        <template #default><AsyncComponent/></template>
        <template #fallback><CompC/></template>
      </Suspense>`,
      components: {
        AsyncComponent,
        CompC: compC
      }
    })
    const wrapper = mount(SuspenseComponent)
    expect(wrapper.html()).toContain('<div class="C">C</div>')
    expect(wrapper.findComponent(compC).exists()).toBe(true)
    expect(wrapper.findComponent(AsyncComponent).exists()).toBe(false)
    await nextTick()
    await nextTick()
    expect(wrapper.html()).toContain('Hello world')
    expect(wrapper.findComponent(compC).exists()).toBe(false)
    expect(wrapper.findComponent(AsyncComponent).exists()).toBe(true)
    expect(wrapper.findComponent(AsyncComponent).text()).toBe('Hello world')
  })

  it('finds a stub by name', () => {
    const wrapper = mount(compA, {
      global: {
        stubs: ['Hello']
      }
    })
    expect(wrapper.findComponent({ name: 'Hello' }).exists()).toBe(true)
  })

  it('finds a stub by ref', () => {
    const compA = {
      template: '<div><Hello ref="hello">asd</Hello></div>',
      components: {
        Hello: { name: 'Hello' }
      }
    }
    const wrapper = mount(compA, {
      global: {
        stubs: ['Hello']
      }
    })

    expect(wrapper.findComponent({ ref: 'hello' }).exists()).toBe(true)
  })

  it('throw error if trying to unmount component from find', () => {
    const wrapper = mount(compA)
    expect(wrapper.findComponent(Hello).unmount).toThrowError()
  })

  // https://github.com/vuejs/test-utils/issues/173
  const ComponentA = {
    name: 'ComponentA',
    template: `<div><slot></slot></div>`
  }

  const ComponentB = {
    name: 'ComponentB',
    template: '<div><slot></slot></div>'
  }

  it('finds nested components and obtains expected html and innerText', () => {
    const wrapper = mount({
      components: {
        ComponentA,
        ComponentB
      },
      template: `
        <ComponentA>
          <ComponentB>1</ComponentB>
          <ComponentB>2</ComponentB>
          <ComponentB>3</ComponentB>
        </ComponentA>
      `
    })
    const com1 = wrapper.findComponent(ComponentB)
    expect(com1.html()).toBe('<div>1</div>')
  })

  it('finds nested components and obtains expected html and innerText', () => {
    const wrapper = mount({
      components: {
        ComponentA,
        ComponentB
      },
      template: `
        <ComponentA>
          <ComponentB>
            <div class="content" id="1">1</div>
          </ComponentB>
          <ComponentB>
            <div class="content" id="2">2</div>
          </ComponentB>
          <ComponentB>
            <div class="content" id="3">3</div>
          </ComponentB>
        </ComponentA>
      `
    })

    const compB = wrapper.findAllComponents(ComponentB)
    expect(compB[0]!.find('.content').text()).toBe('1')
    expect(compB[0]!.vm.$el.querySelector('.content').innerHTML).toBe('1')
    expect(compB[0]!.vm.$el.querySelector('.content').textContent).toBe('1')
  })

  it('finds single by ref in v-for', () => {
    const ChildComp = {
      props: {
        value: Number
      },
      template: '<span>{{value}}</span>'
    }

    const wrapper = mount({
      components: { ChildComp },
      template: `
        <div>
          <div v-for="value in 3" :key="value">
            <ChildComp ref="child" :value="value" />
          </div>
        </div>
      `
    })
    const child = wrapper.findComponent({ ref: 'child' })
    expect(child.exists()).toBe(true)
    expect(child.props('value')).toBe(1)
  })

  // https://github.com/vuejs/test-utils/pull/188
  const slotComponent = defineComponent({
    name: 'slotA',
    template: '<div><slot /><slot name="b" /></div>'
  })
  const SlotMain = defineComponent({
    name: 'SlotMain',
    template:
      '<slot-component><comp-b /><comp-b /><comp-b /><comp-c v-slot:b /></slot-component>',
    components: { slotComponent, compB, compC }
  })
  const SlotApp = defineComponent({
    name: 'SlotApp',
    template: `<slot-main />`,
    components: { SlotMain }
  })

  it('finds components with slots which will be compiled to `{ default: () => [children] }`', () => {
    const wrapper = mount(SlotApp)
    expect(wrapper.findComponent(slotComponent).exists()).toBe(true)
    expect(wrapper.findComponent(compB).exists()).toBe(true)
    expect(wrapper.findComponent(compC).exists()).toBe(true)
    expect(wrapper.findComponent(SlotMain).exists()).toBe(true)
  })

  it('finds a functional component', () => {
    const Func = () => h('h2')
    const wrapper = mount({
      setup() {
        return () => h('span', {}, h(Func))
      }
    })
    expect(wrapper.findComponent(Func).exists()).toBe(true)
  })

  it('finds a functional component in a fragment', () => {
    const Func = () => h('h2')
    const wrapper = mount({
      setup() {
        return () => [h('span'), h('span', {}, h(Func))]
      }
    })
    expect(wrapper.findComponent(Func).exists()).toBe(true)
  })

  it('finds a functional root component by dom selector', () => {
    const Func = (_: unknown, { slots }: any) =>
      h('div', { class: 'card' }, slots.default?.())
    const Comp = defineComponent({
      components: { Func },
      template: '<Func><span>content</span></Func>'
    })
    const wrapper = mount(Comp)
    expect(wrapper.findComponent('.card')).toBeInstanceOf(DOMWrapper)
    expect(wrapper.findComponent('.card').text()).toBe('content')
    expect(wrapper.getComponent('.card').text()).toBe('content')
    expect(mount(Func).findComponent('.card').exists()).toBe(true)

    const Outer = defineComponent({
      components: { Comp },
      template: '<section><Comp /></section>'
    })
    expect(mount(Outer).find('.card').findComponent('.card').exists()).toBe(
      true
    )
  })

  it('finds the root element of a transition by dom selector', () => {
    const Comp = defineComponent({
      template: '<transition><div class="panel">content</div></transition>'
    })
    const wrapper = mount(Comp, { global: { stubs: { transition: false } } })
    expect(wrapper.findComponent('.panel').text()).toBe('content')
  })

  describe('chaining from dom wrapper', () => {
    it('finds a component nested inside a node', () => {
      const Comp = defineComponent({
        components: { Hello: Hello },
        template: '<div><div class="nested"><Hello /></div></div>'
      })

      const wrapper = mount(Comp)
      expect(wrapper.find('.nested').findComponent(Hello).exists()).toBe(true)
    })

    it('finds a component inside DOM node', () => {
      const Comp = defineComponent({
        components: { Hello: Hello },
        template:
          '<div><Hello class="one"/><div class="nested"><Hello class="two" /></div></div>'
      })

      const wrapper = mount(Comp)
      expect(wrapper.find('.nested').findComponent(Hello).classes('two')).toBe(
        true
      )
    })

    it('returns correct instance of recursive component', () => {
      const Comp = defineComponent({
        name: 'Comp',
        props: ['firstLevel'],
        template:
          '<div class="first"><div class="nested"><Comp v-if="firstLevel" class="second" /></div></div>'
      })

      const wrapper = mount(Comp, { props: { firstLevel: true } })
      expect(
        wrapper.find('.nested').findComponent(Comp).classes('second')
      ).toBe(true)
    })

    it('returns top-level component if it matches', () => {
      const Comp = defineComponent({
        name: 'Comp',
        template: '<div class="top"></div>'
      })

      const wrapper = mount(Comp)
      expect(wrapper.find('.top').findComponent(Comp).classes('top')).toBe(true)
    })

    it('finds functional components by component displayName', () => {
      const cmp = () => h('button', { class: 'some-class ' })
      cmp.displayName = 'FuncButton'
      const Comp = defineComponent({
        components: { ChildComponent: cmp },
        template: '<div><child-component /><button>Test</button></div>'
      })

      const wrapper = mount(Comp)
      expect(wrapper.findAllComponents({ name: cmp.displayName }).length).toBe(
        1
      )
      expect(wrapper.findComponent({ name: cmp.displayName }).exists()).toBe(
        true
      )
    })

    it('uses refs of correct component when searching by ref', () => {
      const Child = defineComponent({
        components: { Hello },
        template: '<div><Hello ref="testRef" class="inside" /></div>'
      })
      const Comp = defineComponent({
        components: { Child, Hello },
        template:
          '<div><Child class="nested" /><Hello ref="testRef" class="outside" /></div>'
      })

      const wrapper = mount(Comp)
      expect(
        wrapper
          .find('.nested')
          .findComponent({ ref: 'testRef' })
          .classes('inside')
      ).toBe(true)
    })

    it('finds top component when searching from nested node', () => {
      const DeepNestedComponent = defineComponent({
        template: '<div class="deep-nested"></div>'
      })

      const NestedComponent = defineComponent({
        components: { DeepNestedComponent },
        template: '<deep-nested-component />'
      })

      const RootComponent = defineComponent({
        components: { NestedComponent },
        template: '<nested-component />'
      })

      const wrapper = mount(RootComponent)
      expect(
        wrapper.find('.deep-nested').findComponent(DeepNestedComponent).exists()
      ).toBe(true)

      expect(
        wrapper.find('.deep-nested').findComponent(NestedComponent).exists()
      ).toBe(true)

      expect(
        wrapper.find('.deep-nested').findComponent(RootComponent).exists()
      ).toBe(true)
    })
  })

  it('finds a component without name by its definition when stubbing directives', () => {
    const ChildComponent = { template: 'child' }

    const Component = defineComponent({
      template: '<div><other-name /></div>',
      components: {
        OtherName: ChildComponent
      }
    })

    const wrapper = mount(Component, {
      global: {
        stubs: {
          vFakeDirective: {}
        }
      }
    })
    expect(wrapper.findComponent(ChildComponent).exists()).toBe(true)
  })
})
