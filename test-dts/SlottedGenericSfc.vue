<script setup lang="ts" generic="Item extends string | number">
defineProps<{ items: Item[] }>()
defineEmits<{ select: [item: Item] }>()
defineSlots<{ item(props: { item: Item }): unknown }>()
</script>

<template>
  <ul>
    <li v-for="(item, idx) in items" :key="idx">
      <slot name="item" :item="item" />
    </li>
  </ul>
</template>
