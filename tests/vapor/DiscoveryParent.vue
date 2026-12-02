<script setup vapor lang="ts">
import Counter from './Counter.vue'
import ConditionalRoot from './ConditionalRoot.vue'

defineProps<{
  ids: string[]
  mixed?: boolean
  conditional?: boolean
  show?: boolean
}>()
</script>

<template>
  <div>
    <output>outside the child</output>
    <Counter v-for="id in ids" :key="id" :label="id" />
    <Bridge v-if="mixed" />
    <ConditionalRoot v-if="conditional" :show="!!show" />
  </div>
</template>
