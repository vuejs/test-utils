<script setup vapor lang="ts">
import Counter from './Counter.vue'
import ConditionalRoot from './ConditionalRoot.vue'

defineProps<{
  ids: string[]
  mixed?: boolean
  conditional?: boolean
  leading?: boolean
  show?: boolean
}>()
</script>

<template>
  <div>
    <output ref="output">outside the child</output>
    <Counter v-if="leading" label="leading" />
    <Counter v-for="id in ids" :key="id" :label="id" ref="counter" />
    <Bridge v-if="mixed" ref="bridge" />
    <ConditionalRoot v-if="conditional" :show="!!show" />
  </div>
</template>
