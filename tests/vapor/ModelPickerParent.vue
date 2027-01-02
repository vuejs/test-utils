<script setup vapor lang="ts">
import { ref } from 'vue'
import ModelPicker from './ModelPicker.vue'

const { onModelUpdate, onDayUpdate } = defineProps<{
  onModelUpdate: (value: string) => void
  onDayUpdate: (value: number) => void
}>()
const model = ref('initial')
const day = ref(1)
</script>

<template>
  <ModelPicker
    v-model="model"
    v-model:day="day"
    @update:modelValue="onModelUpdate"
    @update:day="onDayUpdate"
  />
  <output>{{ model }}:{{ day }}</output>
</template>
