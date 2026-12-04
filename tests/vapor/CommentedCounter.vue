<script setup vapor lang="ts">
import { ref } from 'vue'

const clicks = ref(0)
</script>

<template>
  <!--note-->
  <button @click="clicks++">{{ clicks }}</button>
</template>
