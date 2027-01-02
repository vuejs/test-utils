<script setup>
import { h } from 'vue'
import VaporAlias from './AnonymousVapor.vue'

const Card = {
  render() {
    return h('div', this.$slots.default())
  }
}
</script>

<template>
  <Card><VaporAlias /></Card>
</template>
