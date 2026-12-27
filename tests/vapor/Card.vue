<script setup vapor lang="ts">
import { ref } from 'vue'

const count = ref(0)
</script>

<template>
  <article>
    <header><slot name="title">Untitled</slot></header>
    <section><slot /></section>
    <button @click="count++">Increment</button>
    <slot name="details" :count="count">No details</slot>
  </article>
</template>
