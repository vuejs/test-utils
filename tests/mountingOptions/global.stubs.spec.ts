import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component, Directive } from 'vue'
import {
  KeepAlive,
  Teleport,
  Transition,
  defineAsyncComponent,
  defineComponent,
  getCurrentInstance,
  h,
  nextTick,
  reactive,
  ref,
  render
} from 'vue'
import {
  RouterLinkStub,
  TeleportStub,
  config,
  flushPromises,
  mount
} from '../../src'
import Hello from '../components/Hello.vue'
import ComponentWithoutName from '../components/ComponentWithoutName.vue'
import ComponentWithSlots from '../components/ComponentWithSlots.vue'
import ScriptSetupWithChildren from '../components/ScriptSetupWithChildren.vue'
import AutoImportScriptSetup from '../components/AutoImportScriptSetup.vue'
import ScriptSetupWithAliasedChild from '../components/ScriptSetupWithAliasedChild.vue'

describe('mounting options: stubs', () => {
  const configStubsSave = config.global.stubs
  beforeEach(() => {
    config.global.stubs = configStubsSave
  })

  afterEach(() => {
    config.global.stubs = configStubsSave
  })

  it('handles Array syntax', () => {
    const Foo = {
      name: 'Foo',
      render() {
        return h('p')
      }
    }
    const Component = {
      render() {
        return h(() => [h('div'), h(Foo)])
      }
    }

    const wrapper = mount(Component, {
      global: {
        stubs: ['foo']
      }
    })

    expect(wrapper.html()).toBe('<div></div>\n' + '<foo-stub></foo-stub>')
  })

  // https://github.com/vuejs/test-utils/issues/249
  it('applies stubs globally', () => {
    const Comp = defineComponent({
      template: '<div><foo /><router-link to="/foo" /><router-view /></div>'
    })
    const wrapper = mount(Comp, {
      global: {
        stubs: {
          Foo: true,
          RouterLink: RouterLinkStub,
          RouterView: defineComponent({
            render() {
              return h('span')
            }
          })
        }
      }
    })

    expect(wrapper.html()).toBe(
      '<div>\n' + '  <foo-stub></foo-stub><a></a><span></span>\n' + '</div>'
    )
    expect(wrapper.getComponent(RouterLinkStub).vm.to).toBe('/foo')
  })

  it('stubs a functional component by its variable declaration name', () => {
    const FunctionalFoo = (props: any) => h('p', props, 'Foo Text')

    const Component = {
      template: '<div><foo/></div>',
      components: { Foo: FunctionalFoo }
    }

    const wrapper = mount(Component, {
      global: {
        stubs: {
          FunctionalFoo: true
        }
      }
    })

    expect(wrapper.html()).toEqual(
      '<div>\n' + '  <functional-foo-stub></functional-foo-stub>\n' + '</div>'
    )
  })

  it('stubs a component without a name', () => {
    const Component = {
      template: '<div><foo/></div>',
      components: { Foo: ComponentWithoutName }
    }
    const wrapper = mount(Component, {
      global: {
        stubs: { Foo: true }
      }
    })

    expect(wrapper.html()).toEqual(
      '<div>\n' + '  <foo-stub></foo-stub>\n' + '</div>'
    )
  })

  it('passes all attributes to stubbed components', () => {
    const Foo = {
      name: 'Foo',
      props: ['dynamic'],
      template: '<p class="Foo">Foo</p>'
    }
    const Component = {
      data: () => ({ dynamic: { foo: 'bar' } }),
      template:
        '<div><foo class="bar" test-id="foo" :dynamic="dynamic"/></div>',
      components: { Foo }
    }
    const wrapper = mount(Component, {
      global: {
        stubs: { Foo: true }
      }
    })

    expect(wrapper.html()).toEqual(
      '<div>\n' +
        '  <foo-stub dynamic="[object Object]" class="bar" test-id="foo"></foo-stub>\n' +
        '</div>'
    )
  })

  it('stubs in a fragment', () => {
    const Foo = {
      name: 'Foo',
      render() {
        return h('p')
      }
    }
    const Component = {
      render() {
        return h(() => [h('div'), h(Foo)])
      }
    }

    const wrapper = mount(Component, {
      global: {
        stubs: {
          Foo: true
        }
      }
    })

    expect(wrapper.html()).toBe('<div></div>\n' + '<foo-stub></foo-stub>')
  })

  it('prevents lifecycle hooks triggering in a stub', () => {
    const onBeforeMount = vi.fn()
    const beforeCreate = vi.fn()
    const Foo = {
      name: 'Foo',
      setup() {
        onBeforeMount(onBeforeMount)
        return () => h('div')
      },
      beforeCreate
    }
    const Comp = {
      render() {
        return h(Foo)
      }
    }

    const wrapper = mount(Comp, {
      global: {
        stubs: {
          Foo: true
        }
      }
    })

    expect(wrapper.html()).toBe('<foo-stub></foo-stub>')
    expect(onBeforeMount).not.toHaveBeenCalled()
    expect(beforeCreate).not.toHaveBeenCalled()
  })

  it('uses a custom stub implementation', () => {
    const onBeforeMount = vi.fn()
    const FooStub = {
      name: 'FooStub',
      setup() {
        onBeforeMount(onBeforeMount)
        return () => h('div', 'foo stub')
      }
    }
    const Foo = {
      name: 'Foo',
      render() {
        return h('div', 'real foo')
      }
    }

    const Comp = {
      render() {
        return h(Foo)
      }
    }

    const wrapper = mount(Comp, {
      global: {
        stubs: {
          Foo: FooStub
        }
      }
    })

    expect(onBeforeMount).toHaveBeenCalled()
    expect(wrapper.html()).toBe('<div>foo stub</div>')
  })

  it('uses functional component as a custom stub', () => {
    const FooStub = () => h('div', 'foo stub')
    const Foo = {
      name: 'Foo',
      render() {
        return h('div', 'real foo')
      }
    }

    const Comp = {
      render() {
        return h(Foo)
      }
    }

    const wrapper = mount(Comp, {
      global: {
        stubs: {
          Foo: FooStub
        }
      }
    })

    expect(wrapper.html()).toBe('<div>foo stub</div>')
  })

  it('uses an sfc as a custom stub', () => {
    const created = vi.fn()
    const HelloComp = {
      name: 'Hello',
      created() {
        created()
      },
      render() {
        return h('span', 'real implementation')
      }
    }

    const Comp = {
      render() {
        return h(HelloComp)
      }
    }

    const wrapper = mount(Comp, {
      global: {
        stubs: {
          Hello: Hello
        }
      }
    })

    expect(created).not.toHaveBeenCalled()
    expect(wrapper.html()).toBe(
      '<div id="root">\n' + '  <div id="msg">Hello world</div>\n' + '</div>'
    )
  })

  it('stubs using inline components', () => {
    const Foo = {
      name: 'Foo',
      render() {
        return h('p')
      }
    }
    const Bar = {
      name: 'Bar',
      render() {
        return h('p')
      }
    }
    const Component = {
      render() {
        return h(() => [h(Foo), h(Bar)])
      }
    }

    const wrapper = mount(Component, {
      global: {
        stubs: {
          Foo: {
            template: '<span />'
          },
          Bar: {
            render() {
              return h('div')
            }
          }
        }
      }
    })

    expect(wrapper.html()).toBe('<span></span>\n' + '<div></div>')
  })

  it('stubs a component with a kabeb-case name', () => {
    const FooBar = {
      name: 'foo-bar',
      render: () => h('span', 'real foobar')
    }
    const Comp = {
      render: () => h(FooBar)
    }
    const wrapper = mount(Comp, {
      global: {
        stubs: {
          FooBar: true
        }
      }
    })

    expect(wrapper.html()).toBe('<foo-bar-stub></foo-bar-stub>')
  })

  it('stubs a component with a PascalCase name', () => {
    const FooBar = {
      name: 'FooBar',
      render: () => h('span', 'real foobar')
    }
    const Comp = {
      render: () => h(FooBar)
    }
    const wrapper = mount(Comp, {
      global: {
        stubs: {
          'foo-bar': true
        }
      }
    })

    expect(wrapper.html()).toBe('<foo-bar-stub></foo-bar-stub>')
  })

  it('stubs a component with registered with strange casing', () => {
    const FooBar = {
      name: 'fooBar',
      render: () => h('span', 'real foobar')
    }
    const Comp = {
      render: () => h(FooBar)
    }
    const wrapper = mount(Comp, {
      global: {
        stubs: {
          fooBar: true
        }
      }
    })

    expect(wrapper.html()).toBe('<foo-bar-stub></foo-bar-stub>')
  })

  it('stubs components within script setup', () => {
    const wrapper = mount(ScriptSetupWithChildren as any, {
      global: {
        stubs: {
          Hello: { template: '<span>Stubbed Hello</span>' },
          ComponentWithInput: {
            template: '<span>Stubbed ComponentWithInput</span>'
          },
          ComponentWithoutName: {
            template: '<span>Stubbed ComponentWithoutName</span>'
          },
          ComponentAsync: { template: '<span>Stubbed ComponentAsync</span>' },
          ScriptSetup: { template: '<span>Stubbed ScriptSetup</span>' },
          WithProps: { template: '<span>Stubbed WithProps</span>' }
        }
      }
    })
    expect(wrapper.html()).toBe(
      '<span>Stubbed Hello</span>\n' +
        '<span>Stubbed ComponentWithInput</span>\n' +
        '<span>Stubbed ComponentWithoutName</span>\n' +
        '<span>Stubbed ComponentAsync</span>\n' +
        '<span>Stubbed ScriptSetup</span>\n' +
        '<span>Stubbed WithProps</span>'
    )
  })

  it('stubs a script setup component imported by unplugin-vue-components', () => {
    const wrapper = mount(AutoImportScriptSetup, {
      global: {
        stubs: {
          ScriptSetup: true
        }
      }
    })
    expect(wrapper.html()).toBe(`<script-setup-stub></script-setup-stub>`)
  })

  describe('component imported under an alias in script setup', () => {
    const CustomStub = { template: '<span>custom</span>' }
    const realButton = '<button>one</button>'

    it.each<{
      case: string
      stubs: Record<string, boolean | Component>
      shallow?: boolean
      html: string
    }>([
      {
        case: 'stubs by component name',
        stubs: { RealLeaf: true },
        html: '<real-leaf-stub label="one"></real-leaf-stub>'
      },
      {
        case: 'uses a custom stub keyed by kebab-case component name',
        stubs: { 'real-leaf': CustomStub },
        html: '<span label="one">custom</span>'
      },
      {
        case: 'prefers the alias over the component name',
        stubs: { RealLeaf: CustomStub, Alias: true },
        html: '<alias-stub label="one"></alias-stub>'
      },
      {
        case: 'does not fall back to the component name when the alias opts out',
        stubs: { RealLeaf: true, Alias: false },
        html: realButton
      },
      {
        case: 'opts out of shallow by component name',
        shallow: true,
        stubs: { RealLeaf: false },
        html: realButton
      },
      {
        case: 'keeps naming shallow stubs after the alias',
        shallow: true,
        stubs: {},
        html: '<alias-stub label="one"></alias-stub>'
      }
    ])('$case', ({ stubs, shallow, html }) => {
      const wrapper = mount(ScriptSetupWithAliasedChild, {
        shallow,
        global: { stubs }
      })

      expect(wrapper.html()).toBe(html)
    })

    it('does not match a stub with the name inferred from the file', () => {
      // like `import LocalMotion from './Transition.vue'`: the transition
      // stub enabled by default must not replace it
      const Child = { __name: 'Transition', template: '<i>real</i>' }
      const Parent = {
        setup: () => ({ LocalMotion: Child }),
        render: () => h(Child)
      }

      expect(mount(Parent).html()).toBe('<i>real</i>')
    })
  })

  describe('transition', () => {
    it('stubs transition by default', () => {
      const CompStubbedByDefault = {
        template: `<transition><div id="content-stubbed-by-default" /></transition>`
      }
      const wrapper = mount(CompStubbedByDefault)

      expect(wrapper.html()).toBe(
        '<transition-stub appear="false" persisted="false" css="true">\n' +
          '  <div id="content-stubbed-by-default"></div>\n' +
          '</transition-stub>'
      )
    })

    it('opts out of stubbing transition', () => {
      const Comp = {
        template: `<transition><div id="content" /></transition>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            transition: false
          }
        }
      })

      // Vue removes <transition> at run-time and does it's magic, so <transition> should not
      // appear in the html when it isn't stubbed.
      expect(wrapper.html()).toBe('<div id="content"></div>')
    })

    it('does not stub transition on shallow with false', () => {
      const Comp = {
        template: `<transition><div id="content" /></transition>`
      }
      const wrapper = mount(Comp, {
        shallow: true,
        global: {
          stubs: {
            transition: false
          }
        }
      })

      // Vue removes <transition> at run-time and does it's magic, so <transition> should not
      // appear in the html when it isn't stubbed.
      expect(wrapper.html()).toBe('<div id="content"></div>')
    })

    it('does not stub transition after overriding config.global.stubs', () => {
      const Comp = {
        template: `<transition><div id="content-global-stubs-no-transition" /></transition>`
      }
      config.global.stubs = {}
      const wrapper = mount(Comp)

      // Vue removes <transition> at run-time and does it's magic, so <transition> should not
      // appear in the html when it isn't stubbed.
      expect(wrapper.html()).toBe(
        '<div id="content-global-stubs-no-transition"></div>'
      )
    })

    it('stub transition after overriding config.global.stubs with Transition: true PascalCase', () => {
      const Comp = {
        template: `<transition><div id="content-global-stubs-transition" /></transition>`
      }
      config.global.stubs = {
        Transition: true
      }
      const wrapper = mount(Comp)

      expect(wrapper.html()).toBe(
        '<transition-stub appear="false" persisted="false" css="true">\n' +
          '  <div id="content-global-stubs-transition"></div>\n' +
          '</transition-stub>'
      )
    })

    it('custom transition stub', () => {
      const Comp = {
        template: `<transition><div id="content-custom-stub" /></transition>`
      }
      config.global.stubs = {
        transition: {
          template: '<div class="custom-transition-stub"><slot /></div>'
        }
      }
      const wrapper = mount(Comp)

      expect(wrapper.html()).toBe(
        '<div class="custom-transition-stub">\n' +
          '  <div id="content-custom-stub"></div>\n' +
          '</div>'
      )
    })
  })

  describe('transition-group', () => {
    it('stubs transition-group by default', () => {
      const Comp = {
        template: `<transition-group><div key="a" id="content" /></transition-group>`
      }
      const wrapper = mount(Comp)
      expect(wrapper.find('#content').exists()).toBe(true)
    })

    it('opts out of stubbing transition-group by default', () => {
      const Comp = {
        template: `<transition-group><div key="content" id="content" /></transition-group>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            'transition-group': false
          }
        }
      })

      // Vue removes <transition-group> at run-time and does it's magic, so <transition-group> should not
      // appear in the html when it isn't stubbed.
      expect(wrapper.html()).toBe('<div id="content"></div>')
    })

    it('does not stub transition-group on shallow with false', () => {
      const Comp = {
        template: `<transition-group><div key="content" id="content" /></transition-group>`
      }
      const wrapper = mount(Comp, {
        shallow: true,
        global: {
          stubs: {
            'transition-group': false
          }
        }
      })

      // Vue removes <transition-group> at run-time and does it's magic, so <transition-group> should not
      // appear in the html when it isn't stubbed.
      expect(wrapper.html()).toBe('<div id="content"></div>')
    })

    it('does not stub transition-group after overriding config.global.stubs', () => {
      const Comp = {
        template: `<transition-group><div key="content" id="content-global-stubs-no-transition-group" /></transition-group>`
      }
      config.global.stubs = {}
      const wrapper = mount(Comp)

      // Vue removes <transition-group> at run-time and does it's magic, so <transition-group> should not
      // appear in the html when it isn't stubbed.
      expect(wrapper.html()).toBe(
        '<div id="content-global-stubs-no-transition-group"></div>'
      )
    })

    it('stub transition-group after overriding config.global.stubs with TransitionGroup: true in PascalCase', () => {
      const Comp = {
        template: `<transition-group><div key="content" id="content-global-stubs-transition-group" /></transition-group>`
      }
      config.global.stubs = {
        TransitionGroup: true
      }
      const wrapper = mount(Comp)

      expect(wrapper.html()).toBe(
        '<transition-group-stub appear="false" persisted="false" css="true">\n' +
          '  <div id="content-global-stubs-transition-group"></div>\n' +
          '</transition-group-stub>'
      )
    })
  })

  describe('teleport', () => {
    it('does not stub teleport by default', () => {
      const Comp = {
        template: `<teleport to="body"><div id="content" /></teleport>`
      }
      const wrapper = mount(Comp)

      expect(wrapper.html()).toBe(
        '<!--teleport start-->\n' + '<!--teleport end-->'
      )
    })

    it('opts in to stubbing teleport ', () => {
      const spy = vi.spyOn(console, 'warn')
      const Comp = {
        template: `<teleport to="body"><div id="content" /></teleport>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            teleport: true
          }
        }
      })

      expect(wrapper.html()).toBe(
        '<teleport-stub to="body">\n' +
          '  <div id="content"></div>\n' +
          '</teleport-stub>'
      )
      // Make sure that we don't have a warning when stubbing teleport
      // https://github.com/vuejs/test-utils/issues/1829
      expect(spy).not.toHaveBeenCalled()
    })

    it('does not stub teleport with shallow', () => {
      const Comp = {
        template: `<teleport to="body"><div id="content" /></teleport>`
      }
      const wrapper = mount(Comp, {
        shallow: true,
        global: {
          stubs: {
            teleport: false
          }
        }
      })

      expect(wrapper.html()).toBe(
        '<!--teleport start-->\n' + '<!--teleport end-->'
      )
    })

    it('opts in to stubbing teleport with Teleport: true', () => {
      const Comp = {
        template: `<teleport to="body"><div id="content-global-stubs-teleport" /></teleport>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            Teleport: true
          }
        }
      })

      expect(wrapper.html()).toBe(
        '<teleport-stub to="body">\n' +
          '  <div id="content-global-stubs-teleport"></div>\n' +
          '</teleport-stub>'
      )
    })

    it('renders teleport content in place with the TeleportStub component', () => {
      const Comp = {
        template: `<teleport to="body"><div id="content-teleport-stub" /></teleport>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            Teleport: TeleportStub
          }
        }
      })

      // no teleport target is needed: the content renders in place
      expect(wrapper.find('#content-teleport-stub').exists()).toBe(true)
      expect(wrapper.findComponent(TeleportStub).exists()).toBe(true)
      expect(wrapper.html()).not.toContain('<teleport-stub')
    })

    it('honors a custom component as a teleport stub', () => {
      const CustomTeleportStub = defineComponent({
        name: 'CustomTeleportStub',
        setup(_, { slots }) {
          return () =>
            h('div', { id: 'custom-teleport-stub' }, slots.default?.({}))
        }
      })
      const Comp = {
        template: `<teleport to="body"><div id="content-custom-teleport-stub" /></teleport>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            Teleport: CustomTeleportStub
          }
        }
      })

      expect(wrapper.find('#custom-teleport-stub').exists()).toBe(true)
      expect(wrapper.find('#content-custom-teleport-stub').exists()).toBe(true)
    })
  })

  describe('keep-alive', () => {
    it('will omit the keep-alive tag by default', () => {
      const Comp = {
        template: `<keep-alive><div id="content" /></keep-alive>`
      }
      const wrapper = mount(Comp)

      expect(wrapper.html()).toBe('<div id="content"></div>')
    })

    it('opts in to stubbing keep-alive with keep-alive: true', () => {
      const spy = vi.spyOn(console, 'warn')
      const Comp = {
        template: `<keep-alive><div id="content" /></keep-alive>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            'keep-alive': true
          }
        }
      })

      expect(wrapper.html()).toBe(
        '<keep-alive-stub>\n' +
          '  <div id="content"></div>\n' +
          '</keep-alive-stub>'
      )
      // Make sure that we don't have a warning when stubbing keep-alive
      // https://github.com/vuejs/test-utils/issues/1888
      expect(spy).not.toHaveBeenCalled()
    })

    it('opts in to stubbing KeepAlive with KeepAlive: true', () => {
      const spy = vi.spyOn(console, 'warn')
      const Comp = {
        template: `<KeepAlive><div id="content" /></KeepAlive>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            KeepAlive: true
          }
        }
      })

      expect(wrapper.html()).toBe(
        '<keep-alive-stub>\n' +
          '  <div id="content"></div>\n' +
          '</keep-alive-stub>'
      )
      // Make sure that we don't have a warning when stubbing keep-alive
      // https://github.com/vuejs/test-utils/issues/1888
      expect(spy).not.toHaveBeenCalled()
    })

    it('opts in to stubbing keep-alive with KeepAlive: true', () => {
      const spy = vi.spyOn(console, 'warn')
      const Comp = {
        template: `<keep-alive><div id="content" /></keep-alive>`
      }
      const wrapper = mount(Comp, {
        global: {
          stubs: {
            KeepAlive: true
          }
        }
      })

      expect(wrapper.html()).toBe(
        '<keep-alive-stub>\n' +
          '  <div id="content"></div>\n' +
          '</keep-alive-stub>'
      )
      // Make sure that we don't have a warning when stubbing keep-alive
      // https://github.com/vuejs/test-utils/issues/1888
      expect(spy).not.toHaveBeenCalled()
    })

    it('does not stub keep-alive with shallow', () => {
      const Comp = {
        template: `<keep-alive><div id="content" /></keep-alive>`
      }
      const wrapper = mount(Comp, {
        shallow: true,
        global: {
          stubs: {
            'keep-alive': false
          }
        }
      })

      expect(wrapper.html()).toBe('<div id="content"></div>')
    })

    it('renders slots passed to a stubbed keep-alive', () => {
      const content = () => h('div', { id: 'content' })

      for (const slots of [{ default: content }, content]) {
        const wrapper = mount(
          { render: () => h(KeepAlive, null, slots) },
          { global: { stubs: { 'keep-alive': true } } }
        )

        expect(wrapper.html()).toBe(
          '<keep-alive-stub>\n' +
            '  <div id="content"></div>\n' +
            '</keep-alive-stub>'
        )
      }
    })
  })

  it('stubs component by key prior before name', () => {
    const MyComponent = defineComponent({
      name: 'MyComponent',
      template: '<span>MyComponent</span>'
    })

    const TestComponent = defineComponent({
      components: {
        MyComponentKey: MyComponent
      },
      template: '<MyComponentKey/>'
    })

    const wrapper = mount(TestComponent, {
      global: {
        stubs: {
          MyComponentKey: {
            template: '<span>MyComponentKey stubbed</span>'
          },
          MyComponent: {
            template: '<span>MyComponent stubbed</span>'
          }
        }
      }
    })

    expect(wrapper.html()).toBe('<span>MyComponentKey stubbed</span>')
  })

  it('resolves the stub of a component for each parent rendering it', () => {
    const Leaf = { name: 'Leaf', template: '<button>real</button>' }
    // exposes the component under a different name in each instance
    const SetupParent = defineComponent({
      props: { name: { type: String, required: true } },
      setup: props => ({ [props.name]: Leaf }),
      render: () => h(Leaf)
    })
    const RealParent = { components: { Real: Leaf }, template: '<Real />' }

    const wrapper = mount(
      {
        render: () => [
          h(SetupParent, { name: 'Stubbed' }),
          h(SetupParent, { name: 'Custom' }),
          h(RealParent)
        ]
      },
      {
        global: {
          stubs: {
            Stubbed: true,
            Custom: { template: '<span>custom</span>' },
            Real: false,
            Leaf: true
          }
        }
      }
    )

    expect(wrapper.html()).toBe(
      '<stubbed-stub></stubbed-stub>\n' +
        '<span>custom</span>\n' +
        '<button>real</button>'
    )
  })

  it.each<{ case: string; stubs: Record<string, any> }>([
    { case: 'a default stub', stubs: { Child: true } },
    { case: 'a custom stub', stubs: { Child: { template: '<i />' } } },
    { case: 'a stubbed directive', stubs: { vFoo: true } }
  ])(
    'does not remount a component with $case when another parent renders it',
    async ({ stubs }) => {
      const Child = defineComponent({
        name: 'Child',
        directives: { foo: {} },
        template: '<b v-foo />'
      })
      const Outlet = defineComponent({
        render() {
          return h('div', [this.$slots.default?.()[0] ?? h(Child)])
        }
      })
      const Parent = defineComponent({
        props: { fill: Boolean },
        render() {
          return h(Outlet, null, this.fill ? { default: () => h(Child) } : {})
        }
      })

      const wrapper = mount(Parent, { global: { stubs } })
      const element = wrapper.findComponent(Child).element
      await wrapper.setProps({ fill: true })

      expect(wrapper.findComponent(Child).element).toBe(element)
    }
  )

  it('stubs a component by the key it is globally registered with', () => {
    const TestComponent = defineComponent({
      template: '<div><n-button /><NButton /><n-icon /><nTag /></div>'
    })

    const wrapper = mount(TestComponent, {
      global: {
        plugins: [
          {
            install(app) {
              app.component('NButton', {
                name: 'Button',
                template: '<button />'
              })
              app.component('n-icon', { name: 'Icon', template: '<i />' })
              app.component('nTag', { name: 'Tag', template: '<b />' })
            }
          }
        ],
        stubs: { 'n-button': true, NIcon: true, nTag: true }
      }
    })

    expect(wrapper.html()).toBe(
      '<div>\n' +
        '  <n-button-stub></n-button-stub>\n' +
        '  <n-button-stub></n-button-stub>\n' +
        '  <n-icon-stub></n-icon-stub>\n' +
        '  <n-tag-stub></n-tag-stub>\n' +
        '</div>'
    )
  })

  it('opts out of stubbing a component by its registered key with shallow', () => {
    const Button = defineComponent({
      name: 'Button',
      template: '<button>real button</button>'
    })
    const Card = defineComponent({
      name: 'Card',
      template: '<section>real card</section>'
    })

    const TestComponent = defineComponent({
      components: { LocalCard: Card },
      template: '<div><NButton /><LocalCard /></div>'
    })

    const wrapper = mount(TestComponent, {
      shallow: true,
      global: {
        plugins: [{ install: app => app.component('NButton', Button) }],
        stubs: { NButton: false, LocalCard: false }
      }
    })

    expect(wrapper.html()).toContain('<button>real button</button>')
    expect(wrapper.html()).toContain('<section>real card</section>')
  })

  it('renders a component under an app context without a component registry', async () => {
    // like element-plus' table overflow tooltip: spreading the table instance
    // into the app context replaces `components` with the instance's `null`.
    // `Table` must not be the mounted root, which gets its own `components`
    const Content = defineComponent({ render: () => h('span', 'content') })
    const Tooltip = defineComponent({ render: () => h(Content) })
    const container = document.createElement('div')
    const Table = defineComponent({
      setup() {
        const table = getCurrentInstance()!
        return () =>
          h('button', {
            onClick: () => {
              const vnode = h(Tooltip)
              vnode.appContext = { ...table.appContext, ...table }
              render(vnode, container)
            }
          })
      }
    })

    const wrapper = mount({ render: () => h(Table) })
    await wrapper.find('button').trigger('click')

    expect(container.innerHTML).toBe('<span>content</span>')
    render(null, container)
  })

  describe('stub async component', () => {
    const AsyncComponentWithoutName = defineAsyncComponent(async () => ({
      template: '<span>AsyncComponent</span>'
    }))

    it('stubs async component with name', async () => {
      const AsyncComponent = defineAsyncComponent(async () => ({
        name: 'AsyncComponent',
        template: '<span>AsyncComponent</span>'
      }))

      const TestComponent = defineComponent({
        components: {
          MyComponent: AsyncComponent
        },
        template: '<MyComponent/>'
      })

      const wrapper = mount(TestComponent, {
        global: {
          stubs: {
            AsyncComponent: true
          }
        }
      })

      // flushPromises required to resolve async component
      expect(wrapper.html()).not.toBe(
        '<async-component-stub></async-component-stub>'
      )
      await flushPromises()

      expect(wrapper.html()).toBe(
        '<async-component-stub></async-component-stub>'
      )
    })

    it('stubs async component with name by alias', () => {
      const AsyncComponent = defineAsyncComponent(async () => ({
        name: 'AsyncComponent',
        template: '<span>AsyncComponent</span>'
      }))

      const TestComponent = defineComponent({
        components: {
          MyComponent: AsyncComponent
        },
        template: '<MyComponent/>'
      })

      const wrapper = mount(TestComponent, {
        global: {
          stubs: {
            MyComponent: true
          }
        }
      })

      // flushPromises no longer required
      expect(wrapper.html()).toBe('<my-component-stub></my-component-stub>')
    })

    it('stubs async component without name', () => {
      const TestComponent = defineComponent({
        components: {
          Foo: {
            template: '<div />'
          },
          MyComponent: AsyncComponentWithoutName
        },
        template: '<MyComponent/>'
      })

      const wrapper = mount(TestComponent, {
        global: {
          stubs: {
            MyComponent: true
          }
        }
      })

      expect(wrapper.html()).toBe('<my-component-stub></my-component-stub>')
    })

    it('stubs async component without name and kebab-case', () => {
      const TestComponent = defineComponent({
        components: {
          MyComponent: AsyncComponentWithoutName
        },
        template: '<MyComponent/>'
      })

      const wrapper = mount(TestComponent, {
        global: {
          stubs: {
            'my-component': true
          }
        }
      })

      expect(wrapper.html()).toBe('<my-component-stub></my-component-stub>')
    })

    it('stubs async component with string', () => {
      const TestComponent = defineComponent({
        components: {
          MyComponent: AsyncComponentWithoutName
        },
        template: '<my-component/>'
      })

      const wrapper = mount(TestComponent, {
        global: {
          stubs: ['MyComponent']
        }
      })

      expect(wrapper.html()).toBe('<my-component-stub></my-component-stub>')
    })

    it('stubs async component with other component', () => {
      const TestComponent = defineComponent({
        components: {
          MyComponent: AsyncComponentWithoutName
        },
        template: '<my-component/>'
      })

      const wrapper = mount(TestComponent, {
        global: {
          stubs: {
            MyComponent: defineComponent({
              template: '<span>StubComponent</span>'
            })
          }
        }
      })
      expect(wrapper.html()).toBe('<span>StubComponent</span>')
    })
  })

  describe('stub slots', () => {
    const Component = {
      name: 'Parent',
      template: `
        <div>
          <component-with-slots>
            <template #default>Default</template>
            <template #named>A named</template>
            <template #noop>A not existing one</template>
            <template #scoped="{ boolean, string }">{{ boolean }} {{ string }}</template>
          </component-with-slots>
        </div>`,
      components: { ComponentWithSlots }
    }

    afterEach(() => {
      config.global.renderStubDefaultSlot = false
    })

    it('renders only the default stub slot only behind flag', () => {
      config.global.renderStubDefaultSlot = true

      const wrapper = mount(Component, {
        global: {
          stubs: ['ComponentWithSlots']
        }
      })
      expect(wrapper.html()).toBe(
        '<div>\n' +
          '  <component-with-slots-stub>Default</component-with-slots-stub>\n' +
          '</div>'
      )
    })

    it('renders none of the slots on a stub', () => {
      config.global.renderStubDefaultSlot = false
      const wrapper = mount(Component, {
        global: {
          stubs: ['ComponentWithSlots']
        }
      })
      expect(wrapper.html()).toBe(
        '<div>\n' +
          '  <component-with-slots-stub></component-with-slots-stub>\n' +
          '</div>'
      )
    })

    it('renders the default slot of deeply nested stubs when renderStubDefaultSlot=true', () => {
      config.global.renderStubDefaultSlot = true

      const SimpleSlot = {
        name: 'SimpleSlot',
        template: '<div class="simpleSlot"><slot/></div>'
      }
      const WrappingComponent = {
        template: `
          <component-with-slots>
            <component-with-slots>
              <simple-slot>
                <template #default>nested content</template>
                <template #not-existing>not rendered</template>
              </simple-slot>
            </component-with-slots>
          </component-with-slots>`,
        components: {
          ComponentWithSlots,
          SimpleSlot
        }
      }
      const wrapper = mount(WrappingComponent, {
        global: {
          stubs: ['component-with-slots', 'simple-slot']
        }
      })

      expect(wrapper.html()).toEqual(
        '<component-with-slots-stub>\n' +
          '  <component-with-slots-stub>\n' +
          '    <simple-slot-stub>nested content</simple-slot-stub>\n' +
          '  </component-with-slots-stub>\n' +
          '</component-with-slots-stub>'
      )
    })
  })

  it('renders stub for anonymous component when using shallow mount', () => {
    const AnonymousComponent = defineComponent({
      template: `<div class="original"><slot></slot></div>`
    })

    const WrapperComponent = defineComponent({
      computed: {
        cmp() {
          return AnonymousComponent
        }
      },
      template: `<component :is="cmp">test</component>`
    })

    const wrapper = mount(WrapperComponent, {
      shallow: true,
      global: {
        renderStubDefaultSlot: true
      }
    })

    expect(wrapper.html()).toBe('<anonymous-stub>test</anonymous-stub>')
  })

  it('should not recreate stub across multiple renders', async () => {
    const FooBar = {
      name: 'FooBar',
      render: () => h('span', 'real foobar')
    }

    const Comp = defineComponent({
      data: () => ({ value: 1 }),
      render() {
        return h('div', {}, [this.value, h(FooBar)])
      }
    })

    const wrapper = mount(Comp, {
      global: {
        stubs: {
          'foo-bar': { name: 'FooBar', template: 'stub' }
        }
      }
    })

    const stub = wrapper.findComponent({ name: 'FooBar' })
    await wrapper.setData({ value: 2 })

    const stubAfterSecondRender = wrapper.findComponent({ name: 'FooBar' })

    expect(stub.vm).toBe(stubAfterSecondRender.vm)
  })

  it('does not scan setup state on every re-render when nothing is stubbed', async () => {
    let ownKeysCalls = 0

    const Badge = defineComponent({
      name: 'Badge',
      props: { n: Number },
      render() {
        return h('span', this.n)
      }
    })

    const Parent = defineComponent({
      setup() {
        // Written like a compiled `<script setup>` in dev mode: the bindings
        // are returned from `setup` and end up in `setupState`.
        const bindings: Record<string, unknown> = { Badge, tick: ref(0) }
        for (let i = 0; i < 40; i++) {
          bindings[`helper${i}`] = () => i
        }

        return new Proxy(bindings, {
          ownKeys(target) {
            ownKeysCalls++
            return Reflect.ownKeys(target)
          }
        })
      },
      render() {
        return h(
          'div',
          Array.from({ length: 100 }, (_, i) =>
            h(Badge, { key: i, n: (this as any).tick + i })
          )
        )
      }
    })

    const wrapper = mount(Parent)
    const callsAfterMount = ownKeysCalls

    for (let i = 0; i < 10; i++) {
      ;(wrapper.vm as any).tick++
      await nextTick()
    }

    // the re-renders really happened
    expect(wrapper.html()).toContain('<span>10</span>')
    expect(ownKeysCalls).toBe(callsAfterMount)
  })

  it('keeps stubbing children on re-render with shallow', async () => {
    const Badge = defineComponent({
      name: 'Badge',
      render: () => h('span', 'real badge')
    })

    const Parent = defineComponent({
      data: () => ({ tick: 0 }),
      render() {
        return h('div', [String(this.tick), h(Badge)])
      }
    })

    const wrapper = mount(Parent, { shallow: true })
    expect(wrapper.html()).toContain('badge-stub')

    await wrapper.setData({ tick: 1 })

    expect(wrapper.html()).toContain('badge-stub')
    expect(wrapper.html()).not.toContain('real badge')
  })

  // https://github.com/vuejs/test-utils/issues/715
  describe('component definitions', () => {
    const Anonymous = { template: '<div>anonymous</div>' }
    const Other = { template: '<div>other</div>' }
    const CustomStub = { template: '<p>custom stub</p>' }
    const Comp = { render: () => [h(Anonymous), h(Other)] }

    it('generates a stub for the given definition only', () => {
      const wrapper = mount(Comp, {
        global: { stubs: [{ component: Anonymous, stub: true }] }
      })

      expect(wrapper.html()).toBe(
        '<anonymous-stub></anonymous-stub>\n<div>other</div>'
      )
      expect(wrapper.findAllComponents(Anonymous)).toHaveLength(1)
    })

    it('uses a custom stub, found by both definitions', () => {
      const wrapper = mount(Comp, {
        global: { stubs: [{ component: Anonymous, stub: CustomStub }] }
      })

      expect(wrapper.html()).toBe('<p>custom stub</p>\n<div>other</div>')
      expect(wrapper.findComponent(Anonymous).html()).toBe('<p>custom stub</p>')
      expect(wrapper.findComponent(CustomStub).html()).toBe(
        '<p>custom stub</p>'
      )
    })

    it('uses a custom stub rendering the component it replaces', () => {
      const Wrapping = { render: () => h('section', [h(Anonymous)]) }
      const wrapper = mount(Comp, {
        global: { stubs: [{ component: Anonymous, stub: Wrapping }] }
      })

      expect(wrapper.html()).toBe(
        '<section>\n  <div>anonymous</div>\n</section>\n<div>other</div>'
      )
    })

    it('stubs a functional component', () => {
      const { Functional } = { Functional: () => h('i', 'functional') }
      const wrapper = mount(
        { render: () => h('div', [h(Functional)]) },
        { global: { stubs: [{ component: Functional, stub: true }] } }
      )

      expect(wrapper.html()).toBe(
        '<div>\n  <functional-stub></functional-stub>\n</div>'
      )
    })

    it('can be mixed with names', () => {
      const Foo = { name: 'Foo', template: '<div>foo</div>' }
      const Bar = { name: 'Bar', template: '<div>bar</div>' }
      const Baz = { name: 'Baz', template: '<div>baz</div>' }
      const wrapper = mount(
        { render: () => [h(Foo), h(Bar), h(Baz), h(Anonymous)] },
        {
          global: {
            stubs: [
              'Foo',
              { component: 'Bar', stub: true },
              { component: 'Baz', stub: CustomStub },
              { component: Anonymous, stub: true }
            ]
          }
        }
      )

      expect(wrapper.html()).toBe(
        '<foo-stub></foo-stub>\n' +
          '<bar-stub></bar-stub>\n' +
          '<p>custom stub</p>\n' +
          '<anonymous-stub></anonymous-stub>'
      )
    })

    it('opts out of stubbing with shallow', () => {
      const Named = { name: 'Named', template: '<div>named</div>' }
      const wrapper = mount(
        { render: () => [h(Anonymous), h(Other), h(Named)] },
        {
          shallow: true,
          global: {
            stubs: [
              { component: Anonymous, stub: false },
              { component: 'Named', stub: false }
            ]
          }
        }
      )

      expect(wrapper.html()).toBe(
        '<div>anonymous</div>\n' +
          '<anonymous-stub></anonymous-stub>\n' +
          '<div>named</div>'
      )
    })

    it('does not remount the stubbed component on re-render', async () => {
      const mounted = vi.fn()
      const Stub = { props: ['count'], mounted, template: '<p>{{ count }}</p>' }
      const Parent = defineComponent({
        props: ['count'],
        render() {
          return h('div', [
            h(Anonymous, { count: this.count }),
            h(Other, { count: this.count })
          ])
        }
      })
      const wrapper = mount(Parent, {
        props: { count: 1 },
        global: {
          stubs: [
            { component: Anonymous, stub: Stub },
            { component: Other, stub: true }
          ]
        }
      })
      const generatedStub = wrapper.findComponent(Other).vm

      await wrapper.setProps({ count: 2 })

      expect(wrapper.find('p').text()).toBe('2')
      expect(mounted).toHaveBeenCalledTimes(1)
      expect(wrapper.findComponent(Other).vm).toBe(generatedStub)
    })

    it('merges with config.global.stubs', () => {
      const Third = { template: '<div>third</div>' }
      config.global.stubs = [
        { component: Anonymous, stub: true },
        { component: Other, stub: true }
      ]
      const wrapper = mount(
        { render: () => [h(Anonymous), h(Other), h(Third)] },
        {
          global: {
            stubs: [
              { component: Anonymous, stub: false },
              { component: Third, stub: CustomStub }
            ]
          }
        }
      )

      expect(wrapper.html()).toBe(
        '<div>anonymous</div>\n' +
          '<anonymous-stub></anonymous-stub>\n' +
          '<p>custom stub</p>'
      )
    })

    it('has priority over names', () => {
      const Foo = { name: 'Foo', template: '<div>foo</div>' }
      const wrapper = mount(
        { components: { Bar: Foo }, template: '<Bar />' },
        {
          global: {
            stubs: ['Foo', 'Bar', { component: Foo, stub: CustomStub }]
          }
        }
      )

      expect(wrapper.html()).toBe('<p>custom stub</p>')
    })

    it.each(['FooBar', 'foo-bar'])(
      'has priority over the name of a global component stubbed as %s',
      name => {
        config.global.stubs = { [name]: true }
        const FooBar = { template: '<div>foo bar</div>' }
        const Parent = { template: '<foo-bar />' }
        const wrapper = mount(
          { components: { Parent }, template: '<Parent />' },
          {
            global: {
              components: { FooBar },
              stubs: [{ component: FooBar, stub: false }]
            }
          }
        )

        expect(wrapper.html()).toBe('<div>foo bar</div>')
      }
    )

    it('opts out of the default transition stub', () => {
      const wrapper = mount(
        { render: () => h(Transition, () => h('div', 'content')) },
        { global: { stubs: [{ component: Transition, stub: false }] } }
      )

      expect(wrapper.html()).toBe('<div>content</div>')
    })

    it('stubs built-in components', () => {
      const wrapper = mount(
        {
          render: () => [
            h(Teleport, { to: 'body' }, [h('i', 'teleported')]),
            h(KeepAlive, () => h(Anonymous))
          ]
        },
        {
          global: {
            stubs: [
              { component: Teleport, stub: TeleportStub },
              { component: KeepAlive, stub: true }
            ]
          }
        }
      )

      expect(wrapper.findComponent(TeleportStub).html()).toContain(
        '<i>teleported</i>'
      )
      expect(wrapper.find('keep-alive-stub').html()).toContain(
        '<div>anonymous</div>'
      )
    })

    it('stubs an async component', async () => {
      const AsyncComponent = defineAsyncComponent(async () => Anonymous)
      const wrapper = mount(
        { render: () => h('div', [h(AsyncComponent)]) },
        { global: { stubs: [{ component: AsyncComponent, stub: true }] } }
      )
      await flushPromises()

      expect(wrapper.html()).toBe(
        '<div>\n  <async-component-wrapper-stub></async-component-wrapper-stub>\n</div>'
      )
    })

    it('opts out of stubbing an async component with shallow', async () => {
      const AsyncComponent = defineAsyncComponent(async () => Anonymous)
      const wrapper = mount(
        { render: () => h('div', [h(AsyncComponent)]) },
        {
          shallow: true,
          global: { stubs: [{ component: AsyncComponent, stub: false }] }
        }
      )
      await flushPromises()

      expect(wrapper.text()).toBe('anonymous')
    })

    it('stubs a component rendered through a reactive proxy', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const state = reactive({ component: Anonymous })
      const wrapper = mount(
        { render: () => h('div', [h(state.component)]) },
        { global: { stubs: [{ component: Anonymous, stub: CustomStub }] } }
      )
      warn.mockRestore()

      expect(wrapper.findComponent(Anonymous).html()).toBe('<p>custom stub</p>')
      expect(wrapper.findComponent(state.component).exists()).toBe(true)
    })

    it('stubs the recursive uses of the mounted component, but not itself', () => {
      const Tree = {
        name: 'Tree',
        props: { depth: { type: Number, default: 0 } },
        template: '<div>tree<Tree v-if="depth < 1" :depth="depth + 1" /></div>'
      }
      const wrapper = mount(Tree, {
        global: { stubs: [{ component: Tree, stub: CustomStub }] }
      })

      expect(wrapper.html()).toBe(
        '<div>tree<p depth="1">custom stub</p>\n</div>'
      )
    })
  })

  describe('directives', () => {
    const MyDirective: Directive = {
      beforeMount(el: Element) {
        el.classList.add('DirectiveAdded')
      }
    }

    const MyDirectiveStub: Directive = {
      beforeMount(el: Element) {
        el.classList.add('DirectiveStubAdded')
      }
    }

    it('stubs directive on root component', () => {
      const Component = {
        template: '<div v-my-directive>text</div>',
        directives: { MyDirective }
      }

      const wrapper = mount(Component, {
        global: {
          stubs: {
            vMyDirective: MyDirectiveStub
          }
        }
      })

      expect(wrapper.classes()).toContain('DirectiveStubAdded')
    })

    it('updates a root component with a stubbed directive in place', async () => {
      const mounted = vi.fn<() => void>()
      const Component = defineComponent({
        directives: { MyDirective },
        props: { msg: String },
        mounted,
        template: '<div v-my-directive>{{ msg }}</div>'
      })

      const wrapper = mount(Component, {
        props: { msg: 'one' },
        global: {
          stubs: {
            vMyDirective: MyDirectiveStub
          }
        }
      })
      await wrapper.setProps({ msg: 'two' })

      expect(wrapper.html()).toBe('<div class="DirectiveStubAdded">two</div>')
      expect(mounted).toHaveBeenCalledTimes(1)
    })

    it('stubs directive as noop when true passed as value', () => {
      const SomeDirective = () => {
        throw new Error('I will blow up!')
      }

      const Component = {
        template: '<div v-some-directive>text</div>',
        directives: { SomeDirective }
      }

      const wrapper = mount(Component, {
        global: {
          stubs: {
            vSomeDirective: true
          }
        }
      })

      expect(wrapper.html()).toBe('<div>text</div>')
    })

    it('does not stub directive as noop when false passed as value', () => {
      const Component = {
        template: '<div v-my-directive>text</div>',
        directives: { MyDirective }
      }

      const wrapper = mount(Component, {
        global: {
          stubs: {
            vMyDirective: false
          }
        }
      })

      expect(wrapper.html()).toBe('<div class="DirectiveAdded">text</div>')
    })

    it('stubs directive registered with a camelCase name', () => {
      const Component = {
        template: '<div v-my-directive>text</div>',
        directives: { myDirective: MyDirective }
      }

      const wrapper = mount(Component, {
        global: {
          stubs: {
            vMyDirective: MyDirectiveStub
          }
        }
      })

      expect(wrapper.html()).toBe('<div class="DirectiveStubAdded">text</div>')
    })

    it('stubs directive registered with a kebab-case name', () => {
      const Component = {
        template: '<div v-my-directive>text</div>',
        directives: { 'my-directive': MyDirective }
      }

      const wrapper = mount(Component, {
        global: {
          stubs: {
            vMyDirective: true
          }
        }
      })

      expect(wrapper.html()).toBe('<div>text</div>')
    })

    it('stubs directive on child component', () => {
      const Component = {
        template: '<div v-my-directive>text</div>',
        directives: { MyDirective }
      }

      const RootComponent = {
        components: { ChildComponent: Component },
        template: '<div><child-component class="child" /></div>'
      }

      const wrapper = mount(RootComponent, {
        global: {
          stubs: {
            vMyDirective: MyDirectiveStub
          }
        }
      })

      expect(wrapper.find('.child').classes()).toContain('DirectiveStubAdded')
    })

    it('stubs directive on root component with script setup', () => {
      const Component = {
        setup() {
          // @ts-expect-error-error (directive used by script setup)
          const vMyDirective = MyDirective
        },
        template: '<div v-my-directive>text</div>',
        directives: { MyDirective }
      }

      const MyDirectiveStub: Directive = {
        beforeMount(el: Element) {
          el.classList.add('DirectiveStubAdded')
        }
      }

      const wrapper = mount(Component, {
        global: {
          stubs: {
            vMyDirective: MyDirectiveStub
          }
        }
      })

      expect(wrapper.classes()).toContain('DirectiveStubAdded')
    })
  })
})
