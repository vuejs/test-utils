import { expectType } from './index'
import { VaporWrapper as PublishedVaporWrapper } from '../dist/src'
import {
  type ComponentMountingOptions,
  type DOMWrapper,
  type VaporWrapper,
  VueWrapper,
  mount,
  shallowMount
} from '../src'
import {
  type Component,
  type ComponentOptions,
  type DefineComponent,
  type DirectiveBinding,
  type SlotsType,
  type VNode,
  defineComponent,
  h
} from 'vue'
import Counter from '../tests/vapor/Counter.vue'
import DiscoveryParent from '../tests/vapor/DiscoveryParent.vue'
import EventRoot from '../tests/vapor/EventRoot.vue'
import GenericVaporSfc from './GenericVaporSfc.vue'
import SlottedGenericSfc from './SlottedGenericSfc.vue'
import SlottedVaporSfc from './SlottedVaporSfc.vue'
import type WrapperLike from '../src/interfaces/wrapperLike'

// No Vue 3.6-only types: published declarations must also work on Vue 3.5.
declare const Component: DefineComponent<{ label: string }>
const vdomOptions: ComponentMountingOptions<typeof Component> = {
  props: { label: 'test' }
}
const vdom = mount(Component, vdomOptions)
expectType<string>(vdom.props('label'))

// Vapor slots accept the same values as VDOM slots, typed by the component.
const vaporOptionsWithSlots = {
  experimentalVapor: true as const,
  props: { label: 'test' },
  slots: { details: 'slot' }
}
expectType<VaporWrapper>(mount(SlottedVaporSfc, vaporOptionsWithSlots))
mount(SlottedVaporSfc, {
  experimentalVapor: true,
  props: { label: 'test' },
  slots: {
    details: [({ count }) => expectType<number>(count), h('b'), Counter]
  }
})
mount(SlottedVaporSfc, {
  experimentalVapor: true,
  props: { label: 'test' },
  slots: {
    // @ts-expect-error A slot is not a number.
    details: 1
  }
})
mount(SlottedVaporSfc, {
  experimentalVapor: true,
  props: { label: 'test' },
  // @ts-expect-error The component has no such slot.
  slots: { missing: 'slot' }
})

const vaporOptionsWithData = {
  experimentalVapor: true as const,
  props: { label: 'test' },
  data: () => ({ count: 1 })
}
// @ts-expect-error Vapor rejects data even when options come from a variable.
mount(Component, vaporOptionsWithData)

const globalWithMocks = {
  provide: { label: 'test' },
  mocks: { $t: () => 'test' }
}
const globalWithMixins = {
  provide: { label: 'test' },
  mixins: [{ methods: { greet: () => 'test' } }]
}
const props = { label: 'test' }

mount(Component, { props, global: globalWithMocks })
mount(Component, { props, global: globalWithMixins })
// @ts-expect-error Vapor rejects mocks even when global comes from a variable.
mount(Component, { experimentalVapor: true, props, global: globalWithMocks })
// @ts-expect-error Vapor rejects mixins even when global comes from a variable.
mount(Component, { experimentalVapor: true, props, global: globalWithMixins })

const wrapper = mount(Component, {
  experimentalVapor: true,
  props: { label: 'test' }
})
expectType<VaporWrapper>(wrapper)
expectType<{ label: string }>(wrapper.props())
expectType<string>(wrapper.props('label'))
// @ts-expect-error The key must be a declared prop.
wrapper.props('missing')
// @ts-expect-error A keyed read must pass its key, even with an explicit type.
wrapper.props<'label'>()

declare const childConstructorArgs: [Element, never, never]
// @ts-expect-error The package only exposes the root constructor.
new PublishedVaporWrapper(...childConstructorArgs)

expectType<VaporWrapper>(
  shallowMount(Component, {
    experimentalVapor: true,
    props: { label: 'test' },
    global: { stubs: { Child: false } }
  })
)
// Discovery intentionally has renderer-specific results rather than promising
// VueWrapper for every component. All other public method shapes still match.
const publicWrapper: Omit<
  typeof vdom,
  'vm' | 'findComponent' | 'getComponent' | 'findAllComponents'
