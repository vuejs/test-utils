<script setup vapor lang="ts">
import { ref } from 'vue'
import Counter from './Counter.vue'

const result = ref('none')
const currentResult = () => result.value
const fromFirst = (value: number) => (result.value = `first:${value}`)
const fromSecond = (value: number) => (result.value = `second:${value}`)
</script>

<template>
  <output>{{ currentResult() }}</output>
  <Counter label="First" @change="fromFirst" />
  <Counter label="Second" @change="fromSecond" />
</template>
