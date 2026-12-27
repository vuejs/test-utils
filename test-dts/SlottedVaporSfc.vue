<script setup vapor lang="ts">
defineProps<{ label: string }>()
defineSlots<{ details(props: { count: number }): any }>()
</script>

<template><slot name="details" :count="1" /></template>
