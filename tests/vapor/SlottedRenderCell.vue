<script setup vapor lang="ts">
import type { VNode } from 'vue'
import WithProps from '../components/WithProps.vue'

defineOptions({ components: { LocalCell: WithProps } })
defineProps<{ row: string; renderCell: (row: string) => VNode }>()
</script>

<template>
  <Outlet><component :is="renderCell(row)" /></Outlet>
</template>
