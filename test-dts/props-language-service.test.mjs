import assert from 'node:assert/strict'
import { dirname } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

// Keep the incomplete and invalid calls out of the regular type-check suite.
const fixture = fileURLToPath(new URL('./props-fixture.ts', import.meta.url))
const source = `
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'

const wrapper = mount(defineComponent({
  props: { title: String, count: Number, modelValue: String },
  emits: ['update:title', 'update:modelValue', 'save']
}))
wrapper.props('')
wrapper.props('titel')
wrapper.setValue('new value', '')
`

const service = ts.createLanguageService({
  ...ts.sys,
  useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
  getCurrentDirectory: () => dirname(fixture),
  getCompilationSettings: () => ({
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    types: []
  }),
  getDefaultLibFileName: ts.getDefaultLibFilePath,
  getScriptFileNames: () => [fixture],
  getScriptVersion: () => '0',
  getScriptSnapshot(fileName) {
    const text = fileName === fixture ? source : ts.sys.readFile(fileName)
    return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text)
  }
})

test('props() suggests declared keys inside a string literal', () => {
  const cursor = source.indexOf("props('')") + "props('".length
  const completions = service.getCompletionsAtPosition(fixture, cursor, {})
  const names = completions?.entries.map(entry => entry.name) ?? []

  assert.ok(names.includes('title'), 'expected title in prop completions')
  assert.ok(names.includes('count'), 'expected count in prop completions')
})

test('props() names the valid keys in the primary typo diagnostic', () => {
  const typo = source.indexOf("'titel'")
  const diagnostic = service
    .getSemanticDiagnostics(fixture)
    .find(diagnostic => diagnostic.start === typo)

  assert.equal(diagnostic?.code, 2345)
  const { messageText } = diagnostic
  // The old diagnostic named the valid keys only in a nested explanation.
  const message =
    typeof messageText === 'string' ? messageText : messageText.messageText
  assert.match(message, /"title"/)
  assert.match(message, /"count"/)
})

test('setValue() suggests model names from update events', () => {
  const call = "setValue('new value', '"
  const cursor = source.indexOf(call) + call.length
  const completions = service.getCompletionsAtPosition(fixture, cursor, {})
  const names = completions?.entries.map(entry => entry.name) ?? []

  assert.ok(names.includes('title'), 'expected title in model completions')
  assert.ok(names.includes('modelValue'), 'expected modelValue in completions')
  assert.ok(!names.includes('count'), 'count has no update event')
  assert.ok(!names.includes('save'), 'save is not an update event')
})
