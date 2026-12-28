/**
 * Run SSR tests in node environment
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { ModuleKind, transpileModule } from 'typescript'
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
import { compileScript, parse } from '@vue/compiler-sfc'
import { renderToString as baseRenderToString } from '@vue/server-renderer'
import { renderToString } from '../src'
import Greeting from './vapor/Greeting.vue'

describe('renderToString', () => {
  it('renders an SSR-compiled Vapor SFC with props in Node', async () => {
    expect(typeof window).toBe('undefined')
    expect(typeof document).toBe('undefined')

    expect(
      await renderToString(Greeting, { props: { name: '<Ada & Lin>' } })
    ).toBe('<p>Hello, &lt;Ada &amp; Lin&gt;!</p>')
  })

  it('renders a Vapor SFC with an inline SSR template', async () => {
    const filename = new URL('./vapor/Greeting.vue', import.meta.url)
    const { descriptor } = parse(readFileSync(filename, 'utf8'), {
      filename: 'Greeting.vue'
    })
    const { content } = compileScript(descriptor, {
      id: 'inline-greeting',
      inlineTemplate: true,
      templateOptions: { ssr: true }
    })
    const { outputText } = transpileModule(content, {
      compilerOptions: { module: ModuleKind.CommonJS }
    })
    const exports = {} as { default: typeof Greeting }
    new Function('exports', 'require', outputText)(
      exports,
      createRequire(import.meta.url)
    )

    expect(
      await renderToString(exports.default, { props: { name: '<Ada & Lin>' } })
    ).toBe('<p>Hello, &lt;Ada &amp; Lin&gt;!</p>')
  })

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
})
