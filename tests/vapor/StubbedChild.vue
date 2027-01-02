<script setup vapor lang="ts">
import { inject } from 'vue'

defineProps<{ name: string }>()
inject<() => void>('childSetup')?.()
</script>

<template>
  <strong>{{ name }}</strong>
</template>
