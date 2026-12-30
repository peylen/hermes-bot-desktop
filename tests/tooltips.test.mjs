import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import ts from 'typescript'

test('应用各界面统一使用自定义悬停提示，避免重复弹出系统提示', async () => {
  const failures = []
  const files = await readdir('src', { recursive: true })
  for (const file of files.filter((f) => f.endsWith('.tsx'))) {
    const text = await readFile('src/' + file, 'utf8')
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(ast)
        for (const attr of node.attributes.properties) {
          if (!ts.isJsxAttribute(attr)) continue
          const name = attr.name.getText(ast)
          // Modal titles and Circle labels are component properties, not native tooltips.
          if (name === 'data-hint' || (name === 'title' && !['Modal', 'Circle'].includes(tag))) {
            failures.push(
              file + ' ' + (ast.getLineAndCharacterOfPosition(attr.getStart(ast)).line + 1) + ' ' + tag,
            )
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
  }
  assert.deepEqual(failures, [])
})
