import type { RenderElement } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

import { editInPlaces, editOutput, shellFile } from './test-support'

type On = Parameters<TestBody>[1]

// The host beneath the mod: a root, a store, a command list, and an engine that draws every result as `full diff`,
// a shell result as its stdout, so a test sees whether the mod drew or left the drawing to the engine. The engine's
// element stands next to that text, as it does in what `next` answers. With `isSwallowed` a mod beneath draws instead,
// the way shellcast does under the fullscreen layout: nothing for a shell command, one line without the diff for a Write.
function host(
  on: On,
  { root = '/repo', stored, storeFails, isSwallowed }: { root?: string; stored?: boolean; storeFails?: boolean; isSwallowed?: boolean } = {},
) {
  let currentRoot = root
  const logs: { text: string; to: string }[] = []
  on('ui.log', (_, e) => {
    logs.push({ text: e.text, to: e.to })
    return { value: undefined }
  })
  const store = new Map<string, unknown>(stored === undefined ? [] : [['isHiding', stored]])
  on('session.root', () => ({ value: currentRoot }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'diff-fold' } }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    if (storeFails) throw new Error('store unavailable')
    store.set(e.key, e.value)
    return { value: undefined }
  })
  const drawn: unknown[] = []
  on('ui.render', { component: 'ToolResult' }, ($, e) => {
    drawn.push(e.props.output)
    const { Box, Text } = $.ui.resolve(e)
    if (isSwallowed) return e.props.tool === 'Bash' ? <Box /> : <Text>Wrote some lines</Text>
    const output = e.props.output as { stdout?: string; bashEditDiff?: unknown }
    const text = e.props.tool === 'Bash' ? `${output.stdout}${output.bashEditDiff ? ' with diff' : ''}` : 'full diff'
    return h(Box, {}, h(Text, {}, text), { type: 'engine', ref: 0 } as RenderElement) as RenderElement
  })
  return { store, logs, drawn, moveRoot: (to: string) => (currentRoot = to) }
}

const start = ($: Engine) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
const toggle = ($: Engine) => $.command.run({ command: 'diff-fold' } as never) as Promise<{ text?: string }>
const mount = ($: Engine, tool: string, output: unknown, props: Record<string, unknown> = {}, isFullscreen?: boolean) =>
  $.ui.mount({
    plugin: 'diff-fold',
    surface: 'terminal',
    component: 'ToolResult',
    props: { tool_use_id: 'r', tool, isErrored: false, output, ...props },
    ...(isFullscreen === undefined ? {} : { viewport: { columns: 120, rows: 40, isFullscreen } }),
  })
const texts = async (ui: Awaited<ReturnType<typeof mount>>) => (await ui.findAll({ type: 'Text' })).map(t => t.text)

test('a large edit becomes one line with its path, line and counts, added in green and removed in red', async ($, on) => {
  host(on)
  await start($)
  const ui = await mount($, 'Edit', editOutput('/repo/src/a.ts', 6))

  expect(await ui.find({ text: '🔶 Changed src/a.ts:12 (+6 −1)' })).toBeDefined()
  const all = await ui.findAll({ type: 'Text' })
  expect(all.find(t => t.text === '+6')?.props.color).toBe('success')
  expect(all.find(t => t.text === '−1')?.props.color).toBe('error')
  expect(await ui.find({ text: 'full diff' })).toBeUndefined()
})

test('an edit in more than one place names the first line and how many more places follow', async ($, on) => {
  host(on)
  await start($)
  const ui = await mount($, 'Edit', editInPlaces('/repo/src/a.ts', 3, 2))
  expect(await ui.find({ text: '🔶 Changed src/a.ts:12 and 2 more places (+6 −3)' })).toBeDefined()
  const two = await mount($, 'Edit', editInPlaces('/repo/src/a.ts', 2, 3))
  expect(await two.find({ text: '🔶 Changed src/a.ts:12 and 1 more place (+6 −2)' })).toBeDefined()
})