> = wrapper
expectType<string>(publicWrapper.props('label'))
declare const useVapor: boolean
const either = useVapor ? wrapper : vdom
expectType<Promise<void>>(either.setProps({ label: 'shared' }))
expectType<unknown[][] | undefined>(either.emitted('change'))
expectType<Promise<void>>(either.setValue('shared', 'label'))
expectType<string>(either.props('label'))
expectType<Record<string, unknown>>(wrapper.vm)
expectType<unknown>(wrapper.vm.count)
// @ts-expect-error Exposed bindings are unknown, not a full public instance.
expectType<unknown>(wrapper.vm.$el.tagName)
wrapper.setProps({ label: 'new' })
// @ts-expect-error Props are typed.
wrapper.setProps({ label: 1 })
expectType<Record<string, unknown[]>>(wrapper.emitted())
expectType<unknown[][] | undefined>(wrapper.emitted('change'))
expectType<[number][] | undefined>(wrapper.emitted<[number]>('change'))

const runtimeProps = {
  count: { type: Number, default: 1 },
  isActive: Boolean,
  note: String,
  unset: { type: Boolean, default: undefined }
}
const OptionsRoot = defineComponent({ props: runtimeProps })
const optionsRoot = mount(OptionsRoot, { experimentalVapor: true })
const NativeOptionsChild = { __vapor: true as const, props: runtimeProps }
const plainOptionsRoot = mount(NativeOptionsChild, { experimentalVapor: true })
const optionsChild = wrapper.getComponent(NativeOptionsChild)
const mixedChild = wrapper.getComponent({ props: runtimeProps })
for (const optionsWrapper of [
  optionsRoot,
  plainOptionsRoot,
  optionsChild,
  mixedChild
]) {
  const resolved = optionsWrapper.props()
  expectType<number>(resolved.count)
  expectType<boolean>(resolved.isActive)
  expectType<string | undefined>(resolved.note)
  expectType<boolean | undefined>(resolved.unset)
  expectType<number>(optionsWrapper.props('count'))
  expectType<boolean>(optionsWrapper.props('isActive'))
  expectType<string | undefined>(optionsWrapper.props('note'))
  // @ts-expect-error The prop is still possibly undefined.
  expectType<string>(optionsWrapper.props('note'))
  // @ts-expect-error An explicit undefined default overrides Boolean casting.
  expectType<boolean>(optionsWrapper.props('unset'))
  // @ts-expect-error The key does not belong to the component.
  optionsWrapper.props('missing')
}

const emitter = mount(EventRoot, { experimentalVapor: true })
expectType<[number, string][] | undefined>(emitter.emitted('change'))
expectType<[][] | undefined>(emitter.emitted('ready'))
expectType<unknown[][] | undefined>(emitter.emitted('undeclared'))
expectType<Promise<void>>(emitter.emit('change', 1, 'label'))
expectType<Promise<void>>(emitter.emit('ready'))
expectType<Promise<void>>(emitter.emit('undeclared', 1, { label: 'test' }))
// @ts-expect-error Declared events retain their payload types.
emitter.emit('change', 'label', 1)
// @ts-expect-error A required payload argument cannot be omitted.
emitter.emit('change', 1)

const discoveredEmitter = wrapper.getComponent(EventRoot)
expectType<Promise<void>>(discoveredEmitter.emit('change', 42, 'label'))
// @ts-expect-error A required payload argument cannot be omitted.
discoveredEmitter.emit('change', 42)
// @ts-expect-error The second payload argument must be a string.
discoveredEmitter.emit('change', 42, 43)

// Shape of a compiled <script setup vapor> component with defineExpose().
declare const ScriptSetup: (
  props: { label: string },
  ctx: any,
  expose: (exposed: { count: number }) => void
) => any
const exposed = mount(ScriptSetup, {
  experimentalVapor: true,
  props: { label: 'test' }
})
expectType<number>(exposed.vm.count)
// @ts-expect-error Only exposed bindings are typed.
expectType<unknown>(exposed.vm.$el)

