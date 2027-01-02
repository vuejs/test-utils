<script>
import { defineVaporComponent } from 'vue'

export default defineVaporComponent({
  setup() {
    const element = document.createElement('span')
    element.textContent = 'anonymous Vapor'
    return element
  }
})
</script>