test('a change that moves only whitespace says so after its counts', async ($, on) => {
  host(on)
  await start($)
  const structuredPatch = [{ newStart: 10, lines: ['-  one()', '-  two()', '-  three()', '+    one()', '+    two()', '+    three()'] }]
  const ui = await mount($, 'Edit', editOutput('/repo/src/a.ts', 0, { structuredPatch }))
  expect(await ui.find({ text: '🔶 Changed src/a.ts:10 (+3 −3, whitespace only)' })).toBeDefined()
})

test('a small edit, a failed one, and any result while ctrl+o shows all are left to the engine', async ($, on) => {
  host(on)
  await start($)
  for (const [output, props] of [
    [editOutput('/repo/a.ts', 1), {}],
    [editOutput('/repo/a.ts', 9), { isErrored: true }],
    [editOutput('/repo/a.ts', 9), { isExpanded: true }],
  ] as const) {
    const ui = await mount($, 'Edit', output, props)
    expect(await texts(ui)).toEqual(['full diff'])
    await ui.unmount()
  }
})

test(
  'the icon setting changes the mark, and empty leaves it out; smallDiffLines 0 sums up even one line',
  { options: { icon: '', smallDiffLines: 0 } },
  async ($, on) => {
    host(on)
    await start($)
    const ui = await mount($, 'Edit', editOutput('/repo/a.ts', 1))

    expect(await ui.find({ text: 'Changed a.ts:12 (+1 −1)' })).toBeDefined()
  },
)

test('a new file counts the lines it was written with', async ($, on) => {
  host(on)
  await start($)
  const content = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n') + '\n'
  const ui = await mount($, 'Write', { type: 'create', filePath: '/repo/new.ts', content, structuredPatch: [], originalFile: null })

  expect(await ui.find({ text: '🔶 Created new.ts (+20 −0)' })).toBeDefined()
})

test('a shell command keeps its own output, drawn without the diff, and lists each file it changed', async ($, on) => {
  host(on)
  await start($)
  const files = [shellFile('/repo/a.ts', 3), shellFile('/repo/b.ts', 3, { created: true }), shellFile('/repo/c.ts', 3), shellFile('/repo/d.ts', 3)]
  const ui = await mount($, 'Bash', { stdout: 'done', stderr: '', interrupted: false, bashEditDiff: { files, moreFiles: 0 } })

  expect(await texts(ui)).toContain('done')
  expect(await ui.find({ text: 'done with diff' })).toBeUndefined()
  expect(await ui.find({ text: '🔶 Changed a.ts:4 (+3 −0)' })).toBeDefined()
  expect(await ui.find({ text: '🔶 Created b.ts (+3 −0)' })).toBeDefined()
  expect(await ui.find({ text: '🔶 and 1 more file' })).toBeDefined()
})

test('a shell command that changed a sensitive file leaves its diff to the engine and sums up the rest', async ($, on) => {
  const { drawn, logs } = host(on)
  await start($)
  const files = [shellFile('/repo/package.json', 8), shellFile('/repo/package-lock.json', 22, { created: true })]
  const changedFiles = ['/repo/package.json', '/repo/package-lock.json']
  const ui = await mount($, 'Bash', { stdout: 'added 1 package', bashEditDiff: { files, moreFiles: 0, changedFiles } })

  expect(await ui.find({ text: 'added 1 package with diff' })).toBeDefined()
  expect(await ui.find({ text: '🔶 Created package-lock.json (+22 −0)' })).toBeDefined()
  expect(drawn.at(-1)).toEqual({ stdout: 'added 1 package', bashEditDiff: { files: [files[0]], moreFiles: 0, changedFiles: ['/repo/package.json'] } })
  expect(logs.at(-1)?.text).toBe('diff-fold: Bash folded, 1 file, 1 in full (sensitive file) (isExpanded=false, fullscreen=false)')
})

test('a file the keepFull setting names is left to the engine, and the debug log says why', { options: { keepFull: 'migrations/' } }, async ($, on) => {
  const { logs } = host(on)
  await start($)
  const ui = await mount($, 'Edit', editOutput('/repo/db/migrations/1.sql', 9))
  expect(await ui.find({ text: 'full diff' })).toBeDefined()
  expect(logs.at(-1)?.text).toBe('diff-fold: Edit in full, kept by setting (isExpanded=false, fullscreen=false)')
  expect(await (await mount($, 'Edit', editOutput('/repo/src/a.ts', 9))).find({ text: 'full diff' })).toBeUndefined()
})

