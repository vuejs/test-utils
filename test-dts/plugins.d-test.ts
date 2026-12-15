import { expectError, expectType } from './index'
import type { ComponentPublicInstance } from 'vue'
import {
  type VaporWrapper,
  type VueWrapper,
  config,
  mount
} from '@vue/test-utils'

interface OptionsI {
  msg: string
}

function PluginWithOptions(
  wrapper: VueWrapper<ComponentPublicInstance>,
  options: OptionsI
) {
  return {}
}

function PluginWithoutOptions(wrapper: VueWrapper<ComponentPublicInstance>) {
  return {}
}

function PluginWithOptionalOptions(
  wrapper: VueWrapper<ComponentPublicInstance>,
  options: OptionsI = { msg: 'hi' }
) {
  return {}
}

function PluginWithOptionalOptions2(
  wrapper: VueWrapper<ComponentPublicInstance>,
  options?: OptionsI
) {
  return {}
}

config.plugins.VueWrapper.install(PluginWithOptions, { msg: 'Hello' })
config.plugins.VueWrapper.install(PluginWithoutOptions)
config.plugins.VueWrapper.install(PluginWithOptionalOptions)
config.plugins.VueWrapper.install(PluginWithOptionalOptions2)
config.plugins.VueWrapper.install(PluginWithOptionalOptions, { msg: 'hello' })
config.plugins.VueWrapper.install(PluginWithOptionalOptions2, { msg: 'hello' })

// uncertain if it is possible to forbid this usage
// expectError(config.plugins.VueWrapper.install(PluginWithoutOptions, {}))
// @ts-expect-error option has the wrong type
expectError(config.plugins.VueWrapper.install(PluginWithOptions, { msg: true }))
// @ts-expect-error option is mandatory
expectError(config.plugins.VueWrapper.install(PluginWithOptions, {}))
// @ts-expect-error option is mandatory
expectError(config.plugins.VueWrapper.install(PluginWithOptionalOptions, {}))
// @ts-expect-error option is mandatory
expectError(config.plugins.VueWrapper.install(PluginWithOptionalOptions2, {}))

config.plugins.VueWrapper.install(wrapper => ({ el: wrapper.vm.$el }))

config.plugins.VaporWrapper.install(wrapper => {
  expectType<VaporWrapper>(wrapper)
  expectType<unknown>(wrapper.vm.$el)
  // @ts-expect-error Vapor callbacks cannot assume $el is a DOM element
  expectError(wrapper.vm.$el.nodeName)
  return { pluginText: () => wrapper.text() }
})

function VaporPluginWithOptions(wrapper: VaporWrapper, { msg }: OptionsI) {
  return { pluginText: () => `${msg}: ${wrapper.text()}` }
}

config.plugins.VaporWrapper.install(VaporPluginWithOptions, { msg: 'Hi' })
// @ts-expect-error option has the wrong type
config.plugins.VaporWrapper.install(VaporPluginWithOptions, { msg: true })
// @ts-expect-error Vapor callbacks cannot require a VDOM public instance
config.plugins.VaporWrapper.install(PluginWithoutOptions)

declare module '@vue/test-utils' {
  interface VaporWrapper<Exposed, Props> {
    pluginText(): string
  }
}

declare const VaporComponent: { __vapor: true }
const root = mount(VaporComponent, { experimentalVapor: true })
expectType<string>(root.pluginText())
expectType<string>(root.getComponent(VaporComponent).pluginText())
