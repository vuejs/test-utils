<script setup vapor lang="ts">
withDefaults(defineProps<{ count?: number }>(), { count: 1 })
</script>

<template>
  <p v-for="item in count" :key="item"><span>{{ item }}</span></p>
</template>