test('the command switches to full diffs and back, says which, and keeps the choice in the store', async ($, on) => {
  const { store } = host(on)
  await start($)

  expect((await toggle($)).text).toBe('Diffs shown in full.')
  expect(store.get('isHiding')).toBe(false)
  const shown = await mount($, 'Edit', editOutput('/repo/a.ts', 9))
  expect(await texts(shown)).toEqual(['full diff'])
  await shown.unmount()

  expect((await toggle($)).text).toBe('Diffs hidden: each file edit shows one summary line.')
  expect(store.get('isHiding')).toBe(true)
  const hidden = await mount($, 'Edit', editOutput('/repo/a.ts', 9))
  expect(await hidden.find({ text: '🔶 Changed a.ts:12 (+9 −1)' })).toBeDefined()
})

test('a switch that cannot be stored still switches, for this session only, and says so', async ($, on) => {
  host(on, { storeFails: true })
  await start($)

  expect((await toggle($)).text).toBe('Diffs shown in full, for this session only: the choice could not be saved.')
  const shown = await mount($, 'Edit', editOutput('/repo/a.ts', 9))
  expect(await texts(shown)).toEqual(['full diff'])
})

test('a session starts with the choice an earlier one stored', async ($, on) => {
  host(on, { stored: false })
  await start($)
  const ui = await mount($, 'Edit', editOutput('/repo/a.ts', 9))

  expect(await texts(ui)).toEqual(['full diff'])
})

test('paths stay relative to the root the session started in, after the root moves', async ($, on) => {
  const { moveRoot } = host(on)
  await start($)
  moveRoot('/repo/sub')
  const ui = await mount($, 'Edit', editOutput('/repo/sub/a.ts', 9))

  expect(await ui.find({ text: '🔶 Changed sub/a.ts:12 (+9 −1)' })).toBeDefined()
})

test('under the fullscreen layout an edit is folded although the row is reported expanded', async ($, on) => {
  host(on)
  await start($)
  const folded = await mount($, 'Edit', editOutput('/repo/a.ts', 9), { isExpanded: true }, true)
  expect(await folded.find({ text: '🔶 Changed a.ts:12 (+9 −1)' })).toBeDefined()
  await folded.unmount()

  const shown = await mount($, 'Edit', editOutput('/repo/a.ts', 9), { isExpanded: true }, false)
  expect(await texts(shown)).toEqual(['full diff'])
})

test('a file without a diff is drawn with its name and no counts', async ($, on) => {
  host(on)
  await start($)
  const output = { stdout: 'ok', bashEditDiff: { files: [shellFile('/repo/a.ts', 9)], moreFiles: 1, changedFiles: ['/repo/bin.dat'] } }
  const ui = await mount($, 'Bash', output)
  expect(await ui.find({ text: '🔶 Changed bin.dat (no diff)' })).toBeDefined()
})

test('under the fullscreen layout a click on the line opens its diff below it and folds it again', async ($, on) => {
  const { logs } = host(on)
  await start($)
  const ui = await mount($, 'Edit', editOutput('/repo/a.ts', 9), { isExpanded: true }, true)
  expect((await ui.find({ key: 'diff-0' }))?.text).toBe('▸ 🔶 Changed a.ts:12 (+9 −1)')
  expect(await texts(ui)).not.toContain('full diff')

  await ui.press({ key: 'diff-0' })
  expect((await ui.find({ key: 'diff-0' }))?.text).toBe('▾ 🔶 Changed a.ts:12 (+9 −1)')
  expect(await texts(ui)).toEqual(['▾ 🔶 Changed a.ts:12 (+9 −1)', '+9', '−1', 'full diff'])
  expect(logs.at(-1)?.text).toBe('diff-fold: Edit folded, 1 file, 1 opened (isExpanded=true, fullscreen=true)')

  await ui.press({ key: 'diff-0' })
  expect((await ui.find({ key: 'diff-0' }))?.text).toBe('▸ 🔶 Changed a.ts:12 (+9 −1)')
  expect(await texts(ui)).not.toContain('full diff')
})

