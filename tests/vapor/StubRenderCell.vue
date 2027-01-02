<script setup vapor lang="ts">
import type { VNode } from 'vue'

const props = defineProps<{
  row: string
  renderCell: (row: string) => VNode
  createInSetup?: boolean
}>()
const setupCell = props.createInSetup ? props.renderCell(props.row) : undefined
</script>

<template>
  <component :is="setupCell ?? renderCell(row)" />
</template>
