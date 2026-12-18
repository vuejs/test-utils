<script setup vapor lang="ts">
import StubbedChild from './StubbedChild.vue'

defineOptions({ components: { LocalAction: StubbedChild } })
</script>

<template>
  <aside>
    <LocalAction name="outlet owner" />
    <slot />
  </aside>
</template>
