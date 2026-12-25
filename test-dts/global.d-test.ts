import {
  KeepAlive,
  Suspense,
  Teleport,
  Transition,
  defineAsyncComponent,
  defineComponent,
  h
} from 'vue'
import { expectError, expectType } from './index'
import { config, mount } from '../src'
import type { Stubs } from '../src'
import GenericSfc from './GenericSfc.vue'

config.global.stubs.RouterLink = true

const Foo = defineComponent({ props: { a: { type: String, required: true } } })
const Functional = (props: { a: string }) => h('div', props.a)

// stubs by definition, mixed with names
const stubs: Stubs = [
  'Foo',
  { component: 'Bar', stub: true },
  { component: Foo, stub: false },
  { component: Functional, stub: Foo },
  { component: GenericSfc, stub: true },
  { component: defineAsyncComponent(async () => Foo), stub: true },
  { component: Teleport, stub: true },
  { component: KeepAlive, stub: true },
  { component: Suspense, stub: true },
  { component: Transition, stub: false }
]
expectType<string>(mount(Foo, { props: { a: '' }, global: { stubs } }).vm.a)
config.global.stubs = stubs

expectError(
  mount(Foo, {
    props: { a: '' },
    // @ts-expect-error stub is required
    global: { stubs: [{ component: Foo }] }
  })
)
