<script setup vapor lang="ts">
import PrimaryAction from './StubbedChild.vue'
import LocalOwner from './StubLocalOwner.vue'

defineProps<{ show: boolean; dynamic: boolean }>()
</script>

<template>
  <main>
    <LocalOwner />
    <LocalOwner>
      <component
        v-if="show && dynamic"
        :is="PrimaryAction"
        name="slot author"
      />
      <PrimaryAction v-else-if="show" name="slot author" />
    </LocalOwner>
  </main>
</template>