test('a click opens only its own row', async ($, on) => {
  host(on)
  await start($)
  const first = await mount($, 'Edit', editOutput('/repo/a.ts', 9), { tool_use_id: 'a' }, true)
  const second = await mount($, 'Edit', editOutput('/repo/b.ts', 9), { tool_use_id: 'b' }, true)
  await first.press({ key: 'diff-0' })
  expect(await texts(first)).toContain('full diff')
  expect((await second.find({ key: 'diff-0' }))?.text).toBe('▸ 🔶 Changed b.ts:12 (+9 −1)')
  expect(await texts(second)).not.toContain('full diff')
})

test('each file of a shell command opens below its own line, and the output and the other lines stay', async ($, on) => {
  const { drawn } = host(on)
  await start($)
  const output = { stdout: 'ok', bashEditDiff: { files: ['a', 'b', 'c'].map(name => shellFile(`/repo/${name}.ts`, 9)), moreFiles: 0 } }
  const ui = await mount($, 'Bash', output, {}, true)
  await ui.press({ key: 'diff-1' })
  expect((await texts(ui)).filter(text => !/^ ?[+−-]\d+$/.test(text) && !/^ *⎿ *$/.test(text))).toEqual([
    'ok',
    '▸ 🔶 Changed a.ts:4 (+9 −0)',
    '▾ 🔶 Changed b.ts:4 (+9 −0)',
    '  ⎿  Updated b.ts +9',
    'b.ts',
    '▸ 🔶 Changed c.ts:4 (+9 −0)',
  ])
  expect((await ui.findAll({ type: 'Code' })).map(code => code.props.path)).toEqual(['/repo/b.ts'])
  expect(drawn.at(-1)).toEqual({ stdout: 'ok' })

  await ui.press({ key: 'diff-0' })
  expect((await texts(ui)).filter(text => /[▸▾]|Updated/.test(text))).toEqual([
    '▾ 🔶 Changed a.ts:4 (+9 −0)',
    '  ⎿  Updated a.ts +9',
    '▾ 🔶 Changed b.ts:4 (+9 −0)',
    '  ⎿  Updated b.ts +9',
    '▸ 🔶 Changed c.ts:4 (+9 −0)',
  ])
  await ui.press({ key: 'diff-1' })
  expect((await ui.findAll({ type: 'Code' })).map(code => code.props.path)).toEqual(['/repo/a.ts'])
})

test('the line that counts the rest opens the files it counts', async ($, on) => {
  host(on)
  await start($)
  const names = ['a', 'b', 'c', 'd', 'e']
  const ui = await mount($, 'Bash', { stdout: 'ok', bashEditDiff: { files: names.map(name => shellFile(`/repo/${name}.ts`, 9)), moreFiles: 0 } }, {}, true)
  expect((await ui.find({ key: 'diff-3' }))?.text).toBe('▸ 🔶 and 2 more files')
  await ui.press({ key: 'diff-3' })
  expect((await ui.find({ key: 'diff-3' }))?.text).toBe('▾ 🔶 and 2 more files')
  expect((await ui.findAll({ type: 'Code' })).map(code => code.props.path)).toEqual(['/repo/d.ts', '/repo/e.ts'])
})

test('a line with no diff behind it cannot be clicked and lines up with the others', async ($, on) => {
  host(on)
  await start($)
  const bashEditDiff = { files: [shellFile('/repo/a.ts', 9)], moreFiles: 4, changedFiles: ['/repo/a.ts', '/repo/1.dat', '/repo/2.dat', '/repo/3.dat'] }
  const ui = await mount($, 'Bash', { stdout: 'ok', bashEditDiff }, {}, true)
  expect(await ui.find({ text: '  🔶 Changed 1.dat (no diff)' })).toBeDefined()
  expect(await ui.find({ text: '  🔶 and 2 more files' })).toBeDefined()
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(1)
})

test('on the main screen the line is no button: ctrl+o shows the diffs there, and a click would not arrive', async ($, on) => {
  host(on)
  await start($)
  const ui = await mount($, 'Edit', editOutput('/repo/a.ts', 9), {}, false)
  expect(await ui.find({ text: '🔶 Changed a.ts:12 (+9 −1)' })).toBeDefined()
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(0)
})

