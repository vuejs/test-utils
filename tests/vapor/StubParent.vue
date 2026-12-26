<script setup vapor lang="ts">
import StubbedChild from './StubbedChild.vue'

defineEmits<{ childClick: [] }>()

defineProps<{
  name: string
  hide?: boolean
  keepAlive?: boolean
  transition?: boolean
  mixed?: boolean
}>()
</script>

<template>
  <main>
    <KeepAlive v-if="keepAlive">
      <StubbedChild v-if="!hide" :name="name" />
    </KeepAlive>
    <template v-else-if="transition">
      <Transition :css="false"><p>transition content</p></Transition>
      <TransitionGroup tag="ul" :css="false">
        <li key="one">group content</li>
      </TransitionGroup>
    </template>
    <Bridge v-else-if="mixed" />
    <StubbedChild v-else-if="!hide" :name="name" @click="$emit('childClick')" />
  </main>
</template>
