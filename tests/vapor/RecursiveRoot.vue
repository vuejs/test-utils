<script setup vapor lang="ts">
const { depth = 1 } = defineProps<{ depth?: number }>()
defineExpose({ depth })
</script>

<template>
  <RecursiveRoot v-if="depth > 0" :depth="depth - 1" />
  <span v-else>leaf</span>
</template>