test('each result of a folding tool leaves one line in the debug log with the decision and why, and no content', async ($, on) => {
  const { logs } = host(on)
  await start($)
  for (const [tool, output, props, isFullscreen] of [
    ['Edit', editOutput('/repo/a.ts', 9), {}, false],
    ['Edit', editOutput('/repo/a.ts', 1), {}, false],
    ['Edit', editOutput('/repo/.env', 9), {}, false],
    ['Edit', editOutput('/repo/a.ts', 9, { staged: true }), {}, false],
    ['Edit', editOutput('/repo/a.ts', 9), { isExpanded: true }, false],
    ['Edit', editOutput('/repo/a.ts', 9), { isErrored: true }, true],
    ['Read', { file: 'x' }, {}, false],
  ] as const) {
    const ui = await mount($, tool, output, props, isFullscreen)
    await ui.unmount()
  }
  await toggle($)
  await (await mount($, 'Edit', editOutput('/repo/a.ts', 9))).unmount()

  expect(logs.every(l => l.to === 'debug')).toBe(true)
  expect([...new Set(logs.map(l => l.text))]).toEqual([
    'diff-fold: Edit folded, 1 file (isExpanded=false, fullscreen=false)',
    'diff-fold: Edit in full, small or no change (isExpanded=false, fullscreen=false)',
    'diff-fold: Edit in full, sensitive file (isExpanded=false, fullscreen=false)',
    'diff-fold: Edit in full, held for review (isExpanded=false, fullscreen=false)',
    'diff-fold: Edit in full, expanded (isExpanded=true, fullscreen=false)',
    'diff-fold: Edit in full, errored (isExpanded=false, fullscreen=true)',
    'diff-fold: Edit in full, switched off (isExpanded=false, fullscreen=false)',
  ])
})

// What a mod beneath leaves out: a result that has to be seen is then drawn by the engine, past that mod. The host
// numbers the element, so only its type is compared.
const ENGINE = { type: 'engine' }
const written = (filePath: string, lines = 9) => editOutput(filePath, lines, { type: 'update', content: 'x' })
const shell = (...files: unknown[]) => ({ stdout: 'ok', bashEditDiff: { files, moreFiles: 0 } })

test('a sensitive or keepFull file is drawn by the engine when a mod beneath leaves its diff out', { options: { keepFull: '*.sql' } }, async ($, on) => {
  const { logs } = host(on, { isSwallowed: true })
  await start($)
  for (const [tool, output] of [
    ['Write', written('/repo/.env')],
    ['Write', written('/repo/a.sql')],
    ['Bash', shell(shellFile('/repo/.env', 9))],
    ['Bash', shell(shellFile('/repo/.env', 9), shellFile('/repo/a.ts', 1))],
  ] as const) {
    const ui = await mount($, tool, output, {}, true)
    expect(await ui.drawn()).toMatchObject(ENGINE)
    expect(logs.at(-1)?.text).toBe(`diff-fold: ${tool} drawn by the engine, a mod beneath left the diff out`)
    await ui.unmount()
  }
})

test('a sensitive file is drawn by the engine past such a mod while expanded, after a failed command and while switched off, too', async ($, on) => {
  host(on, { isSwallowed: true })
  await start($)
  const expanded = await mount($, 'Write', written('/repo/.env'), { isExpanded: true }, false)
  expect(await expanded.drawn()).toMatchObject(ENGINE)
  await expanded.unmount()
  const failed = await mount($, 'Bash', shell(shellFile('/repo/.env', 9)), { isErrored: true }, true)
  expect(await failed.drawn()).toMatchObject(ENGINE)
  await failed.unmount()
  await toggle($)
  expect(await (await mount($, 'Write', written('/repo/.env'), {}, true)).drawn()).toMatchObject(ENGINE)
})

