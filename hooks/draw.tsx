// How a summary is drawn: one dim line per file, `🔶 Changed src/a.ts:42 (+12 −3)`, the counts in the theme's
// colours for added and removed. Also how the diff of a single file of a shell command is drawn. Takes the elements of the
// surface that draws, so it needs no `$`.

import type { EngineInterface, RenderElement, RenderNode } from 'claude-code'

import type { Patch, Summary } from './summary'

type Elements = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Button' | 'Text'>
type DiffElements = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Text' | 'Code'>

// The engine's own drawing of the result as this mod received it. Ref 0 is no number `next` handed out, so the engine
// takes the props from here, and no mod beneath has a say in it.
export const ENGINE: RenderElement = { type: 'engine', ref: 0 }

// Whether the engine's drawing is anywhere in what `next` answered. A mod beneath that draws the result itself leaves it
// out, and with it the diff: shellcast draws nothing for a shell command under the fullscreen layout, and one line
// without the diff for a Write.
export const holdsEngine = (node: RenderNode): boolean =>
  typeof node !== 'string' && (node.type === 'engine' || ('children' in node && (node.children ?? []).some(holdsEngine)))

// The diffs of single files of a shell command, close to how the engine draws them, which can only draw all or none.
export function drawPatches({ Box, Text, Code }: DiffElements, patches: readonly Patch[]): RenderElement {
  return (
    <Box flexDirection="column">
      {patches.map(patch => (
        <Box flexDirection="column">
          <Text>
            <Text dimColor>{'  ⎿  '}</Text>
            {patch.verb} <Text bold>{patch.where}</Text>
            {patch.change.added > 0 && <Text color="success"> +{patch.change.added}</Text>}
            {patch.change.removed > 0 && <Text color="error"> -{patch.change.removed}</Text>}
          </Text>
          <Box paddingLeft={5}>
            <Code format="diff" path={patch.path} source={patch.source} />
          </Box>
        </Box>
      ))}
    </Box>
  )
}

// ` and 2 more places` after the first changed line, nothing for a change in one place.
const placesNote = (places: number | undefined) => (places && places > 1 ? ` and ${places - 1} more ${places === 2 ? 'place' : 'places'}` : '')

// Whether every one of these files is opened: what the arrow of a line shows and what the next click on it undoes.
export const areOpen = (paths: readonly string[], opened: readonly string[]) => paths.every(path => opened.includes(path))

// One line of a summary, and the files whose diff belongs below it because a click opened them.
type Row = { line: RenderElement; opened: readonly string[] }
// What makes the lines clickable: the opened files of this result, and what a click on a line does with its files.
type Fold = { opened: readonly string[]; toggle: (paths: readonly string[]) => void }

// The lines of a summary. With `fold` a line that has a diff behind it is a button as a whole, led by an arrow; the others
// are indented by as much. Claude Code before 2.1.295 refuses such a button and throws here.
export function drawRows({ Button, Text }: Elements, summary: Summary, icon: string, fold?: Fold): Row[] {
  const lead = icon ? `${icon} ` : ''
  const rowOf = (index: number, paths: readonly string[], text: RenderNode[]): Row => {
    const isOpen = fold !== undefined && paths.length > 0 && areOpen(paths, fold.opened)
    const arrow = !fold ? '' : paths.length === 0 ? '  ' : isOpen ? '▾ ' : '▸ '
    const line = (
      <Text dimColor>
        {arrow}
        {lead}
        {text}
      </Text>
    )
    if (!fold || paths.length === 0) return { line, opened: [] }
    const button = (
      <Button key={`diff-${index}`} plain onPress={() => fold.toggle(paths)}>
        {line}
      </Button>
    )
    return { line: button, opened: isOpen ? paths : [] }
  }
  const rows = summary.files.map((file, index) =>
    rowOf(
      index,
      file.path === undefined ? [] : [file.path],
      file.change
        ? [
            `${file.verb} ${file.where}${placesNote(file.places)} (`,
            <Text color="success">+{file.change.added}</Text>,
            ' ',
            <Text color="error">−{file.change.removed}</Text>,
            `${file.whitespaceOnly ? ', whitespace only' : ''})`,
          ]
        : [`${file.verb} ${file.where} (no diff)`],
    ),
  )
  if (summary.more > 0) rows.push(rowOf(rows.length, summary.morePaths ?? [], [`and ${summary.more} more ${summary.more === 1 ? 'file' : 'files'}`]))
  return rows
}