// An erased return type no longer distinguishes an SFC from a functional VDOM component.
const erased = wrapper.getComponent(ScriptSetup)
if ('vm' in erased) expectType<number>(erased.vm.count)
for (const child of wrapper.findAllComponents(ScriptSetup)) {
  if ('vm' in child) expectType<number>(child.vm.count)
}
const sfcChild = wrapper.getComponent(Counter)
expectType<number>(sfcChild.vm.count)
// Shared method shapes do not require narrowing, even for ambiguous SFCs.
expectType<{ label: string }>(sfcChild.props())
expectType<string>(sfcChild.props('label'))
expectType<Promise<void>>(sfcChild.setProps({ label: 'shared' }))
expectType<Promise<void>>(sfcChild.setData({ count: 1 }))
expectType<Promise<void>>(sfcChild.setValue(1, 'count'))
expectType<[number][] | undefined>(sfcChild.emitted('change'))
expectType<Promise<void>>(sfcChild.emit('change', 1))
expectType<Record<string, unknown[]>>(sfcChild.emitted())
expectType<[number][] | undefined>(sfcChild.emitted<[number]>('change'))
// @ts-expect-error Vapor vm exposes count, not VDOM internals.
expectType<unknown>(sfcChild.vm.$el)
// @ts-expect-error Shared setProps retains component prop types.
sfcChild.setProps({ label: 1 })
// @ts-expect-error Shared emit retains component event payload types.
sfcChild.emit('change', 'wrong')

// An actual SFC is ambiguous until the wrapper's renderer is narrowed.
const discoveredParent = wrapper.getComponent(DiscoveryParent)
// @ts-expect-error getComponent already guarantees a match.
discoveredParent.exists()
if (discoveredParent instanceof VueWrapper) {
  // @ts-expect-error Narrowing to VDOM must not restore exists().
  discoveredParent.exists()
} else {
  expectType<number>(discoveredParent.getComponent(Counter).vm.count)
  // @ts-expect-error Narrowing to Vapor must not restore exists().
  discoveredParent.exists()
}

declare const NativeCounter: typeof Counter & { __vapor: true }
expectType<VaporWrapper<{ count: number }, { label: string }>>(
  wrapper.findComponent(NativeCounter)
)
const publicChild: Omit<
  typeof vdom,
  'vm' | 'findComponent' | 'getComponent' | 'findAllComponents'
> = wrapper.findComponent(NativeCounter)
expectType<string>(publicChild.props('label'))
const vaporChild = wrapper.getComponent(NativeCounter)
expectType<typeof vaporChild.setProps>(async () => {})
expectType<typeof vaporChild.unmount>(() => {})
expectType<Promise<void>>(vaporChild.emit('change', 1))
// @ts-expect-error Native Vapor child emits retain their payload types.
vaporChild.emit('change', 'wrong')
expectType<{ label: string }>(vaporChild.props())
expectType<string>(vaporChild.props('label'))
// @ts-expect-error The keyed getter infers the declared label type.
expectType<number>(vaporChild.props('label'))
expectType<number>(vaporChild.getComponent(NativeCounter).vm.count)
expectType<string>(vaporChild.findComponent(Component).props('label'))

// An unbranded DefineComponent can also come from a template-only Vapor SFC.
for (const child of vaporChild.findAllComponents(Component)) {
  if (child instanceof VueWrapper) {
    expectType<InstanceType<typeof Component>>(child.vm)
  } else {
    expectType<number>(child.getComponent(NativeCounter).vm.count)
  }
}
expectType<string>(wrapper.getComponent(Component).props('label'))

// A VDOM wrapper returns a Vapor wrapper only when the selector identifies
// the renderer; the runtime matches it by definition through interop.
expectType<VaporWrapper<{ count: number }, { label: string }>>(
  vdom.findComponent(NativeCounter)
)
// vue-tsc identifies real Vapor SFCs, generic ones by their __vapor marker.
expectType<VaporWrapper<{ count: number }, { label: string }>>(
  vdom.findComponent(Counter)
)
expectType<number>(vdom.getComponent(Counter).vm.count)
expectType<string>(vdom.getComponent(Counter).props('label'))
// @ts-expect-error A real Vapor SFC match has no VDOM instance members.
expectType<unknown>(vdom.getComponent(Counter).vm.$el)
expectType<number | undefined>(vdom.findAllComponents(Counter)[0]?.vm.count)
const genericVapor: VaporWrapper<any, any, any> =
  vdom.findComponent(GenericVaporSfc)
