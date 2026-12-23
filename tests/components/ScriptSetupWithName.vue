<script setup lang="ts">
defineOptions({ name: 'RealLeaf' })
defineProps<{ label: string }>()
</script>

<template>
  <button>{{ label }}</button>
</template>
