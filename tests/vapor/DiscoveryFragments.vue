<script setup vapor lang="ts">
import Counter from './Counter.vue'
import DiscoveryList from './DiscoveryList.vue'
import DiscoveryOutlet from './DiscoveryOutlet.vue'
import DiscoveryTransitionOutlet from './DiscoveryTransitionOutlet.vue'
</script>

<template>
  <DiscoveryList />
  <DiscoveryOutlet><Counter label="slotted" /></DiscoveryOutlet>
  <DiscoveryTransitionOutlet
    ><section class="transitioned"
  /></DiscoveryTransitionOutlet>
</template>
