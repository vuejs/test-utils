<script setup vapor lang="ts">
const model = defineModel<string>({ required: true })
const day = defineModel<number>('day', { required: true })
</script>

<template>
  <p>{{ model }}:{{ day }}</p>
</template>
