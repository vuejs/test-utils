const cacheStringFunction = <T extends (str: string) => string>(fn: T): T => {
  const cache: Record<string, string> = Object.create(null)
  return ((str: string) => {
    const hit = cache[str]
    return hit || (cache[str] = fn(str))
  }) as any
}

const camelizeRE = /-(\w)/g
export const camelize = cacheStringFunction((str: string): string => {
  return str.replace(camelizeRE, (_, c) => (c ? c.toUpperCase() : ''))
})

export const capitalize = cacheStringFunction((str: string): string => {
  return str.charAt(0).toUpperCase() + str.slice(1)
})

const hyphenateRE = /\B([A-Z])/g
export const hyphenate = cacheStringFunction((str: string): string => {
  return str.replace(hyphenateRE, '-$1').toLowerCase()
})

const hasOwn = (val: object, key: string) =>
  Object.prototype.hasOwnProperty.call(val, key)

const toComparableString = (val: any): string =>
  Object.getPrototypeOf(val) === null &&
  val[Symbol.toPrimitive] == null &&
  typeof val.toString !== 'function' &&
  typeof val.valueOf !== 'function'
    ? Object.prototype.toString.call(val)
    : String(val)

// String() can throw (e.g. a toString that throws): not equal then
const sameString = (a: object, b: object) => {
  try {
    return toComparableString(a) === toComparableString(b)
  } catch {
    return false
  }
}

// compares like v-model does (simplified from @vue/shared)
export function looseEqual(
  a: any,
  b: any,
  seen: Map<object, Set<object>> = new Map()
): boolean {
  if (a === b) return true
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
  }
  if (typeof a === 'symbol' || typeof b === 'symbol') return false
  const aObject = a !== null && typeof a === 'object'
  const bObject = b !== null && typeof b === 'object'
  if (aObject || bObject) {
    if (!aObject || !bObject || Array.isArray(a) !== Array.isArray(b)) {
      return false
    }
    // objects with cycles: a pair compared again is assumed equal
    const pairs = seen.get(a) ?? new Set<object>()
    if (pairs.has(b)) return true
    seen.set(a, pairs.add(b))
    const keys = Object.keys(a)
    return (
      keys.length === Object.keys(b).length &&
      keys.every(key => hasOwn(b, key) && looseEqual(a[key], b[key], seen)) &&
      // tells apart objects without own keys, like URL or RegExp
      (Array.isArray(a) || sameString(a, b))
    )
  }
  return String(a) === String(b)
}

export const enum ShapeFlags {
  ELEMENT = 1,
  FUNCTIONAL_COMPONENT = 2,
  STATEFUL_COMPONENT = 4,
  TEXT_CHILDREN = 8,
  ARRAY_CHILDREN = 16,
  SLOTS_CHILDREN = 32,
  TELEPORT = 64,
  SUSPENSE = 128,
  COMPONENT_SHOULD_KEEP_ALIVE = 256,
  COMPONENT_KEPT_ALIVE = 512,
  COMPONENT = 6
}
