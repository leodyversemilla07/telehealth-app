import "@testing-library/jest-dom/vitest"

// jsdom 31 does not implement the HTML Popover API. UI SDK popups render with
// the native `popover` attribute and call showPopover()/hidePopover(); without
// a shim jsdom's UA stylesheet keeps every opened dialog/menu `display: none`.
if (typeof HTMLElement.prototype.showPopover !== "function") {
  const openAttribute = "data-popover-open"
  const popoverStyle = document.createElement("style")
  popoverStyle.textContent =
    "@layer ui-sdk { [popover][data-popover-open] { display: block } }"
  document.head.append(popoverStyle)

  Object.defineProperties(HTMLElement.prototype, {
    showPopover: {
      configurable: true,
      writable: true,
      value(this: HTMLElement) {
        this.setAttribute(openAttribute, "")
      },
    },
    hidePopover: {
      configurable: true,
      writable: true,
      value(this: HTMLElement) {
        this.removeAttribute(openAttribute)
      },
    },
    togglePopover: {
      configurable: true,
      writable: true,
      value(this: HTMLElement, force?: boolean) {
        const shouldOpen = force ?? !this.hasAttribute(openAttribute)
        if (shouldOpen) {
          this.setAttribute(openAttribute, "")
        } else {
          this.removeAttribute(openAttribute)
        }
        return shouldOpen
      },
    },
  })
}

// Mock window.matchMedia for sidebar use-mobile hook
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
})
