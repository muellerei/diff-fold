// diff-fold: a finished edit's diff becomes one summary line per file. Everything that judges or counts lives in
// pure modules (summary.ts, counts.ts, paths.ts, config.ts); this file only wires them to the host.

import { atom, memberOf, read, update } from 'claude-code'
import type { Register, RenderElement } from 'claude-code'

import type { StartRoot } from '../types'
import { settingsFrom } from './config'
import { matcherFor } from './paths'
import { areOpen, drawPatches, drawRows, ENGINE, holdsEngine } from './draw'
import { diffOnly, lengthOf, MAX_DRAWN, patchesOf, summarize, TOOLS, withOnlyFiles, withoutEditDiff } from './summary'

const COMMAND = 'diff-fold'
const STORE_KEY = 'isHiding'
const isHiding = atom({ plugin: 'diff-fold', key: 'isHiding' } as const, true)
const openPaths = atom({ plugin: 'diff-fold', key: 'openPaths' } as const, [] as readonly string[])
const startRoot = atom({ plugin: 'diff-fold', key: 'startRoot' } as const, null as StartRoot)

export const register: Register = (on, options) => {
  const settings = settingsFrom(options)
  const isKept = matcherFor(settings.keepFull)

  // The command is the switch. A key chord would need a button that stays drawn above the prompt to reach it, and
  // a line that is always there is what this mod leaves out.
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: COMMAND, description: 'Switch between one-line summaries and full diffs for file edits' })
    if ((await read($, startRoot)) === null) {
      const root = await $.session.root()
      await update($, startRoot, () => root)
    }
    const saved = await $.store.get(STORE_KEY)
    if (typeof saved === 'boolean') await update($, isHiding, () => saved)
    return next(e)
  })

  // `/diff-fold` is this mod's own command, so it is answered here and not handed to the hooks beneath.
  // The host puts the mod's name in front of these texts (observed, Claude Code 2.1.314), so they leave it out.
  // The switch is what was asked for and keeping it for later sessions comes second, so a store that fails costs
  // only that, and the text says so.
  on('command.run', { command: COMMAND }, async $ => {
    const nowHiding = await update($, isHiding, value => !value)
    try {
      await $.store.set(STORE_KEY, nowHiding)
    } catch {
      return { text: `${nowHiding ? 'Diffs hidden' : 'Diffs shown in full'}, for this session only: the choice could not be saved.` }
    }
    return { text: nowHiding ? 'Diffs hidden: each file edit shows one summary line.' : 'Diffs shown in full.' }
  }).catch(() => ({ text: 'Could not switch; the diffs stay as they were.' }))

  // Errors, ctrl+o and --verbose keep the engine's own drawing. Under the fullscreen layout the host reports rows
  // as expanded that it draws folded, so `isExpanded` is read only on the main screen (shellcast reads it the same
  // way); in fullscreen `/diff-fold` is the way to full diffs.
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (!(TOOLS as readonly string[]).includes(e.props.tool)) return next(e)
    const isFullscreen = e.viewport?.isFullscreen === true
    const isExpanded = e.props.isExpanded === true
    let keptBecause: 'errored' | 'expanded' | 'switched off' | undefined
    if (e.props.isErrored) keptBecause = 'errored'
    else if (isExpanded && !isFullscreen) keptBecause = 'expanded'
    else if (!(await read($, isHiding))) keptBecause = 'switched off'
    const root = (await read($, startRoot)) ?? (await $.session.root())
    const judged = summarize(e.props.tool, e.props.output, root, settings.smallDiffLines, isKept)
    const result = keptBecause ?? judged
    const summary = typeof result === 'string' ? undefined : result
    // Two kinds of diff must not get lost in a mod beneath: one that has to be seen, and one this mod folds and the
    // person opened (a click, ctrl+o, `/diff-fold`). A command that failed after changing files counts too. Everything
    // else is that mod's to shorten.
    const isOwed = typeof judged === 'object' || judged === 'sensitive file' || judged === 'kept by setting'
    const logLeftOut = (by: string) => $.ui.log(`diff-fold: ${e.props.tool} drawn by ${by}, a mod beneath left the diff out`, { to: 'debug' })
    const inFull = async (asked = e) => {
      const drawn = await next(asked)
      if (!isOwed || holdsEngine(drawn)) return drawn
      logLeftOut('the engine')
      return ENGINE
    }
    const openedAtom = memberOf(openPaths, e)
    const opened = summary !== undefined && isFullscreen ? await read($, openedAtom) : []
    const fileCount = summary ? summary.files.length + summary.more : 0
    // Debug log only, never the transcript, and no content: the tool, the decision and the two facts it turns on.
    const fullNote = summary?.fullPaths ? `, ${summary.fullPaths.length} in full (${summary.fullBecause})` : ''
    const openNote = opened.length > 0 ? `, ${opened.length} opened` : ''
    const decision = summary ? `folded, ${fileCount} ${fileCount === 1 ? 'file' : 'files'}${fullNote}${openNote}` : `in full, ${result}`
    $.ui.log(`diff-fold: ${e.props.tool} ${decision} (isExpanded=${isExpanded}, fullscreen=${isFullscreen})`, { to: 'debug' })
    if (!summary) return inFull()

    const { Box, Button, Code, Text } = $.ui.resolve(e)
    // Clickable only under the fullscreen layout: there ctrl+o keeps the summaries and a click reaches a line. The main
    // screen reports no clicks, and ctrl+o already shows every diff there. No hotkey, so no key of a neighbour is taken.
    const toggle = (paths: readonly string[]) =>
      update($, openedAtom, now => (areOpen(paths, now) ? now.filter(path => !paths.includes(path)) : [...new Set([...now, ...paths])]))
    // Drawn before `next` gets a shell result without its diff. Claude Code before 2.1.295 refuses a clickable line, and a
    // hook that throws leaves the last answer of `next` standing: after that call the diff would be gone with no line for
    // it, before it the whole diff stays (measured, Claude Code 2.1.293).
    const rows = drawRows({ Button, Text }, summary, settings.icon, isFullscreen ? { opened, toggle } : undefined)
    const isShell = e.props.tool === 'Bash'
    // A shell command keeps its own output, drawn by the engine without the diff, or with the diff of only the files
    // that stay in full; the summary of the rest follows it.
    const shellOutput = summary.fullPaths ? withOnlyFiles(e.props.output, summary.fullPaths) : withoutEditDiff(e.props.output)
    const drawn = isShell && (await next({ ...e, props: { ...e.props, output: shellOutput } }))
    // The diffs of these files drawn by this mod, as long as they fit in what one drawing holds: the files that stay in
    // full come first, then the opened ones from the top.
    let room = MAX_DRAWN
    const drawHere = (paths: readonly string[]) => {
      const patches = patchesOf(e.props.output, paths, root, room)
      if (!patches) return undefined
      room -= lengthOf(patches)
      return drawPatches({ Box, Text, Code }, patches)
    }
    // Past a mod beneath, the engine draws a result only as it came, all diffs or none, so the files that stay in full are
    // drawn here, and the rest stays folded.
    let leftOut: RenderElement | undefined
    if (summary.fullPaths && drawn && !holdsEngine(drawn)) {
      leftOut = drawHere(summary.fullPaths)
      logLeftOut(leftOut ? 'this mod' : 'the engine')
      if (!leftOut) return ENGINE
    }
    // What an opened line shows. A tool that changes one file has the engine's own drawing. A shell command has the diffs of
    // the line's files, drawn here without the note the engine puts under each; what can't be drawn here the engine draws,
    // alone, or as the whole result when a mod beneath leaves that out.
    const diffOf = async (paths: readonly string[]) =>
      isShell ? (drawHere(paths) ?? (await inFull({ ...e, props: { ...e.props, output: diffOnly(e.props.output, paths) } }))) : inFull()
    const blocks: RenderElement[] = []
    for (const row of rows) {
      blocks.push(
        <Box flexDirection="column">
          {row.line}
          {row.opened.length > 0 && (await diffOf(row.opened))}
        </Box>,
      )
    }
    return (
      <Box flexDirection="column">
        {drawn}
        {leftOut}
        {blocks}
      </Box>
    )
  })
}
