<script setup vapor lang="ts">
import Counter from './Counter.vue'

const emit = defineEmits<{
  ready: []
  change: [number, string]
}>()
emit('ready')
</script>

<template>
  <button id="native">Native click only</button>
  <button id="root" @click="emit('change', 7, 'root')">Emit from root</button>
  <Counter label="Child" />
</template>
