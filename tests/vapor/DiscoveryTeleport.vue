<script setup vapor lang="ts">
import Counter from './Counter.vue'

defineProps<{ teleportDisabled?: boolean }>()
</script>

<template>
  <Teleport to="body" :disabled="teleportDisabled">
    <Counter label="teleported" />
    <button class="teleported-sibling">Sibling</button>
  </Teleport>
</template>