void genericVapor
// @ts-expect-error A generic Vapor SFC is not a VDOM VueWrapper.
expectType<VueWrapper>(vdom.findComponent(GenericVaporSfc))
expectType<VueWrapper>(vdom.findComponent(SlottedGenericSfc))
const interopChild = vdom.getComponent(NativeCounter)
expectType<number>(interopChild.vm.count)
expectType<string>(interopChild.props('label'))
// @ts-expect-error getComponent already guarantees a match.
interopChild.exists()
// @ts-expect-error Vapor exposes bindings, not VDOM instance members.
expectType<unknown>(interopChild.vm.$el)
expectType<number | undefined>(
  vdom.findAllComponents(NativeCounter)[0]?.vm.count
)
const vdomLike: WrapperLike = vdom
expectType<number>(vdomLike.getComponent(NativeCounter).vm.count)
expectType<VueWrapper<InstanceType<typeof Component>>>(
  vdom.findComponent(Component)
)
// An untyped import proves no renderer and keeps the VDOM overloads.
const UntypedComponent: any = Component
expectType<VueWrapper<any>>(vdom.findComponent(UntypedComponent))
expectType<VueWrapper<any>[]>(vdomLike.findAllComponents(UntypedComponent))

// Newer vue-tsc declares a Vapor SFC as a constructor whose instance has
// $props; the instance of Vue's defineVaporComponent() has props instead.
declare const VaporSfc: new () => {
  vapor: true
  $props: { label: string }
  exposeProxy: { count: number } | null
  block: Node
}
declare const DefinedVapor: new () => {
  vapor: true
  props: Readonly<{ label: string }>
  exposeProxy: { count: number } | null
}
expectType<VaporWrapper<{ count: number }, { label: string }>>(
  vdom.findComponent(VaporSfc)
)
expectType<number>(vdom.getComponent(VaporSfc).vm.count)
// @ts-expect-error The instance's internal block is not an exposed binding.
expectType<unknown>(vdom.getComponent(VaporSfc).vm.block)
expectType<string>(vdom.findComponent(DefinedVapor).props('label'))
expectType<number>(vdom.findAllComponents(DefinedVapor)[0]!.vm.count)
// @ts-expect-error The key does not belong to the component.
vdom.getComponent(DefinedVapor).props('missing')
expectType<number>(wrapper.getComponent(VaporSfc).vm.count)
expectType<string>(wrapper.getComponent(DefinedVapor).props('label'))

expectType<DOMWrapper<Node>>(wrapper.find({ ref: 'button' }))
expectType<Node>(vaporChild.get({ ref: 'button' }).element)
type CssMatch =
  | VaporWrapper<Record<string, unknown>>
  | VueWrapper
  | DOMWrapper<Element>
expectType<CssMatch>(wrapper.findComponent('.counter'))
expectType<CssMatch[]>(vaporChild.findAllComponents('.counter'))
const cssChild = vaporChild.getComponent('.counter')
expectType<string>(cssChild.text())
// @ts-expect-error CSS can match a functional child without vm.
expectType<unknown>(cssChild.vm)

// Like VDOM name selectors, these types expose stateful wrapper methods even
// though a functional match can return a DOMWrapper at runtime.
const selector = { name: 'Counter' }
const named = wrapper.findComponent(selector)
const namedChild = vaporChild.getComponent(selector)
expectType<string>(named.text())
expectType<string>(namedChild.text())
expectType<unknown>(named.vm)
namedChild.props()
// @ts-expect-error getComponent already guarantees a match.
namedChild.exists()
for (const child of vaporChild.findAllComponents(selector)) {
  expectType<unknown>(child.vm)
  if (!(child instanceof VueWrapper)) {
    expectType<Record<string, unknown>>(child.vm)
    // @ts-expect-error The name does not establish what a Vapor child exposes.
    expectType<number>(child.vm.count)
  }
}

const refSelector = { ref: 'counter' }
const byRef = wrapper.findComponent(refSelector)
expectType<VaporWrapper<Record<string, unknown>> | VueWrapper>(byRef)
const childByRef = vaporChild.getComponent(refSelector)
if (!(childByRef instanceof VueWrapper)) {
  expectType<unknown>(childByRef.vm.count)
}
// @ts-expect-error getComponent already guarantees a match.
childByRef.exists()
// Shared helpers can forward generic selectors without narrowing first.
const findAll = <T>(selector: T) => wrapper.findAllComponents(selector)
expectType<string>(findAll(Counter)[0]!.text())

