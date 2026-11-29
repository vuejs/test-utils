<script setup vapor lang="ts">
defineProps<{ show: boolean }>()
const emit = defineEmits<{ select: []; click: [string] }>()

function select() {
  emit('select')
  emit('click', 'component')
}
</script>

<template>
  <button v-if="show" @click="select">select</button>
</template>
