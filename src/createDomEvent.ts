import type {
  DomEvent,
  DomEventName,
  DomEventNameWithModifier,
  KeyName,
  Modifier
} from './constants/dom-events'
import domEvents, {
  codesByKeyName,
  ignorableKeyModifiers,
  keyCodesByKeyName,
  keysByKeyName,
  mouseKeyModifiers,
  systemKeyModifiers
} from './constants/dom-events'
import { isObject } from './utils'

// plain objects and arrays, not elements, windows or wrappers
const isPlainObject = (value: unknown) =>
  Array.isArray(value) ||
  (isObject(value) && Object.getPrototypeOf(value) === Object.prototype)

interface TriggerOptions {
  code?: string
  key?: string
  keyCode?: number
  [custom: string]: any
}

interface EventParams {
  eventType: DomEventName
  modifiers: KeyName[]
  options?: TriggerOptions
}

/**
 * Groups modifiers into lists
 */
function generateModifiers(modifiers: KeyName[], isOnClick: boolean) {
  const keyModifiers: KeyName[] = []
  const systemModifiers: Modifier[] = []

  for (const modifier of modifiers) {
    // addEventListener() options, e.g. .passive & .capture, that we dont need to handle
    if (ignorableKeyModifiers.includes(modifier)) {
      continue
    }
    // modifiers that require special conversion
    // if passed a left/right key modifier with onClick, add it here as well.
    if (
      systemKeyModifiers.includes(
        modifier as Exclude<typeof modifier, KeyName>
      ) ||
      (mouseKeyModifiers.includes(
        modifier as Exclude<typeof modifier, KeyName>
      ) &&
        isOnClick)
    ) {
      systemModifiers.push(modifier as Modifier)
    } else {
      keyModifiers.push(modifier)
    }
  }

  return {
    keyModifiers,
    systemModifiers
  }
}

function getEventProperties(eventParams: EventParams) {
  const { modifiers } = eventParams
  let { eventType, options = {} } = eventParams

  const isOnClick = eventType === 'click'

  const { keyModifiers, systemModifiers } = generateModifiers(
    modifiers,
    isOnClick
  )

  if (isOnClick) {
    // if it's a right click, it should fire a `contextmenu` event
    if (systemModifiers.includes('right')) {
      eventType = 'contextmenu'
      options = { ...options, button: 2 }
      // if its a middle click, fire a `mouseup` event
    } else if (systemModifiers.includes('middle')) {
      eventType = 'mouseup'
      options = { ...options, button: 1 }
    }
  }

  const meta: DomEvent = domEvents[eventType] || {
    eventInterface: 'Event',
    cancelable: true,
    bubbles: true
  }

  // convert `shift, ctrl` to `shiftKey, ctrlKey`
  // allows trigger('keydown.shift.ctrl.n') directly
  const systemModifiersMeta = systemModifiers.reduce(
    (all: Record<string, boolean>, key) => {
      all[`${key}Key`] = true
      return all
    },
    {}
  )

  // get the keyCode for backwards compat
  const [keyModifier] = keyModifiers
  const keyCode =
    (keyModifier && keyCodesByKeyName[keyModifier]) ||
    (options && (options.keyCode || options.code))

  const eventProperties = {
    ...systemModifiersMeta, // shiftKey, metaKey etc
    ...options, // What the user passed in as the second argument to #trigger
    bubbles: meta.bubbles,
    cancelable: meta.cancelable,
    // Any derived options should go here
    keyCode,
    code:
      options.code || (keyModifier && codesByKeyName[keyModifier]) || keyCode,
    // if we have a `key`, use it, otherwise dont set anything (allows user to pass custom key)
    ...(keyModifier ? { key: keysByKeyName[keyModifier] || keyModifier } : {})
  }

  return {
    eventProperties,
    meta,
    eventType
  }
}

function createEvent(eventParams: EventParams) {
  const { eventProperties, meta, eventType } = getEventProperties(eventParams)

  // user defined eventInterface
  const eventInterface = meta.eventInterface as keyof Window
  const metaEventInterface = window[eventInterface] as Event

  const SupportedEventInterface =
    typeof metaEventInterface === 'function' ? metaEventInterface : window.Event

  try {
    return new SupportedEventInterface(
      eventType,
      // event properties can only be added when the event is instantiated
      // custom properties must be added after the event has been instantiated
      eventProperties
    )
  } catch {
    // event constructors reject plain objects for some properties, like
    // `dataTransfer`, `touches` or `relatedTarget`: create the event without
    // the rejected ones and define them afterwards
    const init: Record<string, unknown> = { ...eventProperties }
    const isRejected = (key: string, value: unknown) => {
      try {
        return !new SupportedEventInterface(eventType, { [key]: value })
      } catch {
        return true
      }
    }
    const rejected = Object.entries(init).filter(
      ([key, value]) => isPlainObject(value) && isRejected(key, value)
    )
    rejected.forEach(([key]) => delete init[key])
    const event = new SupportedEventInterface(eventType, init)
    rejected.forEach(([key, value]) =>
      Object.defineProperty(event, key, {
        value,
        configurable: true,
        enumerable: true,
        writable: true
      })
    )
    return event
  }
}

function createDOMEvent(
  eventString: DomEventNameWithModifier | string,
  options?: TriggerOptions
) {
  // split eventString like `keydown.ctrl.shift` into `keydown` and array of modifiers
  const [eventType, ...modifiers] = eventString.split('.')

  const eventParams: EventParams = {
    eventType: eventType as DomEventName,
    modifiers: modifiers as KeyName[],
    options
  }
  const event: Event & TriggerOptions = createEvent(eventParams)
  const eventPrototype = Object.getPrototypeOf(event)

  // attach custom options to the event, like `relatedTarget` and so on.
  if (options) {
    Object.keys(options).forEach(key => {
      const propertyDescriptor = Object.getOwnPropertyDescriptor(
        eventPrototype,
        key
      )
      const canSetProperty = !(
        propertyDescriptor && propertyDescriptor.set === undefined
      )
      if (canSetProperty) {
        // unlike an assignment, `Reflect.set` does not throw on read-only
        // properties inherited from `UIEvent` or `Event`, like `detail`
        Reflect.set(event, key, options[key])
      }
    })
  }
  return event
}

export {
  TriggerOptions,
  createDOMEvent,
  codesByKeyName,
  keyCodesByKeyName,
  KeyName
}
