<script setup vapor lang="ts">
import {
  Transition as DynamicTransition,
  TransitionGroup as DynamicTransitionGroup
} from 'vue'

withDefaults(defineProps<{ dynamic?: boolean; groupTag?: string }>(), {
  groupTag: 'ol'
})
</script>

<template>
  <template v-if="dynamic">
    <component :is="DynamicTransition">
      <p class="dynamic">dynamic content</p>
    </component>
    <component :is="DynamicTransitionGroup" tag="ul">
      <li key="one" class="dynamic-group">dynamic group content</li>
    </component>
  </template>
  <template v-else>
    <Transition><p class="optimized">optimized content</p></Transition>
    <Transition mode="out-in"
      ><p class="general">general content</p></Transition
    >
    <TransitionGroup tag="ul" class="optimized-group">
      <li key="one">optimized group content</li>
    </TransitionGroup>
    <TransitionGroup :tag="groupTag" class="general-group">
      <li key="one">general group content</li>
    </TransitionGroup>
  </template>
</template>
