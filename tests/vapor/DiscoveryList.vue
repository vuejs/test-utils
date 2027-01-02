<script setup vapor lang="ts">
import Counter from './Counter.vue'
</script>

<template>
  <Counter v-for="i in 2" :key="i" :label="`list-${i}`" />
</template>
