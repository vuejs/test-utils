/*!
 * isElementVisible
 * Adapted from https://github.com/testing-library/jest-dom
 * Licensed under the MIT License.
 */

function isStyleVisible(element: Element, isTarget: boolean) {
  if (!(element instanceof HTMLElement) && !(element instanceof SVGElement)) {
    return false
  }

  const { display, visibility, opacity } = getComputedStyle(element)

  // The target's computed visibility already accounts for inheritance and
  // descendants can explicitly override a hidden ancestor.
  return (
    display !== 'none' &&
    opacity !== '0' &&
    (!isTarget || (visibility !== 'hidden' && visibility !== 'collapse'))
  )
}

/**
 * checks if an element is visible by checking its hidden attribute and parent visibility.
 * @param element
 * @returns boolean
 */
function isElementVisibleByAttribute<T extends Element>(element: T) {
  if (element instanceof HTMLElement && element.hidden) {
    return false
  }

  return true
}

/**
 * checks if an element is hidden by a closed details element.
 * @param element
 * @returns boolean
 */
function isHiddenByClosedDetails<T extends Element>(element: T) {
  const summary = element.closest('summary')
  let parent = element.parentElement

  while (parent) {
    if (parent.nodeName === 'DETAILS' && !(parent as HTMLDetailsElement).open) {
      // If no <summary> ancestor exists, or the <summary> is not a direct child of this <details>,
      // then the content is hidden
      if (!summary || summary.parentElement !== parent) {
        return true
      }
    }
    parent = parent.parentElement
  }

  return false
}

export function isElementVisible<T extends Element>(element: T): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (
      !isStyleVisible(node, node === element) ||
      !isElementVisibleByAttribute(node)
    ) {
      return false
    }
  }
  return !isHiddenByClosedDetails(element)
}
