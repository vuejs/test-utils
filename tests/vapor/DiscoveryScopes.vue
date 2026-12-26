<script setup vapor lang="ts">
import Counter from './Counter.vue'
import DiscoveryParent from './DiscoveryParent.vue'

defineProps<{ showScope: boolean }>()
</script>

<template>
  <div>
    <Counter label="outside" ref="counter" />
    <DiscoveryParent v-if="showScope" :ids="['inside']" mixed ref="scope" />
    <Bridge />
  </div>
</template>
