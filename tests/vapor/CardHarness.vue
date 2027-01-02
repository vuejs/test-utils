<script setup vapor>
import Card from './Card.vue'
</script>

<template>
  <Card>
    <p>Default content</p>
    <template #title>My card</template>
    <template #details="{ count }">
      <span data-test="count">{{ count }}</span>
    </template>
  </Card>
</template>
