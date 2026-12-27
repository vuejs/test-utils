<script setup vapor lang="ts">
defineProps<{ show: boolean }>()
</script>

<template>
  <Transition v-if="show"><slot /></Transition>
</template>