test('each way to open a folded diff reaches it past such a mod: the click, ctrl+o and the command', async ($, on) => {
  host(on, { isSwallowed: true })
  await start($)
  for (const [tool, output] of [
    ['Write', written('/repo/a.ts')],
    ['Bash', shell(shellFile('/repo/a.ts', 9))],
  ] as const) {
    const ui = await mount($, tool, output, {}, true)
    expect((await ui.find({ key: 'diff-0' }))?.text).toMatch(/^▸ 🔶 Changed a\.ts/)
    await ui.press({ key: 'diff-0' })
    expect((await ui.find({ key: 'diff-0' }))?.text).toMatch(/^▾ 🔶 Changed a\.ts/)
    if (tool === 'Write') expect(JSON.stringify(await ui.drawn())).toContain('"type":"engine"')
    else expect((await ui.findAll({ type: 'Code' })).map(code => code.props.path)).toEqual(['/repo/a.ts'])
    await ui.unmount()

    const expanded = await mount($, tool, output, { isExpanded: true }, false)
    expect(await expanded.drawn()).toMatchObject(ENGINE)
    await expanded.unmount()
  }
  await toggle($)
  expect(await (await mount($, 'Write', written('/repo/a.ts'), {}, true)).drawn()).toMatchObject(ENGINE)
})

test('a shell command that changed a sensitive file among others shows its diff past such a mod and still folds the rest', async ($, on) => {
  const { logs } = host(on, { isSwallowed: true })
  await start($)
  const ui = await mount($, 'Bash', shell(shellFile('/repo/.env', 9), shellFile('/repo/a.ts', 9)), {}, true)

  expect(await ui.find({ text: '  ⎿  Updated .env +9' })).toBeDefined()
  const codes = await ui.findAll({ type: 'Code' })
  expect(codes.map(code => code.props)).toEqual([{ format: 'diff', path: '/repo/.env', source: '@@ -1,0 +4,9 @@\n' + Array(9).fill('+x').join('\n') }])
  expect((await ui.find({ key: 'diff-0' }))?.text).toBe('▸ 🔶 Changed a.ts:4 (+9 −0)')
  expect(logs.at(-1)?.text).toBe('diff-fold: Bash drawn by this mod, a mod beneath left the diff out')
})

test('a diff the mod cannot draw itself leaves the whole result to the engine rather than out', async ($, on) => {
  host(on, { isSwallowed: true })
  await start($)
  const hunk = { oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: ['+A=\x1b[2J'] }
  const ui = await mount($, 'Bash', shell({ filePath: '/repo/.env', hunks: [hunk] }, shellFile('/repo/a.ts', 9)), {}, true)
  expect(await ui.drawn()).toMatchObject(ENGINE)
})

// The rows under a shell command's output, each as the types of its elements: the line and what is open below it.
async function rowTypes(ui: Awaited<ReturnType<typeof mount>>, count: number) {
  const { children } = (await ui.drawn()) as unknown as { children: { children?: { type: string }[] }[] }
  return children.slice(-count).map(row => row.children?.map(child => child.type))
}
const undrawable = (filePath: string) => ({ filePath, hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 9, lines: Array(9).fill('+A=\x1b[2J') }] })
// One added line of this many characters, and enough short ones to be folded.
const long = (filePath: string, length: number) => ({
  filePath,
  hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 9, lines: [`+${'x'.repeat(length)}`, ...Array(8).fill('+x')] }],
})

test('an opened diff the mod cannot draw is drawn by the engine, alone and below its own line; the others stay', async ($, on) => {
  const { drawn } = host(on)
  await start($)
  const files = [shellFile('/repo/a.ts', 9), undrawable('/repo/b.ts'), shellFile('/repo/c.ts', 9)]
  const ui = await mount($, 'Bash', { stdout: 'ok', bashEditDiff: { files, moreFiles: 0 } }, {}, true)
  await ui.press({ key: 'diff-0' })
  await ui.press({ key: 'diff-1' })
  expect(await rowTypes(ui, 3)).toEqual([['Button', 'Box'], ['Button', 'Box'], ['Button']])
  expect((await ui.findAll({ type: 'Code' })).map(code => code.props.path)).toEqual(['/repo/a.ts'])
  expect(drawn.at(-1)).toMatchObject({ stdout: '', bashEditDiff: { files: [files[1]], moreFiles: 0 } })
  expect((await texts(ui)).filter(text => text === 'ok')).toHaveLength(1)
})

