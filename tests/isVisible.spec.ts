import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '../src'
import { defineComponent, ref } from 'vue'

describe('isVisible', () => {
  enableAutoUnmount(afterEach)

  const Comp = {
    template: `<div><span v-show="show" /></div>`,
    props: {
      show: {
        type: Boolean
      }
    }
  }

  it('returns false when element hidden via v-show', () => {
    const wrapper = mount(Comp, {
      attachTo: document.body,
      props: {
        show: false
      }
    })

    expect(wrapper.find('span').isVisible()).toBe(false)
  })

  it('returns true when element is visible via v-show', () => {
    const wrapper = mount(Comp, {
      attachTo: document.body,
      props: {
        show: true
      }
    })

    expect(wrapper.find('span').isVisible()).toBe(true)
  })

  it('returns false when element parent is invisible via v-show', () => {
    const Comp = {
      template: `<div v-show="false"><span /></div>`
    }
    const wrapper = mount(Comp, { attachTo: document.body })

    expect(wrapper.find('span').isVisible()).toBe(false)
  })

  it('allows descendants to override inherited visibility', () => {
    const wrapper = mount(
      {
        template: `
          <div style="visibility: hidden">
            <span>Inherited</span>
            <button style="visibility: visible"><b>Visible</b></button>
          </div>
        `
      },
      { attachTo: document.body }
    )

    expect(wrapper.isVisible()).toBe(false)
    expect(wrapper.get('span').isVisible()).toBe(false)
    expect(wrapper.get('button').isVisible()).toBe(true)
    expect(wrapper.get('b').isVisible()).toBe(true)
  })

  it.each(['display: none', 'opacity: 0'])(
    'keeps a visible child hidden under an ancestor with %s',
    style => {
      const wrapper = mount(
        {
          template: `<div style="${style}"><span style="visibility: visible" /></div>`
        },
        { attachTo: document.body }
      )

      expect(wrapper.get('span').isVisible()).toBe(false)
    }
  )

  it('element becomes hidden reactively', async () => {
    const Comp = {
      template: `<button @click="show = false" /><span v-show="show" />`,
      data() {
        return {
          show: true
        }
      }
    }
    const wrapper = mount(Comp, { attachTo: document.body })

    expect(wrapper.find('span').isVisible()).toBe(true)
    await wrapper.find('button').trigger('click')
    expect(wrapper.find('span').isVisible()).toBe(false)
  })

  it('handles transitions', async () => {
    const Comp = {
      template: `
        <button @click="show = false" />
        <transition name="fade">
          <span class="item" v-show="show">
            Content
          </span>
        </transition>
      `,
      data() {
        return {
          show: true
        }
      }
    }
    const wrapper = mount(Comp, { attachTo: document.body })

    expect(wrapper.find('span').isVisible()).toBe(true)
    await wrapper.find('button').trigger('click')
    expect(wrapper.find('span').isVisible()).toBe(false)
  })

  it('handles transition-group', async () => {
    const Comp = defineComponent({
      template: `
        <div id="list-demo">
          <button @click="add" id="add">Add</button>
          <button @click="remove" id="remove">Remove</button>
          <transition-group name="list" tag="p">
            <span v-for="item in items" :key="item" class="list-item">
              Item: {{ item }}
            </span>
          </transition-group>
        </div>
      `,
      setup() {
        const items = ref([1])
        const add = () => items.value.push(2)
        const remove = () => items.value.splice(1)
        return { add, remove, items }
      }
    })
    const wrapper = mount(Comp)

    expect(wrapper.html()).toContain('Item: 1')
    await wrapper.find('#add').trigger('click')
    expect(wrapper.html()).toContain('Item: 1')
    expect(wrapper.html()).toContain('Item: 2')
    await wrapper.find('#remove').trigger('click')
    expect(wrapper.html()).toContain('Item: 1')
    expect(wrapper.html()).not.toContain('Item: 2')
  })

  it('should take css into account', async () => {
    const style = document.createElement('style')
    style.type = 'text/css'
    document.head.appendChild(style)
    style.sheet!.insertRule('.opacity-0 { opacity: 0; }')

    const wrapper = mount(
      { template: '<div id="my-div" class="opacity-0" />' },
      { attachTo: document.body }
    )

    expect(wrapper.get('#my-div').isVisible()).toBe(false)

    document.head.removeChild(style)
  })

  describe('isVisible with find Component', () => {
    describe('root component has v-show', () => {
      const Hidden = defineComponent({
        template: '<div>hidden</div>'
      })

      const Show = defineComponent({
        template: '<div>show</div>'
      })

      const Root = defineComponent({
        template: '<div><Hidden v-show="false" /><Show /></div>',
        components: {
          Hidden,
          Show
        }
      })

      it('mount: returns false when root has v-show=false', () => {
        const wrapper = mount(Root, { attachTo: document.body })
        const hidden = wrapper.findComponent(Hidden)
        const show = wrapper.findComponent(Show)
        expect(hidden.isVisible()).toBe(false)
        expect(show.isVisible()).toBe(true)
      })

      it('shallowMount: returns false when root has v-show=false', () => {
        const wrapper = mount(Root, {
          attachTo: document.body,
          shallow: true
        })
        const hidden = wrapper.findComponent(Hidden)
        const show = wrapper.findComponent(Show)
        expect(hidden.isVisible()).toBe(false)
        expect(show.isVisible()).toBe(true)
      })
    })

    describe('child component has v-show', () => {
      const Hidden = defineComponent({
        template: '<div v-show="false">hidden</div>'
      })

      const Show = defineComponent({
        template: '<div>show</div>'
      })

      const Root = defineComponent({
        template: '<div><Hidden /><Show /></div>',
        components: {
          Hidden,
          Show
        }
      })

      it('mount: returns false when child has v-show=false', () => {
        const wrapper = mount(Root, { attachTo: document.body })
        const hidden = wrapper.findComponent(Hidden)
        const show = wrapper.findComponent(Show)
        expect(hidden.isVisible()).toBe(false)
        expect(show.isVisible()).toBe(true)
      })

      it('shallowMount: returns true when child has v-show=false, because of shallow mount', () => {
        const wrapper = mount(Root, {
          attachTo: document.body,
          shallow: true
        })
        const hidden = wrapper.findComponent(Hidden)
        const show = wrapper.findComponent(Show)
        expect(hidden.isVisible()).toBe(true)
        expect(show.isVisible()).toBe(true)
      })
    })

    describe('child has two nodes', () => {
      const Foo = defineComponent({
        template: `<div ><span /></div>`
      })

      const Root = defineComponent({
        template: '<Foo v-show="false" />',
        components: {
          Foo
        }
      })

      it('mount: returns false', () => {
        const wrapper = mount(Root, { attachTo: document.body })
        expect(wrapper.isVisible()).toBe(false)
      })

      it('shallowMount: return false', () => {
        const wrapper = mount(Root, {
          attachTo: document.body,
          shallow: true
        })
        expect(wrapper.isVisible()).toBe(false)
      })
    })

    describe('details and summary elements', () => {
      it('DetailContent should be invisible when display:none is applied by style attribute', () => {
        const DetailContent = defineComponent({
          template:
            '<div id="my-div" style="display: none;"><details><summary>Summary</summary></details></div>'
        })

        const wrapper = mount(DetailContent, { attachTo: document.body })
        expect(wrapper.get('#my-div').isVisible()).toBe(false)
        expect(wrapper.find('summary').isVisible()).toBe(false)
        expect(wrapper.find('details').isVisible()).toBe(false)
      })
      it('DetailContent should be visible when summary is visible', () => {
        const DetailContent = defineComponent({
          template: `<details><summary>Summary</summary><div>Content</div></details>`
        })

        const wrapper = mount(DetailContent, { attachTo: document.body })
        expect(wrapper.find('details').isVisible()).toBe(true)
        expect(wrapper.find('summary').isVisible()).toBe(true)
        expect(wrapper.find('div').isVisible()).toBe(false)
      })
      it('DetailContent shouild be visible when summarys child is visible', () => {
        const childContent = defineComponent({
          template: `<details><summary><span>Summary</span></summary></details>`
        })
        const wrapper = mount(childContent, { attachTo: document.body })
        expect(wrapper.find('summary span').isVisible()).toBe(true)
      })
      it('should consider a summary as hidden when nested inside closed details content', () => {
        const NestedSummaryInClosedDetails = defineComponent({
          template: `
            <details>
              <summary>Main summary</summary>
              <div>
                <details>
                  <summary>Nested summary</summary>
                </details>
              </div>
            </details>
          `
        })
        const wrapper = mount(NestedSummaryInClosedDetails, {
          attachTo: document.body
        })
        const summaries = wrapper.findAll('summary')

        expect(summaries[0]!.isVisible()).toBe(true)
        expect(summaries[1]!.isVisible()).toBe(false)
      })
      it('should consider a summary as visible when nested inside open details content', () => {
        const NestedSummaryInOpenDetails = defineComponent({
          template: `
            <details open>
              <summary>Main summary</summary>
              <div>
                <details open>
                  <summary>Nested summary</summary>
                </details>
              </div>
            </details>
          `
        })
        const wrapper = mount(NestedSummaryInOpenDetails, {
          attachTo: document.body
        })
        const summaries = wrapper.findAll('summary')

        expect(summaries[0]!.isVisible()).toBe(true)
        expect(summaries[1]!.isVisible()).toBe(true)
      })
      it('should consider a 1st summary as visible and 2nd as hidden when nested inside closed details content which is applied display: none', () => {
        const NestedSummaryInOpenDetails = defineComponent({
          template: `
            <details>
              <summary>Main summary</summary>
              <div style="display: none;">
                <details>
                  <summary>Nested summary</summary>
                </details>
              </div>
            </details>
          `
        })
        const wrapper = mount(NestedSummaryInOpenDetails, {
          attachTo: document.body
        })
        const summaries = wrapper.findAll('summary')

        expect(summaries[0]!.isVisible()).toBe(true)
        expect(summaries[1]!.isVisible()).toBe(false)
      })
    })
  })
})