const PlainChild = {
  name: 'Counter',
  props: { label: { type: String, required: true as const } },
  setup: () => ({ count: 1 }),
  render: () => h('span')
} satisfies ComponentOptions
const plainChild = wrapper.getComponent(PlainChild)
expectType<string>(plainChild.props('label'))
expectType<number>(plainChild.vm.count)
expectType<number>(wrapper.findComponent(PlainChild).vm.count)
for (const child of wrapper.findAllComponents(PlainChild)) {
  expectType<string>(child.props('label'))
}
// @ts-expect-error Only declared prop keys are accepted.
plainChild.props('missing')
// @ts-expect-error Setup bindings are typed, not any.
expectType<string>(plainChild.vm.count)

declare const Functional: (props: { label: string }) => VNode
expectType<DOMWrapper<Node>[]>(wrapper.findAllComponents(Functional))

declare const NativeFunctional: ((props: { label: string }) => HTMLElement) & {
  __vapor: true
}
const functionalRoot = mount(NativeFunctional, {
  experimentalVapor: true,
  props: { label: 'attr' }
})
const functionalChild = wrapper.getComponent(NativeFunctional)
for (const functional of [functionalRoot, functionalChild]) {
  expectType<undefined>(functional.props().label)
  expectType<undefined>(functional.props('label'))
  // @ts-expect-error The getter never returns the fallthrough string.
  expectType<string>(functional.props('label'))
}

declare const DeclaredFunctional: typeof NativeFunctional & {
  props: { label: { type: StringConstructor; required: true } }
}
expectType<string>(wrapper.getComponent(DeclaredFunctional).props('label'))

// A generic SFC with required slots is not assignable to FunctionalComponent.
// Its `__ctx` return type should still resolve to a stateful wrapper.
expectType<unknown[][] | undefined>(
  wrapper.getComponent(SlottedGenericSfc).emitted('select')
)
expectType<Record<string, unknown[]>>(
  wrapper.findComponent(SlottedGenericSfc).emitted()
)

// An explicit extends option rules out a name-only selector, even though it
// does not tell us which renderer mounted the definition.
const Inherited = { extends: { render: () => h('article') } }
const inherited = wrapper.findComponent(Inherited)
inherited.props()
// @ts-expect-error Options may be Vapor; vm is not always a public VDOM instance.
expectType<unknown>(inherited.vm.$el)
for (const child of wrapper.findAllComponents(Inherited)) {
  child.props()
}

// Widened options keep the VDOM API even when the value is a name selector.
const options: ComponentOptions = { name: 'Counter' }
const erasedOptions: Pick<ComponentOptions, 'render'> = options
const byOptions = wrapper.getComponent(options)
expectType<unknown>(byOptions.vm)
byOptions.props()
wrapper.getComponent(erasedOptions).props()

const optionalRender: { name: 'Counter'; render?: () => VNode } = {
  name: 'Counter'
}
expectType<unknown>(wrapper.findComponent(optionalRender).vm)

// A broadly typed definition may also be a functional VDOM component.
declare const AnyComponent: Component
declare const UnknownComponent: unknown
const broad = wrapper.findComponent(AnyComponent)
const unknown = wrapper.getComponent(UnknownComponent)
expectType<string>(broad.text())
expectType<string>(unknown.text())
// @ts-expect-error A functional VDOM match has no vm.
expectType<unknown>(broad.vm)
// @ts-expect-error A functional VDOM match has no props().
unknown.props()
if ('vm' in unknown) {
  unknown.props()
  // @ts-expect-error A Vapor match has no implicit VDOM vm members.
  expectType<unknown>(unknown.vm.$el)
}

// Structural signature: also checks compatibility without Vue 3.6-only imports.
const vaporDirective = (
  el: HTMLElement,
  getter?: () => string,
  arg?: () => string,
  modifiers?: Partial<Record<string, boolean>>
) => {
  el.textContent = `${arg?.()}:${getter?.()}:${modifiers?.strong}`
  return () => {}
}
mount(Component, {
  experimentalVapor: true,
  props: { label: 'test' },
  global: {
    directives: {
      named: vaporDirective,
      inline(el, getter, arg, modifiers) {
        expectType<(() => any) | undefined>(getter)
        expectType<(() => any) | undefined>(arg)
        expectType<Partial<Record<string, boolean>> | undefined>(modifiers)
        el.textContent = getter?.()
      }
    }
  }
})

