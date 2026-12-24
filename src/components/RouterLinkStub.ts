import { defineComponent, h } from 'vue'

// match return type of router.resolve: RouteLocation & { href: string }
const defaultRoute = {
  path: '/',
  name: undefined as string | undefined,
  redirectedFrom: undefined as object | undefined,
  params: {},
  query: {},
  hash: '',
  fullPath: '/',
  matched: [] as object[],
  meta: {},
  href: '/'
}

// TODO: Borrow typings from vue-router-next
export const RouterLinkStub = defineComponent({
  name: 'RouterLinkStub',

  compatConfig: { MODE: 3 },

  props: {
    to: {
      type: [String, Object],
      required: true
    },
    custom: {
      type: Boolean,
      default: false
    }
  },

  render() {
    // mock reasonable slot props to mimic vue-router's RouterLink,
    // which unwraps the refs returned by useLink
    const children = this.$slots?.default?.({
      route: defaultRoute,
      href: defaultRoute.href,
      isActive: false,
      isExactActive: false,
      navigate: async () => {}
    })
    return this.custom ? children : h('a', undefined, children)
  }
})
