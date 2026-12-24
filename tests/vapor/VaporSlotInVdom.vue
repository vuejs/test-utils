<script setup vapor lang="ts">
import Item from './AnonymousVapor.vue'

defineProps<{ teleport?: boolean }>()
</script>

<template>
  <main>
    <Bridge>
      <Item />
      <Teleport v-if="teleport" to="#vapor-slot-destination"><Item /></Teleport>
      <p id="vapor-slot-target"><Item /></p>
    </Bridge>
    <aside>
      <Item />
      <Teleport v-if="teleport" defer to="#vapor-slot-target"
        ><Item
      /></Teleport>
    </aside>
  </main>
</template>
