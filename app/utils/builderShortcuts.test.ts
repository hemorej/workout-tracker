import assert from 'node:assert/strict'
import { test } from 'node:test'
import { builderShortcut, type ShortcutKey } from './builderShortcuts.ts'

const press = (key: string, mods: Partial<ShortcutKey> = {}) =>
  builderShortcut({ key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...mods })

test('plain keys map to builder actions', () => {
  assert.equal(press('ArrowLeft'), 'selectPrevious')
  assert.equal(press('ArrowRight', { shiftKey: true }), 'moveNext')
  assert.equal(press('d'), 'duplicate')
  assert.equal(press('D'), 'duplicate') // caps lock
  assert.equal(press('Backspace'), 'remove')
  assert.equal(press('Delete'), 'remove')
  assert.equal(press('e'), 'download')
  assert.equal(press('Escape'), 'escape')
})

test('browser and OS shortcuts are left alone', () => {
  for (const key of ['d', 'e', 'ArrowLeft', 'ArrowRight', 'Backspace']) {
    assert.equal(press(key, { metaKey: true }), null)
    assert.equal(press(key, { ctrlKey: true }), null)
    assert.equal(press(key, { altKey: true }), null)
  }
})

test('⌘/ and ⌘? open the help', () => {
  assert.equal(press('/', { metaKey: true }), 'help')
  assert.equal(press('?', { metaKey: true, shiftKey: true }), 'help')
  assert.equal(press('/', { ctrlKey: true }), 'help')
  assert.equal(press('/'), null)
})

test('the physical Slash key is not help when it types something else', () => {
  const germanMinus = { code: 'Slash', ctrlKey: true }
  const dvorakZ = { code: 'Slash', metaKey: true }
  assert.equal(press('-', germanMinus), null)
  assert.equal(press('z', dvorakZ), null)
})
