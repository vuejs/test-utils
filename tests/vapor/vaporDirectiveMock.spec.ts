import { afterEach, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '../../src'
import DirectiveSources from './DirectiveSources.vue'

vi.mock('./labelDirective', () => ({
  vLabel: (el: Element) => {
    el.textContent = 'Mocked'
  }
}))

enableAutoUnmount(afterEach)

test('a module mock replaces each use of the imported Vapor directive', () => {
  const wrapper = mount(DirectiveSources, {
    experimentalVapor: true,
    global: { directives: { appLabel: () => {} } }
  })

  // Both the local alias and the direct template binding use the mocked export.
  expect(wrapper.findAll('p').map(p => p.text())).toEqual([
    '',
    'Mocked',
    'Mocked'
  ])
})
