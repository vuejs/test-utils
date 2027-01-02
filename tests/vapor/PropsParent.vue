<script setup vapor lang="ts">
import Counter from './Counter.vue'

const { label = 'default' } = defineProps<{ label?: string }>()
</script>

<template>
  <Counter :label="`child: ${label}`" data-test="child" />
</template>