test('opened diffs that are too long for one drawing together are not cut: the engine draws the one that no longer fits', async ($, on) => {
  const { drawn } = host(on)
  await start($)
  const files = [long('/repo/a.ts', 60_000), long('/repo/b.ts', 60_000), shellFile('/repo/c.ts', 9)]
  const ui = await mount($, 'Bash', { stdout: 'ok', bashEditDiff: { files, moreFiles: 0 } }, {}, true)
  for (const key of ['diff-0', 'diff-1', 'diff-2']) await ui.press({ key })
  expect((await ui.findAll({ type: 'Code' })).map(code => code.props.path)).toEqual(['/repo/a.ts', '/repo/c.ts'])
  expect(drawn.at(-1)).toMatchObject({ bashEditDiff: { files: [files[1]] } })
})

test('past a mod that leaves diffs out, the engine draws the whole result below an opened line whose diff the mod cannot draw', async ($, on) => {
  const { logs } = host(on, { isSwallowed: true })
  await start($)
  const ui = await mount($, 'Bash', shell(undrawable('/repo/a.ts'), shellFile('/repo/b.ts', 9), shellFile('/repo/c.ts', 9)), {}, true)
  await ui.press({ key: 'diff-0' })
  await ui.press({ key: 'diff-1' })
  expect(await rowTypes(ui, 3)).toEqual([['Button', 'engine'], ['Button', 'Box'], ['Button']])
  expect(logs.at(-1)?.text).toBe('diff-fold: Bash drawn by the engine, a mod beneath left the diff out')
})

test('a sensitive diff drawn past such a mod and an opened one share the room of one drawing, so neither is cut', async ($, on) => {
  host(on, { isSwallowed: true })
  await start($)
  const ui = await mount($, 'Bash', shell(long('/repo/.env', 60_000), long('/repo/a.ts', 60_000)), {}, true)
  await ui.press({ key: 'diff-0' })
  expect((await ui.findAll({ type: 'Code' })).map(code => code.props.path)).toEqual(['/repo/.env'])
  expect(await rowTypes(ui, 1)).toEqual([['Button', 'engine']])
})

test('a file with an empty diff cannot be clicked', async ($, on) => {
  host(on)
  await start($)
  const ui = await mount($, 'Bash', shell({ filePath: '/repo/empty.txt', hunks: [], created: true }, shellFile('/repo/a.ts', 9)), {}, true)
  expect(await ui.find({ text: '  🔶 Created empty.txt (+0 −0)' })).toBeDefined()
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(1)
})

// Claude Code before 2.1.295 refuses a button that holds `Text`, and keeps the last answer of `next` when the hook throws.
// So the shell result without its diff must not have been asked for when the first button is made. The test host fails on
// any hook that throws, so this looks at the order instead.
test('the clickable lines are made before the engine is handed a shell result without its diff', async ($, on) => {
  const { drawn } = host(on)
  const askedBefore: number[] = []
  on('ui.resolve', async (_, e, next) => {
    const table = await next(e)
    const { Button } = table as unknown as { Button: (...args: unknown[]) => unknown }
    const counted = (...args: unknown[]) => {
      askedBefore.push(drawn.length)
      return Button(...args)
    }
    return { ...table, Button: counted } as unknown as typeof table
  })
  await start($)
  await mount($, 'Bash', shell(shellFile('/repo/a.ts', 9)), {}, true)
  expect(askedBefore).toEqual([0])
  expect(drawn).toHaveLength(1)
})

test('what diff-fold neither folds nor holds in full stays as the mod beneath draws it', async ($, on) => {
  host(on, { isSwallowed: true })
  await start($)
  const small = await mount($, 'Write', written('/repo/a.ts', 1), {}, true)
  expect(await texts(small)).toEqual(['Wrote some lines'])
  await small.unmount()
  for (const output of [{ stdout: 'ok' }, shell(shellFile('/repo/a.ts', 1))]) {
    const ui = await mount($, 'Bash', output, {}, true)
    expect(await ui.drawn()).toMatchObject({ type: 'Box' })
    expect(await ui.findAll({ type: 'Text' })).toHaveLength(0)
    await ui.unmount()
  }
})
