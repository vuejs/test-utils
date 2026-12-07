<script setup vapor>
import TemplateOnly from '../components/TemplateOnly.vue'
import DirectAlias from './AnonymousWidget.js'
import Outlet from './DiscoveryOutlet.vue'
import SlottedAlias from '../components/TemplateOnly.vue'
</script>

<template>
  <TemplateOnly />
  <DirectAlias />
  <Outlet><SlottedAlias /></Outlet>
</template>
