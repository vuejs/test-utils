# Vue Test Utils

Component testing utils for Vue 3.

## Languages

[🇫🇷 French version of this README.md](https://github.com/vuejs/test-utils/tree/main/docs/fr/README.md)

## Installation and Usage

- yarn: `yarn add @vue/test-utils --dev`
- npm: `npm install @vue/test-utils --save-dev`

Get started with the [documentation](https://test-utils.vuejs.org/).

## Experimental Vapor mounting

Compiled `<script setup vapor>` components can opt in to DOM mounting on Vue 3.6
(currently tested on RC.21) using Vue's ESM builds:

```ts
import { mount } from '@vue/test-utils'
import Counter from './Counter.vue'

const wrapper = mount(Counter, {
  experimentalVapor: true,
  props: { label: 'Count' }
})
expect(wrapper.get('button').text()).toBe('Count:0')
await wrapper.get('button').trigger('click')
expect(wrapper.emitted('change')).toEqual([[1]])
wrapper.unmount()
```

`experimentalVapor: true` mounts the component as the root of a native
`createVaporApp`. Pure Vapor trees need no plugin. If the tree also renders VDOM
components, pass `global: { plugins: [vaporInteropPlugin] }` just as you would
install the plugin in your app. Test Utils never installs interop automatically.

To opt in across a test suite that mounts mixed trees, add the plugin in a test
setup file (registered in Vitest's `test.setupFiles`, for example):

```ts
// tests/setup.ts
import { config } from '@vue/test-utils'
import { vaporInteropPlugin } from 'vue'

config.global.plugins.push(vaporInteropPlugin)
```

The returned `VaporWrapper` supports CSS-based DOM assertions/interactions and
manual or automatic unmounting. `vm` contains only unwrapped `defineExpose()` bindings (an empty object
without `defineExpose`), typed from `defineExpose()` for `<script setup vapor>`
components and as `Record<string, unknown>` otherwise. It is not a
`ComponentPublicInstance` and does not expose implicit setup state. The mounted
root wrapper queries only the mount container. If an ancestor renders a child
inside `<Teleport>`, the discovered child wrapper can query its own DOM at the
target. A wrapper for the component that declares `<Teleport>` does not query
content moved outside its own rendered roots.

When moving a test to Vapor, use these APIs in place of public instance access:

- `wrapper.vm.$emit('change', 1)` → `await wrapper.emit('change', 1)`
- `await wrapper.vm.$nextTick()` → `await nextTick()` (import `nextTick` from `vue`)
- `wrapper.vm.label` → `wrapper.props('label')` to read a declared prop

Pass initial props to `mount()` and update the mounted root with
`await wrapper.setProps(...)`. On the root and discovered Vapor children,
`props()` and `props('key')` read the wrapped component's current resolved props,
including defaults and Boolean casting, without fallthrough attrs. These reads
require a Vue development build or a production build with DevTools enabled.
Without DevTools support, Vue does not expose the root instance and prop reads
throw.

On a mounted Vapor root or discovered Vapor child, `await wrapper.setValue(value)`
emits `update:modelValue` and waits for Vue to update. Pass the model prop name
for a named model, for example `await picker.setValue(23, 'day')` emits
`update:day`. This uses the same DevTools requirement as `emit()` and works
even if the component renders no input. To interact with a native form control,
call `setValue()` on its DOM wrapper instead.

Native Vapor mounts do not accept `mount({ data })`. On Vapor wrappers,
`setData()` is marked deprecated and always throws.
For initial state, read a prop or injected value during setup. For example, in
`<script setup vapor>`:

```ts
import { inject, ref } from 'vue'

const props = defineProps({ initial: Number })
const count = ref(props.initial ?? inject('seed', 2))
```

Pass `props: { initial: 7 }` to `mount()`, or omit the prop and pass
`global: { provide: { seed: 7 } }`. Calling `setProps({ initial: 8 })` later
updates the prop without reinitializing `count`.

For later changes, prefer a DOM interaction or an existing public method on
`wrapper.vm`. Write to an exposed ref only if it is writable and already part
of the component's public API, and await `nextTick()` before asserting the DOM.

`emitted()` records component emits per Vapor instance, including emits during
setup and before child lookup. For native DOM events, the mounted wrapper
listens only on the single root element present at mount. A child wrapper
listens on the single root element present at lookup. If the child replaces
that element, look up the child again to record events on its new root.
Names declared in `emits` are recorded only as component
emits, so a declared `click` does not also record the DOM click.
It requires Vue's development build or a production bundler build with
`__VUE_PROD_DEVTOOLS__` enabled. If the DevTools hook is unavailable at mount,
`emitted()` throws.

Use `await wrapper.emit(eventName, ...args)` to dispatch a component event from
the mounted Vapor root or a discovered Vapor child. Vue calls the component's
listener, `emitted()` records the event on that wrapper, and the promise resolves
after Vue's next tick. `emit()` throws if Vue does not expose the instance, as in
a production build without DevTools enabled.

On native Vapor root and child wrappers, component discovery matches descendants
by exact component definition or by name, for example
`findComponent({ name: 'MyCounter' })`. Name selectors accept PascalCase,
camelCase and kebab-case. They use the component's own name (including the
inferred SFC name) first. For unnamed components, lookup can use a local or
global registration alias or a `<script setup>` import alias. An alias matches
the component definition in the relevant registry or setup bindings, regardless
of the tag used to render the instance. Inlined templates can omit import
bindings, and native Vapor slot outlets don't expose the slot provider for alias
lookup.

`findComponent({ ref: 'counter' })` and `getComponent({ ref: 'counter' })`
look up a component template ref owned by the current wrapper. A ref inside
`v-for` selects the first matching component in DOM order. A DOM node ref does
not match a component. `findAllComponents` does not accept ref selectors.

Use `find({ ref: 'button' })` or `get({ ref: 'button' })` for a DOM template ref
owned by the current wrapper. These methods ignore refs to component instances
and use the first entry of a `v-for` ref. DOM ref queries require the same
DevTools-enabled Vue build as component discovery; CSS DOM queries do not.

All three component discovery methods also accept a CSS string such as
`'.counter'`. CSS matches component root elements, not elements nested inside
them. A multi-root Vapor child can match any of its element roots. A root
`v-for` or slot outlet does not make its rendered elements CSS matches for the
parent component, except when `<Transition>` flattens a slot into a root element.
When descendants share a matching root, the outermost descendant wins for that
element. Each matched component is returned once, ordered by its first matching
root element. Unlike regular `VueWrapper` CSS discovery, a native Vapor wrapper
never matches the component it wraps, even on a mounted root.

A child wrapper searches only its own subtree, not itself or its siblings.
Install `vaporInteropPlugin` in `global.plugins` to render and discover VDOM
descendants. `findComponent(Child)`
returns the first live match or an empty wrapper; `getComponent(Child)` returns
the same match or throws.
`findAllComponents(Child)` returns one wrapper per live match, or `[]` if there
are no matches. Matches follow their current DOM position, with outer components
first when they share a root. An empty block can still have a DOM anchor.
Matches in another DOM tree, such as content teleported out of a detached mount,
come after matches in the wrapper's own tree. Further trees follow the mount
notification order of their first match. Matches with no DOM position come last,
in mount notification order. Children inside an enabled Teleport use their
position at the destination, which can differ from VDOM's template order.
Deactivated KeepAlive subtrees are excluded until reactivation. Both `mount()`
and Vapor component matches return a `VaporWrapper`. Each wrapper scopes DOM
queries to its component, provides an exposed-only `vm`, and reports its own
events via `emitted()`.
Only the mount root supports `setProps()` and `unmount()`; both methods throw
when called on a child wrapper. VDOM matches return
the usual `VueWrapper` (or `DOMWrapper` for a functional component), without
mount-root controls. Discovery requires the same DevTools-enabled build as
`emitted()`.
Typed definitions return renderer-specific wrappers where the types identify the
renderer. Ambiguous SFCs and options return a union: common method shapes are
callable without narrowing, but unsupported Vapor operations still throw and
`vm` does not promise VDOM internals. For an ambiguous discovery result,
narrow with `child instanceof VueWrapper` before chaining component discovery:
the two renderers have different selector overloads.

Name selectors cannot infer exposed bindings. To match VDOM discovery's API,
the types for `{ name }` and `ComponentOptions` selectors expose `vm` and
`props()`. A name lookup that matches a functional VDOM component still returns
a `DOMWrapper` with neither at runtime. Broad selector types such as `Component`
and `unknown` can include `DOMWrapper` in their return types. Check `'vm' in child`
before using component-only methods when a functional match is possible.

Mounting-option mixins/mocks and SSR are unsupported. Defaults set in
`config.global` for VDOM tests (mocks, mixins, object directive stubs and
`renderStubDefaultSlot`) are ignored for Vapor mounts without changing those
defaults for VDOM mounts. The first Vapor mount that ignores user-set defaults
logs a one-time warning listing them. Existing VDOM mounting remains compatible
with Vue 3.5.

With a Vue **development** build, native Vapor mounts inherit component stubs from
`config.global.stubs`. A per-mount `global.stubs` entry with the same key replaces
the default for that mount, or skips it when set to `false`. If the Vue build
does not support Vapor stubbing, native mounts skip inherited stubs
with a one-time warning. Per-mount stubs and shallow mounts still require that
support. Native mounts also support `shallow: true` or
`shallowMount(Component, { experimentalVapor: true })`. If an alias does not
match, use the component's definition name. VTU cannot distinguish two aliases
of the same definition in the same parent. Use `false` to keep a child real in a
shallow mount. From either wrapper, find a stub by the original child definition
rather than the replacement, including below a Vapor boundary. A custom VDOM stub
used in Vapor requires `vaporInteropPlugin`.

Both VDOM and native Vapor mounts stub `<Transition>` and `<TransitionGroup>`
by default, including inside Vapor descendants of VDOM mounts. Use the
`transition` and `transition-group` keys in `global.stubs` to replace the
default stubs or set them to `false` to keep the real transitions. Generated
transition stubs keep their default slots in both renderers.

VDOM-rooted mounts honor `global.renderStubDefaultSlot` for generated stubs
inside Vapor descendants too. Native mounts do not support that option.
VTU generates stubs for children rendered by Vapor without calling
`config.plugins.createStubs`, including when the root uses VDOM. To supply a
replacement on that path, provide a component in the stub entry.

**Custom directives on native Vapor mounts.** To make an app-level `v-focus`
do nothing in one test, register a no-op for that mount:

```ts
mount(Form, {
  experimentalVapor: true,
  global: { directives: { focus: () => {} } }
})
```

`global.directives` accepts Vapor functions `(el, getter, arg, modifiers)` and
rejects VDOM directive objects such as `{ mounted() {} }`. A component-local
registration takes precedence over the app registration. A `vFocus` imported
in `<script setup vapor>` bypasses the registry entirely. To replace that
import in Vitest, mock its module, for example
`vi.mock('./focus', () => ({ vFocus: () => {} }))` for a named export. This
replaces every use of that import in the test, even under a different name.

With a Vue development build, native Vapor mounts also accept
`global.stubs: { vFocus: true }` to turn an app-level or component-local `focus`
registration into a no-op. Use a Vapor directive function instead of `true` to
provide a per-mount replacement. In `config.global.stubs`, use `true` for a
no-op or `{ vapor: replacement }` for a Vapor-only function. Bare functions in
shared config keep their VDOM calling convention. Per-mount entries with the
same key replace defaults, and `false` opts out. Native mount options reject
VDOM directive objects. As with VDOM, stubbing does not replace a directive the template
uses directly from a `<script setup>` import.

Installing `vaporInteropPlugin` on a native mount does not enable `global.mocks`
or `global.mixins`. An ordinary VDOM mount can still mock a template's `$t`:

```ts
import { mount } from '@vue/test-utils'

const wrapper = mount(
  { template: '<p>{{ $t("hello") }}</p>' },
  { global: { mocks: { $t: (key: string) => `test:${key}` } } }
)
expect(wrapper.text()).toBe('test:hello')
```

For a native Vapor component, replace a dependency its setup reads. For example,
inject a translation function in `Greeting.vue`:

```vue
<script setup vapor lang="ts">
import { inject } from 'vue'

const t = inject<(key: string) => string>('translate')!
</script>

<template>
  <p>{{ t('hello') }}</p>
</template>
```

```ts
import { mount } from '@vue/test-utils'
import Greeting from './Greeting.vue'

const wrapper = mount(Greeting, {
  experimentalVapor: true,
  global: { provide: { translate: (key: string) => `test:${key}` } }
})
expect(wrapper.text()).toBe('test:hello')
```

If setup imports a composable directly, mock its module (for example, with
Vitest's `vi.mock`). Native Vapor components run setup without merging or
applying Options API options, so `global.mixins` cannot add `data`, methods,
or Options API hooks. Put shared behavior in a composable and test it with
controlled inputs, such as a ref passed as an argument or a service supplied
through `global.provide` if the composable injects it.

### Extending native Vapor wrappers

Register extensions before mounting with `config.plugins.VaporWrapper.install()`.
The callback receives a `VaporWrapper` for either the mounted root or a child
found by a component query. Use the wrapper's DOM queries to stay within its
scope and handle multiple roots. Vapor's `vm` does not provide VDOM APIs such
as `vm.$el`.

```js
import { config } from '@vue/test-utils'

config.plugins.VaporWrapper.install(wrapper => ({
  // Use simple, fixed test IDs such as "checkout".
  getByTestId: id => wrapper.get(`[data-testid="${id}"]`)
}))
```

VDOM wrappers and DOM query results still use their own `VueWrapper` and
`DOMWrapper` registries. These wrapper extensions are separate from
`global.plugins`, which installs Vue app plugins. In TypeScript, augment
`VaporWrapper` in `@vue/test-utils` to declare added methods for roots and children.

### Testing slots in a native Vapor component

Pass `slots` to `mount()` as for a VDOM component. The wrapper still targets the
component under test. A Vapor component, or a function returning DOM nodes or
Vapor components, needs no plugin. Strings, VNodes (`h()`) and VDOM components
render through VDOM, so they need `vaporInteropPlugin` in `global.plugins`.
Without it, `mount()` throws for these values. A function is only checked when
its slot renders. A function can't mix DOM nodes or Vapor components with VNodes
or text: pass an array of functions instead.

For example, if `Card` has default, `title`, and `details` slots and a button
that increments the `count` it passes to `details`:

```ts
import { mount } from '@vue/test-utils'
import { h, vaporInteropPlugin } from 'vue'
import Card from './Card.vue'

const wrapper = mount(Card, {
  experimentalVapor: true,
  slots: {
    default: '<p>Default content</p>',
    title: 'My card',
    details: ({ count }) => h('span', { 'data-test': 'count' }, count)
  },
  global: { plugins: [vaporInteropPlugin] }
})
expect(wrapper.get('[data-test="count"]').text()).toBe('0')
await wrapper.get('button').trigger('click')
expect(wrapper.get('[data-test="count"]').text()).toBe('1')
```

To write slots as a template without interop, mount a compiled Vapor test parent:

```vue
<!-- CardHarness.vue -->
<script setup vapor>
import Card from './Card.vue'
</script>

<template>
  <Card>
    <p>Default content</p>
    <template #title>My card</template>
    <template #details="{ count }">
      <span data-test="count">{{ count }}</span>
    </template>
  </Card>
</template>
```

```ts
import { mount } from '@vue/test-utils'
import CardHarness from './CardHarness.vue'

const wrapper = mount(CardHarness, { experimentalVapor: true })
expect(wrapper.get('[data-test="count"]').text()).toBe('0')
await wrapper.get('button').trigger('click')
expect(wrapper.get('[data-test="count"]').text()).toBe('1')
```

The wrapper targets `CardHarness`, and `Card` is its child. The compiled slot
template updates when `Card` changes the scoped slot prop.

### Configuring the Vapor runtime and interop

Vapor is only included in Vue's ESM builds. In jsdom or happy-dom, Vitest loads
the Node (CommonJS) builds of Vue and Test Utils, which have no Vapor support.
Importing a Vapor SFC then fails before Test Utils runs with
`TypeError: defineVaporComponent is not a function`. If only Test Utils still
loads its CommonJS build, `mount()` throws
`experimentalVapor requires a Vue 3.6 ESM build exporting createVaporApp`.
Point Vitest to the ESM builds and inline dependencies so integrations such as
Pinia and Vue Router also use the Vue alias. If Vitest leaves an integration
external, it can load Vue through Node and bypass the alias. Components may
render correctly at first but fail to rerender when state from that integration
changes, even in VDOM tests:

```ts
// vitest.config.ts
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: [
      {
        find: /^@vue\/test-utils$/,
        replacement: fileURLToPath(
          new URL(
            './node_modules/@vue/test-utils/dist/vue-test-utils.esm-bundler.mjs',
            import.meta.url
          )
        )
      },
      { find: /^vue$/, replacement: 'vue/dist/vue.esm-bundler.js' },
      {
        find: /^@vue\/(runtime-dom|runtime-core|reactivity|shared)$/,
        replacement: '@vue/$1/dist/$1.esm-bundler.js'
      }
    ]
  },
  test: {
    environment: 'jsdom',
    server: { deps: { inline: true } }
  }
})
```

VDOM components rendering Vapor children can be mounted without
`experimentalVapor` by installing `vaporInteropPlugin` in `global.plugins`.
DOM assertions, `setProps` and `emitted` work on the VDOM wrapper.
`findComponent`, `getComponent` and `findAllComponents` find a Vapor child by
its component definition, name or CSS selector. `findComponent` and
`getComponent` also resolve the wrapper's own template refs to a Vapor child.
They return a Vapor wrapper whose `vm` holds only the child's `defineExpose`
bindings. With a Vue development build or a production
build with DevTools enabled, they also find components of either renderer
inside a Vapor child, ordered by DOM position as on a native Vapor wrapper.
The VDOM tree around that child still follows VNode order. Without DevTools
they only find Vapor children rendered directly by VDOM, and lookups and `emitted()` on those children throw. A stubbed Vapor
child rendered by VDOM is a VDOM stub, so the lookup returns the stub's
`VueWrapper`. One rendered by a Vapor parent is a Vapor stub and returns a
Vapor wrapper.

## Coming from Vue 2 + Test Utils v1?

[Check the migration guide](https://test-utils.vuejs.org/migration/). It's still a work in progress. If you find a problem or something that doesn't work that previously did in Vue Test Utils v1, please open an issue.

## Documentation

See the [docs](https://test-utils.vuejs.org/).

## Development

Get started by running `pnpm install`. You can run the jsdom tests (including Node-only SSR tests) with `pnpm test`.

To run tests in Chromium using Vitest Browser Mode, install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:browser`. Add `--run` to either test command for a single run instead of watch mode.

## Releasing

Releases are published to npm from GitHub Actions using npm trusted publishing.
Publishing with npm tokens is disabled, so a release requires:

- write access to the `vuejs/test-utils` repository
- the release commit to be on `main`
- `package.json` to contain the version being released
- approval from a maintainer with access to the `npm-publish` GitHub environment

To cut a release, push a version tag from `main`:

```sh
git checkout main
git pull
git tag v2.x.y
git push origin v2.x.y
```

Pushing a `v*` tag starts the release workflow.
The workflow builds the package, pauses for approval in the `npm-publish` environment,
then publishes `@vue/test-utils` to npm after approval.
The person who pushed the tag cannot self-approve the publish step.

## Contributing Docs

All the documentation files can be found in `docs`. It contains the English markdown files while translation(s) are stored in their corresponding `<lang>` sub-folder(s):

- [`fr`](https://github.com/vuejs/test-utils/tree/main/docs/fr): French translation.

Besides that, the `.vitepress` sub-folder contains the config and theme, including the i18n information.

- `pnpm docs:dev`: Start the docs dev server.
- `pnpm docs:build`: Build the docs.

To add or maintain the translations, we follow the [Vue Ecosystem Translation Guidelines](https://github.com/vuejs-translations/guidelines/blob/main/README_ECOSYSTEM.md).

- `pnpm docs:translation:status [<lang>]`: Show the translation status for your language. If you don't specify a language, it will show the status for all languages.
- `pnpm docs:translation:compare <lang>`: Compare the docs with the latest checkpoint for your language.
- `pnpm docs:translation:update <lang> [<commit>]`: Update the checkpoint for your language. The checkpoint will be set by the latest commit hash. However, you can also specify a commit hash manually.