// VDOM directives keep their existing binding and VNode arguments.
mount(Component, {
  props: { label: 'test' },
  global: {
    directives: {
      inline(_el, binding, vnode, previous) {
        expectType<DirectiveBinding>(binding)
        expectType<VNode>(vnode)
        expectType<VNode | null>(previous)
      },
      object: {
        mounted: (_el, binding) => expectType<DirectiveBinding>(binding)
      }
    }
  }
})

// @ts-expect-error Vapor directives require explicit opt-in.
mount(Component, { global: { directives: { vapor: vaporDirective } } })

// Without experimentalVapor, an invalid option is reported on the option
// itself and the call keeps the VDOM wrapper type.
const wrongProp = mount(Component, {
  props: {
    // @ts-expect-error label is a string.
    label: 1
  }
})
expectType<string>(wrongProp.vm.label)
const wrongStubs = mount(Component, {
  props: { label: 'test' },
  global: {
    // @ts-expect-error stubs is not a number.
    stubs: 1
  }
})
expectType<string>(wrongStubs.vm.label)
const wrongAttachTo = mount(Component, {
  props: { label: 'test' },
  // @ts-expect-error attachTo is not a number.
  attachTo: 42
})
expectType<string>(wrongAttachTo.vm.label)
expectType<string>(mount(Component, {} as any).vm.label)

// With experimentalVapor, unsupported options are reported on the option too.
mount(Component, {
  experimentalVapor: true,
  props: { label: 'test' },
  // @ts-expect-error Vapor does not support data passed to mount().
  data: () => ({ count: 1 })
})
expectType<VaporWrapper>(
  mount(Component, {
    experimentalVapor: true,
    props: { label: 'test' },
    shallow: true,
    global: { stubs: { Child: true } }
  })
)

// Vue's defineVaporComponent() types exposeProxy as an open record when setup
// returns a block without expose(). That does not prove any binding exists.
declare const OpenExposed: new () => {
  vapor: true
  props: { label: string }
  exposeProxy: Record<string, any> | null
}
const openExposed = mount(OpenExposed, {
  experimentalVapor: true,
  props: { label: 'open' }
})
expectType<unknown>(openExposed.vm.anything)
// @ts-expect-error An unproven binding is not callable.
openExposed.vm.nonexistent()

// A union keeps the bindings of each member, constructor or callable.
declare const ConstructorMember: new () => {
  vapor: true
  $props: { label: string }
  exposeProxy: { count: number } | null
}
declare const CallableMember: ((
  props: { label: string },
  ctx: any,
  expose: (exposed: { onlyGeneric: number }) => void
) => any) & { __vapor: true }
declare const EitherMember: typeof ConstructorMember | typeof CallableMember
const eitherMember = mount(EitherMember, {
  experimentalVapor: true,
  props: { label: 'either' }
})
// @ts-expect-error Only one member exposes count.
expectType<number>(eitherMember.vm.count)

// Erased or broad VDOM constructors, and VDOM data named vapor, keep VDOM
// results; only a Vapor instance shape selects the Vapor overload.
declare const ErasedConstructor: new (...args: any[]) => any
declare const BroadComponent: DefineComponent<any, any, any>
const VdomWithVaporData = defineComponent({
  data: () => ({ vapor: true as const }),
  render: () => h('i')
})
expectType<VueWrapper<any>>(vdom.findComponent(ErasedConstructor))
const broadMatch: VueWrapper = vdom.findComponent(BroadComponent)
const dataMatch: VueWrapper = vdom.findComponent(VdomWithVaporData)
expectType<true>(vdom.findAllComponents(VdomWithVaporData)[0]!.vm.vapor)
void [broadMatch, dataMatch]

// VDOM data named like Vapor instance fields does not replace declared slots.
const VdomWithSlotsData = defineComponent({
  slots: Object as SlotsType<{ details: { count: number } }>,
  data: () => ({ vapor: true as const, slots: { cache: true } }),
  render: () => h('i')
})
mount(VdomWithSlotsData, { slots: { details: 'slot' } })
mount(VdomWithSlotsData, {
  // @ts-expect-error The component has no such slot.
  slots: { cache: 'slot' }
})
