/**
 * Run SSR tests in node environment
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest'
import {
  Transition,
  createSSRApp,
  defineComponent,
  h,
  onMounted,
  onServerPrefetch,
  ref
} from 'vue'
import { renderToString as baseRenderToString } from '@vue/server-renderer'
import { renderToString } from '../src'

describe('renderToString', () => {
  it('returns a promise', async () => {
    const Component = defineComponent({
      template: '<div>{{ text }}</div>',
      setup() {
        return { text: 'Text content' }
      }
    })

    const wrapper = await renderToString(Component)

    expect(wrapper).toMatchInlineSnapshot(`"<div>Text content</div>"`)
  })

  it('returns correct html on multi root nodes', async () => {
    const Component = defineComponent({
      template: '<div>foo</div><div>bar</div>'
    })

    const wrapper = await renderToString(Component)

    expect(wrapper).toMatchInlineSnapshot(
      `"<!--[--><div>foo</div><div>bar</div><!--]-->"`
    )
  })

  it('returns correct html with pre-fetched data on server', async () => {
    function fakeFetch(text: string) {
      return Promise.resolve(text)
    }

    const Component = defineComponent({
      template: '<div>{{ text }}</div>',
      setup() {
        const text = ref<string | null>(null)

        onServerPrefetch(async () => {
          text.value = await fakeFetch('onServerPrefetch')
        })

        onMounted(async () => {
          if (!text.value) {
            text.value = await fakeFetch('onMounted')
          }
        })

        return { text }
      }
    })

    const contents = await renderToString(Component)

    expect(contents).toBe('<div>onServerPrefetch</div>')
  })

  it('returns print warning if `attachTo` option is used', async () => {
    const spy = vi.spyOn(console, 'warn').mockReturnValue()

    const Component = defineComponent({
      template: '<div>foo</div>'
    })

    expect(
      await renderToString(Component, {
        // @ts-expect-error `attachTo` property is not allowed
        attachTo: 'body'
      })
    ).toBe('<div>foo</div>')

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith(
      'attachTo option is not available for renderToString'
    )

    spy.mockRestore()
  })

  it('applies a global mock named after an internal instance field', async () => {
    const Component = defineComponent({
      template: '<div>{{ $u.title }}</div>'
    })

    const contents = await renderToString(Component, {
      global: { mocks: { $u: { title: 'mocked' } } }
    })

    expect(contents).toBe('<div>mocked</div>')
  })

  it('does not stub a later render of another app', async () => {
    const Component = defineComponent({
      setup() {
        const transition = h(Transition, () => h('p', 'hi'))
        return () => transition
      }
    })

    await renderToString(Component)

    expect(await baseRenderToString(createSSRApp(Component))).toBe('<p>hi</p>')
  })

  it('is not available in the esm-browser build', async () => {
    // @ts-expect-error the esm-browser build has no type declarations
    const browserBuild = await import('../dist/vue-test-utils.esm-browser.js')

    expect(() =>
      browserBuild.renderToString(defineComponent({ render: () => h('div') }))
    ).toThrow(
      'renderToString is not available in the browser builds of @vue/test-utils'
    )
  })

  it('stubs a component by its definition', async () => {
    const Anonymous = { render: () => h('div', 'anonymous') }
    const Component = defineComponent({ render: () => h(Anonymous) })

    const html = await renderToString(Component, {
      global: { stubs: [{ component: Anonymous, stub: true }] }
    })

    expect(html).toBe('<anonymous-stub></anonymous-stub>')
  })
})
