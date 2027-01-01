// How a summary is drawn: one dim line per file, `🔶 Changed src/a.ts:42 (+12 −3)`, the counts in the theme's
// colours for added and removed. Also how a diff is drawn that a mod beneath left out. Takes the elements of the surface
// that draws, so it needs no `$`.

import type { EngineInterface, RenderElement, RenderNode } from 'claude-code'

import type { Patch, Summary } from './summary'

type Elements = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Text'>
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

export function drawSummary({ Box, Text }: Elements, summary: Summary, icon: string): RenderElement {
  const lead = icon ? `${icon} ` : ''
  return (
    <Box flexDirection="column">
      {summary.files.map(file =>
        file.change ? (
          <Text dimColor>
            {lead}
            {file.verb} {file.where}
            {placesNote(file.places)} (<Text color="success">+{file.change.added}</Text> <Text color="error">−{file.change.removed}</Text>
            {file.whitespaceOnly ? ', whitespace only' : ''})
          </Text>
        ) : (
          <Text dimColor>
            {lead}
            {file.verb} {file.where} (no diff)
          </Text>
        ),
      )}
      {summary.more > 0 ? (
        <Text dimColor>
          {lead}and {summary.more} more {summary.more === 1 ? 'file' : 'files'}
        </Text>
      ) : null}
    </Box>
  )
}
