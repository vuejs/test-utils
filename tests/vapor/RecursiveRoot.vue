<script setup vapor lang="ts">
defineOptions({
  directives: {
    leaf(el: Element) {
      el.setAttribute('data-leaf', 'real')
    }
  }
})
const { depth = 1 } = defineProps<{ depth?: number }>()
defineExpose({ depth })
</script>

<template>
  <RecursiveRoot v-if="depth > 0" :depth="depth - 1" />
  <span v-else v-leaf>leaf</span>
</template>
