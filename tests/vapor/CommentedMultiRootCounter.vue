<script setup vapor lang="ts">
import { ref } from 'vue'

const clicks = ref(0)
</script>

<template>
  <!--note-->
  <button class="first" @click="clicks++">{{ clicks }}</button>
  <button>second</button>
</template>
