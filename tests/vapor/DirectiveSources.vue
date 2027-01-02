<script setup vapor lang="ts">
import { vLabel } from './labelDirective'

defineOptions({ directives: { localLabel: vLabel } })
</script>

<template>
  <p v-app-label></p>
  <p v-local-label></p>
  <p v-label></p>
</template>
