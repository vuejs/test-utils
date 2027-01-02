<script setup vapor lang="ts" generic="Label extends string">
import { ref } from 'vue'
defineProps<{ label: Label }>()
const count = ref(0)
defineExpose({ count })
</script>

<template><b>{{ label }}:{{ count }}</b></template>
