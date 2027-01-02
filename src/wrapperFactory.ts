import type {
  App,
  ComponentInternalInstance,
  ComponentPublicInstance,
  VNode
} from 'vue'
import type { DOMWrapper as DOMWrapperType } from './domWrapper'
import type { VueWrapper as VueWrapperType } from './vueWrapper'
import type { VaporWrapper } from './vaporWrapper'
import {
  type ObservedChild,
  type ObservedVaporInstance,
  getObservedChildren
} from './emit'
import { isVaporInstance } from './utils/getRootNodes'

export enum WrapperType {
  DOMWrapper,
  VueWrapper,
  VaporWrapper
}

type DOMWrapperFactory = <T extends Node>(
  element: T | null | undefined,
  subTree?: VNode
) => DOMWrapperType<T>
type VueWrapperFactory = <T extends ComponentPublicInstance>(
  app: App | null,
  vm: T,
  setProps?: (props: Record<string, unknown>) => void
) => VueWrapperType<T>
type VaporWrapperFactory = (
  container: Element,
  child: ObservedVaporInstance,
  descendants: ReadonlyMap<number, ObservedChild> | undefined
) => VaporWrapper<unknown>

const factories: {
  [WrapperType.DOMWrapper]?: DOMWrapperFactory
  [WrapperType.VueWrapper]?: VueWrapperFactory
  [WrapperType.VaporWrapper]?: VaporWrapperFactory
} = {}

export function registerFactory(
  type: WrapperType.DOMWrapper,
  fn: DOMWrapperFactory
): void
export function registerFactory(
  type: WrapperType.VueWrapper,
  fn: VueWrapperFactory
): void
export function registerFactory(
  type: WrapperType.VaporWrapper,
  fn: VaporWrapperFactory
): void
export function registerFactory(type: WrapperType, fn: any): void {
  factories[type] = fn
}

export const createDOMWrapper: DOMWrapperFactory = (element, subTree) =>
  factories[WrapperType.DOMWrapper]!(element, subTree)
export const createVueWrapper: VueWrapperFactory = (app, vm, setProps) =>
  factories[WrapperType.VueWrapper]!(app, vm, setProps)
export const createVaporChildWrapper: VaporWrapperFactory = (...args) =>
  factories[WrapperType.VaporWrapper]!(...args)

export function createVdomChildWrapper(component: ComponentInternalInstance) {
  const { proxy, vnode, subTree } = component
  if (proxy) return createVueWrapper(null, proxy)

  // Functional components have rendered DOM but no public instance.
  return createDOMWrapper(vnode.el as Element, subTree)
}

export function wrapComponent(
  component: ObservedChild,
  container?: Element,
  index?: ReadonlyMap<number, ObservedChild>
) {
  if (!isVaporInstance(component)) return createVdomChildWrapper(component)
  const app = component.appContext.app
  // Without DevTools the child still resolves; only its own lookups need the index.
  return createVaporChildWrapper(
    container ?? app._container,
    component,
    index ?? getObservedChildren(app)
  )
}
