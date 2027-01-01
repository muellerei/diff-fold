# How diff-fold is built

A map for reading the code. The reasons stay in the comments at the places named here.

## Modules

Only `hooks/register.tsx` talks to the host. Everything that judges, counts or formats is a pure module with no `$`, tested without a
session:

| Module         | Does                                                                                                                                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `summary.ts`   | `summarize`: from a tool's result to the lines that replace its diff, or why the diff stays in full (the reason the debug log names). All rules about what is folded live here; whether a row is open is the host's state, in `register.tsx`. |
| `counts.ts`    | Lines added and removed, the first changed line, how many places a patch changes and whether it moves only whitespace, a notebook cell's change.                                                                                              |
| `paths.ts`     | `relativeTo`: a path relative to the project root, on Windows too.                                                                                                                                                                            |
| `config.ts`    | The settings from `plugin.json`, with their defaults.                                                                                                                                                                                         |
| `draw.tsx`     | How a summary is drawn, and the diff of a single file of a shell command.                                                                                                                                                                     |
| `register.tsx` | The hooks: `session.start` registers `/diff-fold` and restores the choice, `command.run` switches it, `ui.render` on `ToolResult` draws the summary and, under the fullscreen layout, the diff below a line that was clicked.                 |

The loader lets a module hand `$` only to functions of the same file, so the split follows that line: the host stays in
`register.tsx`, the rest takes plain values.

## Rules a change keeps

- diff-fold draws only `ToolResult`. Tool rows, grouped rows and the area above the prompt belong to the engine and to other mods.
- Anything held for review (`staged`), failed, touching a sensitive file or one the keepFull setting names (`fullReason`), or expanded (`isExpanded`) is
  drawn by the engine. A Bash command splits per file: the engine draws the diffs of the files that stay in full (`withOnlyFiles`), the
  summary names the rest. `isExpanded` counts on the main
  screen only: under the fullscreen layout the host reports rows as expanded that it draws folded.
- `next(e)` asks the mods beneath before the engine, and one of them may answer with a drawing of its own that has no diff (shellcast
  does). A diff that has to be seen (`fullReason`) or that this mod folds and the person opened must not get lost there, so
  `holdsEngine` looks for the engine's element in the answer, and without it the mod returns `ENGINE`, the engine's drawing of the
  result as it came. That one is all diffs or none, so a shell command split per file draws the files that stay in full itself
  (`patchesOf`, `drawPatches`), or falls back to `ENGINE` when `Code` can't draw one of them. A mod beneath that draws a diff of its
  own is overruled too, since nothing in its tree says that it is one. Any other result is left to the mod beneath.
- Every result of a folding tool leaves one line in the debug log: the tool, folded or in full and why, `isExpanded` and
  fullscreen. A second line follows when a mod beneath left the diff out, and says who drew it instead. Never in the transcript,
  never a path or text from the result.
- A line is a button only under the fullscreen layout, the one surface that reports clicks, and has no hotkey. It stays where it
  is when it opens, with the diff below it. Which files are open is kept per result (`memberOf`) and per session.
- An opened Edit, Write or NotebookEdit goes on whole (`next(e)`), so its diff is the engine's own drawing. An opened file of a
  shell command is drawn here (`patchesOf`, `drawPatches`). `Code` refuses control characters, such as the line ends of a CRLF
  file, and the host cuts a drawing at 100000 characters, so the diffs drawn here share a budget (`MAX_DRAWN`). One that can't
  be drawn here is handed to the engine alone (`diffOnly`), below its own line. The engine could draw every opened file that way,
  but it puts a two-line note under each (seen with Claude Code 2.1.358). When a mod beneath leaves that drawing out, the engine
  draws the whole result there.
- The lines are drawn before `next` gets a shell result without its diff. Claude Code 2.1.287 to 2.1.294 refuse a button that holds
  `Text`, and the hook throws. When a hook throws, the host keeps the last answer of `next`: after that call the diff was gone and
  no line named it, before it the whole diff stays, with an error in the transcript (measured, Claude Code 2.1.293). `engines` in
  `plugin.json` can't keep such a version out, since Claude Code reads it only from 2.1.323 on.
- A Bash result is handed on to the engine without its `bashEditDiff`, or with only the diffs of the files that stay in full
  (`withOnlyFiles`), so the command's own output is drawn as the engine draws it.
- `bashEditDiff` exists only when Claude Code records the changed files, which its setting `bashEditDiffEnabled` decides. A mod
  can't set it (user or managed settings only), so diff-fold documents it instead of switching it.
- A file without a diff is named from `bashEditDiff.changedFiles`, and no more of them than `moreFiles` counts. Measured with
  Claude Code 2.1.314: a binary file is in `changedFiles` and `moreFiles`, not in `files`; a file too large to diff sets
  `unavailable` and names nothing. Not every changed file is there: with Claude Code 2.1.316 a `sed -i` over a file whose name
  holds an escape character changed it, and `bashEditDiff` left it out of `files` and `moreFiles` alike, so the summary neither
  names nor counts it (measured). A mod sees only what the host reports.
- Every name in a summary goes through one gate in `summarize`, which writes control characters and bidi marks as `\xNN` or
  `\uNNNN`. Claude Code's own replacement of bidi marks with `�` in a mod's text is measured behaviour, not API, and says less.
- A NotebookEdit result carries `edit_mode` (`replace`, `insert`, `delete`), which the summary does not read. Measured with Claude
  Code 2.1.316: on `insert`, `cell_id` is the new cell's id, not the one it was inserted after, and `old_source` is absent; on
  `delete`, `old_source` holds the removed cell and `new_source` is empty. So both name the right cell, and the counts read
  `(+N −0)` and `(+0 −N)` under the verb `Changed`.
- State the drawing reads is in `$.state` (`types/index.d.ts`); the choice is also in `$.store`, so it outlives the session. The open rows are
  not stored.
