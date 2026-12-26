import { describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'

import { mount, shallowMount } from '../src'
import ScriptSetup from './components/ScriptSetup.vue'

describe('setData', () => {
  it('sets component data', async () => {
    const Component = {
      template: '<div>{{ foo }}</div>',
      data: () => ({ foo: 'bar' })
    }

    const wrapper = mount(Component)
    expect(wrapper.html()).toContain('bar')

    await wrapper.setData({ foo: 'qux' })
    expect(wrapper.html()).toContain('qux')
  })

  // This was a problem in V1
  // See: https://github.com/vuejs/vue-test-utils/issues/1756
  // Making sure it does not regress here.
  it('triggers a watcher', async () => {
    const Comp = defineComponent({
      template: `<div />`,
      data() {
        return {
          myObject: {
            key: 'value'
          },
          watchCounter: 0
        }
      },
      watch: {
        myObject: {
          immediate: true,
          handler() {
            this.watchCounter += 1
          }
        }
      }
    })

    const initial = 'value'
    const expected = 'something else'
    const wrapper = mount(Comp)
    expect(wrapper.vm.myObject.key).toBe(initial)
    expect(wrapper.vm.watchCounter).toBe(1)

    await wrapper.setData({ myObject: { key: expected } })
    expect(wrapper.vm.myObject.key).toEqual(expected)
    expect(wrapper.vm.watchCounter).toBe(2)
  })

  it('causes nested nodes to re-render', async () => {
    const Component = {
      template: `<div><div v-if="show" id="show">Show</div></div>`,
      data: () => ({ show: false })
    }

    const wrapper = mount(Component)

    expect(wrapper.find('#show').exists()).toBe(false)

    await wrapper.setData({ show: true })

    expect(wrapper.find('#show').exists()).toBe(true)
  })

  it('updates a single property of a complex object', async () => {
    const Component = {
      template: `<div>{{ complexObject.string }}. bar: {{ complexObject.foo.bar }}</div>`,
      data: () => ({
        complexObject: {
          string: 'will not change',
          foo: {
            bar: 'old val'
          }
        }
      })
    }

    const wrapper = mount(Component)

    expect(wrapper.html()).toContain('will not change. bar: old val')

    await wrapper.setData({
      complexObject: {
        foo: {
          bar: 'new val'
        }
      }
    })

    expect(wrapper.html()).toContain('will not change. bar: new val')
  })

  it('does not set new properties', async () => {
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {})

    const Component = {
      template: `<div>{{ foo || 'fallback' }}</div>`
    }

    const wrapper = mount(Component)

    expect(wrapper.html()).toContain('fallback')

    expect(() => wrapper.setData({ foo: 'bar' })).toThrowError(
      'Cannot add property foo'
    )
  })

  // test:build only covers the esm-bundler build, the cjs and iife builds
  // must be in strict mode too
  it('does not set new properties in the cjs and iife builds', async () => {
    const Vue = await import('vue')
    // @ts-expect-error raw imports have no type declarations
    const { default: cjs } = await import('../dist/vue-test-utils.cjs.js?raw')
    const { default: iife } =
      // @ts-expect-error raw imports have no type declarations
      await import('../dist/vue-test-utils.browser.js?raw')

    const cjsBuild: any = {}
    new Function('exports', 'require', cjs)(cjsBuild, (id: string) =>
      id === 'vue' ? Vue : {}
    )
    const iifeBuild = new Function(
      'Vue',
      'VueCompilerDOM',
      'VueServerRenderer',
      `${iife}\nreturn VueTestUtils`
    )(Vue, {}, {})

    for (const build of [cjsBuild, iifeBuild]) {
      const wrapper = build.mount({ render: () => Vue.h('div') })
      expect(() => wrapper.setData({ foo: 'bar' })).toThrowError(
        'Cannot add property foo'
      )
    }
  })

  // https://github.com/vuejs/test-utils/issues/538
  it('updates data set via data mounting option using setData', async () => {
    const Comp = defineComponent({
      template: `
        <div>{{ isFieldNull ? 'It is null' : 'It is not null' }}</div>
      `,
      data() {
        return {
          field: null
        }
      },
      computed: {
        isFieldNull() {
          return this.field === null
        }
      }
    })

    const wrapper = mount(Comp, {
      data() {
        return {
          field: null
        }
      }
    })

    expect(wrapper.vm.isFieldNull).toBe(true)
    expect(wrapper.html()).toContain('It is null')

    await wrapper.setData({ field: 10 })
    await wrapper.vm.$nextTick()

    expect(wrapper.html()).toContain('It is not null')
    expect(wrapper.vm.field).toEqual(10)
    expect(wrapper.vm.isFieldNull).toBe(false)
  })

  it('overwrites array with new value', async () => {
    const Comp = {
      template: `
        <div>{{state.items.join(",")}}</div>
      `,
      data() {
        return {
          state: {
            items: ['1']
          }
        }
      }
    }

    const wrapper = mount(Comp)
    expect(wrapper.html()).toMatchInlineSnapshot(`"<div>1</div>"`)

    await wrapper.setData({ state: { items: ['2', '3'] } })
    expect(wrapper.html()).toMatchInlineSnapshot(`"<div>2,3</div>"`)
  })

  it('should keep Date object on setData', async () => {
    const wrapper = mount(
      defineComponent({
        template: '<div/>',
        props: { modelValue: Date },
        data() {
          return { value: this.modelValue }
        }
      }),
      {
        props: {
          modelValue: new Date('2022-08-10T12:15:54Z')
        }
      }
    )

    expect(wrapper.vm.value).toBeInstanceOf(Date)
    expect(wrapper.vm.value!.toISOString()).toBe('2022-08-10T12:15:54.000Z')

    await wrapper.setData({
      value: new Date('2022-08-11T12:15:54Z')
    })

    expect(wrapper.vm.value).toBeInstanceOf(Date)
    expect(wrapper.vm.value!.toISOString()).toBe('2022-08-11T12:15:54.000Z')
  })

  it('should keep Map and Set objects on setData', async () => {
    const wrapper = mount(
      defineComponent({
        template: '<div>{{ selected.size }} {{ labels.size }}</div>',
        data() {
          return {
            selected: new Set([1]),
            labels: new Map([[1, 'one']])
          }
        }
      })
    )

    await wrapper.setData({
      selected: new Set([2, 3]),
      labels: new Map([
        [2, 'two'],
        [3, 'three']
      ])
    })

    expect(wrapper.vm.selected).toBeInstanceOf(Set)
    expect([...wrapper.vm.selected]).toEqual([2, 3])
    expect(wrapper.vm.labels).toBeInstanceOf(Map)
    expect([...wrapper.vm.labels]).toEqual([
      [2, 'two'],
      [3, 'three']
    ])
    expect(wrapper.text()).toBe('2 2')
  })

  it('should keep WeakMap and WeakSet objects on setData', async () => {
    const key = {}
    const wrapper = mount(
      defineComponent({
        template: '<div />',
        data() {
          return {
            cache: new WeakMap<object, number>(),
            seen: new WeakSet<object>()
          }
        }
      })
    )

    await wrapper.setData({
      cache: new WeakMap([[key, 1]]),
      seen: new WeakSet([key])
    })

    expect(wrapper.vm.cache.get(key)).toBe(1)
    expect(wrapper.vm.seen.has(key)).toBe(true)
  })

  it('should keep Set objects on setData for data returned from setup()', async () => {
    const wrapper = mount(
      defineComponent({
        template: '<div>{{ selected.size }}</div>',
        setup() {
          return {
            selected: ref(new Set([1])),
            tags: ref<Set<string> | null>(null)
          }
        }
      })
    )

    await wrapper.setData({ selected: new Set([2, 3]), tags: new Set(['a']) })

    expect(wrapper.vm.selected).toBeInstanceOf(Set)
    expect([...wrapper.vm.selected]).toEqual([2, 3])
    expect(wrapper.vm.tags).toBeInstanceOf(Set)
    expect([...wrapper.vm.tags!]).toEqual(['a'])
    expect(wrapper.text()).toBe('2')
  })

  it('should retain prototype methods for constructed objects when calling setData', async () => {
    const expectedResult = 'success!'
    class TestClass {
      constructor(readonly name: string) {}
      getResult(): string {
        return expectedResult
      }
    }

    const wrapper = mount(
      defineComponent({
        template: '<div/>',
        data() {
          return { value: new TestClass('test1') }
        },
        methods: {
          getResult() {
            return `${this.value.name}: ${this.value.getResult()}`
          }
        }
      })
    )

    expect(wrapper.vm.getResult()).toStrictEqual(`test1: ${expectedResult}`)

    await wrapper.setData({
      value: new TestClass('test2')
    })

    expect(wrapper.vm.getResult()).toStrictEqual(`test2: ${expectedResult}`)
  })

  // https://github.com/vuejs/test-utils/issues/1851
  it('should keep class instances with inherited methods on setData', async () => {
    class Model {
      constructor(readonly id: string) {}
      getId() {
        return this.id
      }
    }
    class Photo extends Model {}

    const wrapper = mount(
      defineComponent({
        template: '<div>{{ slide.photo.getId() }} {{ slide.index }}</div>',
        data() {
          return { slide: { photo: new Photo('a'), index: 1 } }
        }
      })
    )

    await wrapper.setData({ slide: { photo: new Photo('b') } })

    expect(wrapper.vm.slide.photo).toBeInstanceOf(Photo)
    expect(wrapper.text()).toBe('b 1')
  })

  it('should keep File objects on setData', async () => {
    const wrapper = mount(
      defineComponent({
        template: '<div>{{ file?.name }}</div>',
        setup() {
          return { file: ref<File | null>(null) }
        }
      })
    )

    await wrapper.setData({ file: new File(['content'], 'avatar.png') })

    expect(wrapper.vm.file).toBeInstanceOf(File)
    expect(wrapper.text()).toBe('avatar.png')
  })

  it('should keep symbol keys of a plain object replacing null', async () => {
    const wrapper = mount(
      defineComponent({
        template: '<div>{{ range ? [...range].join() : "none" }}</div>',
        data() {
          return { range: null as Iterable<number> | null }
        }
      })
    )

    await wrapper.setData({
      range: {
        *[Symbol.iterator]() {
          yield* [1, 2]
        }
      }
    })

    expect(wrapper.text()).toBe('1,2')
  })

  // https://github.com/vuejs/test-utils/issues/2257
  it('should ignore prototype methods when using setData on objects', async () => {
    const wrapper = mount(
      defineComponent({
        template: '<div />',
        data() {
          return {
            firstArray: [],
            secondArray: []
          }
        }
      })
    )

    await wrapper.setData({
      firstArray: [1, 2],
      secondArray: [3, 4]
    })

    expect(wrapper.vm.$data).toStrictEqual({
      firstArray: [1, 2],
      secondArray: [3, 4]
    })
  })

  it('updates initial data on a component using <script setup>', async () => {
    const wrapper = shallowMount(ScriptSetup, {
      data() {
        return {
          count: 10
        }
      }
    })
    expect(wrapper.html()).toContain('10')
  })

  it('updates nested data returned from setup()', async () => {
    const Component = {
      template: `<div>{{ nested.property }}</div>`,
      setup: () => ({
        nested: ref({
          property: 'initial value'
        })
      })
    }

    const wrapper = mount(Component)

    expect(wrapper.html()).toContain('initial value')

    await wrapper.setData({ nested: { property: 'updated value' } })

    expect(wrapper.html()).toContain('updated value')
  })

  it('updates data on a component using <script setup>', async () => {
    const wrapper = shallowMount(ScriptSetup)
    await wrapper.setData({ count: 20 })
    expect(wrapper.html()).toContain('20')
  })

  it('updates data on a component using setup()', async () => {
    const Component = {
      template: `<div><div v-if="show" id="show">Show</div></div>`,
      setup() {
        return {
          show: ref(false)
        }
      }
    }

    const wrapper = mount(Component)

    expect(wrapper.find('#show').exists()).toBe(false)

    await wrapper.setData({ show: true })

    expect(wrapper.find('#show').exists()).toBe(true)
  })

  it('correctly sets initial array refs data when using <script setup>', async () => {
    const Component = {
      template: `<div><div v-for="item in items" :key="item">{{ item }}</div></div>`,
      setup() {
        const items = ref([])
        return { items }
      }
    }

    const wrapper = shallowMount(Component, {
      data() {
        return {
          items: ['item1', 'item2']
        }
      }
    })

    expect(wrapper.html()).toContain('item1')
    expect(wrapper.html()).toContain('item2')

    await wrapper.setData({ items: ['item3', 'item4'] })

    expect(wrapper.html()).toContain('item3')
    expect(wrapper.html()).toContain('item4')
  })

  it('updates data() property on a mixed-API component that also has setup()', async () => {
    const Component = defineComponent({
      template: `<span>{{ activeStep }}</span>`,
      setup() {
        return { setupValue: ref('from setup') }
      },
      data() {
        return { activeStep: 'A' }
      }
    })

    const wrapper = mount(Component)

    expect(wrapper.text()).toBe('A')

    await wrapper.setData({ activeStep: 'B' })

    expect(wrapper.text()).toBe('B')
  })

  it('updates both data() and setup() properties on a mixed-API component', async () => {
    const Component = defineComponent({
      template: `<span>{{ activeStep }} {{ setupValue }}</span>`,
      setup() {
        return { setupValue: ref('from setup') }
      },
      data() {
        return { activeStep: 'A' }
      }
    })

    const wrapper = mount(Component)

    await wrapper.setData({ activeStep: 'B', setupValue: 'updated setup' })

    expect(wrapper.text()).toBe('B updated setup')
  })
})
