<script setup vapor lang="ts">
defineOptions({ inheritAttrs: false })
</script>

<template>
  <section><button v-bind="$attrs">Forwarded attrs</button></section>
</template>
