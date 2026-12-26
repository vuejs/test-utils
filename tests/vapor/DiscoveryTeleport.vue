<script setup vapor lang="ts">
import Counter from './Counter.vue'

defineProps<{
  teleportDisabled?: boolean
  inline?: boolean
  hideTeleported?: boolean
}>()
</script>

<template>
  <Teleport to="body" :disabled="teleportDisabled">
    <Counter v-if="!hideTeleported" label="teleported" />
    <button class="teleported-sibling">Sibling</button>
  </Teleport>
  <Counter v-if="inline" label="inline" />
</template>
