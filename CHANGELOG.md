# Changelog

All notable changes to diff-fold. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed

- A diff that has to be seen no longer gets lost in another mod. shellcast draws shell commands and Write results itself, without the
  diff, so next to it a shell command that changed `.env` and `src/b.ts` showed a line for `src/b.ts` and nothing for `.env`, a
  Write to `.env` read `Wrote 10 lines`, and **▸ show diff** opened nothing. diff-fold handed such a result on and took for
  granted that the engine would draw it. Now it looks at what comes back: when the engine's drawing is missing, a sensitive file,
  one `keepFull` names and a folded diff that was opened are drawn by the engine past the other mod. The README had said that
  nothing breaks there, which was wrong. Checked in live sessions next to shellcast 0.2.9 with Claude Code 2.1.358; the tests also
  pass with 2.1.287 and 2.1.314.
- A shell command that changed a sensitive file and a few lines elsewhere gives `sensitive file` as the reason in the debug log, not
  `small or no change`. The diff stayed in full before, too.

## [0.3.0] - 2026-12-07

### Changed

- More files count as sensitive and stay in full, each by the rule the list already had: `CLAUDE.local.md`, which Claude
  reads as instructions like `CLAUDE.md`; what every new shell runs, Claude's Bash tool included (`.zshrc`, `.zshenv`,
  `.zprofile`, `.zlogin`, `.bashrc`, `.bash_profile`, `.bash_login`, `.profile`, fish's `config.fish` and `conf.d/`);
  MCP servers outside `.mcp.json` (`.claude.json`, `claude_desktop_config.json`, `.cursor/mcp.json`, `.vscode/mcp.json`,
  `.codex/config.toml`); package manager configuration that runs code on install (`.yarnrc`, `.yarnrc.yml`,
  `.pnpmfile.cjs`); and the instructions of more agents (`AGENTS.override.md`, `.github/instructions/`, the rules of
  Cursor, Windsurf and Cline). Until now an edit to any of them was folded into one line.
- The marketplace entry no longer repeats the plugin description; `plugin.json` is the one place it is kept. The two copies had drifted apart. Claude Code takes the description from `plugin.json` when the entry has none: checked with Claude Code 2.1.327, with a separate config, by adding a marketplace without the entry's description from a local path and reading `claude plugin list --available --json`.
- `check.sh`, and with it the CI, lints the code with Biome next to `tsc` and Prettier. Its recommended rules found no
  defect: two style rules are turned off with the reason in `biome.jsonc`, and the one regular expression that matches
  control characters on purpose says so.

## [0.2.0] - 2026-10-31

### Added

- The setting `keepFull` names files whose changes are never folded, as patterns in the style of `.gitignore` separated by
  commas, for example `migrations/, *.sql`. They are matched on the path inside the project, so `src/` does not match a
  parent folder named `src`. The setting only adds to the sensitive files and never takes one off, so `!` negation is not
  supported. Claude Code lists a setting with several values under `/plugin configure`, not in `/config`, and stores
  what is typed there as one text with commas; both that and a list in `settings.json` work (measured, Claude Code
  2.1.316).
- A change in more than one place says so: `Changed src/a.ts:41 and 2 more places (+12 −4)`. Until now the line named only the
  first changed line, so an edit with `replace_all` or a Write over an existing file read as one change at one spot. A place is a
  hunk of the diff, the block Claude Code draws for it.
- A change that moves only whitespace says so: `Changed src/a.ts:41 (+12 −12, whitespace only)`. Indentation, tabs,
  trailing spaces and blank lines count. A line break that moves does not, since `// x` and `run()` drawn onto one line comment
  the call out, and neither does whitespace inside a line, which may sit in a string, or lines that change places. Files in
  which whitespace carries meaning (Python, YAML, Makefiles, Markdown and others) never get the note: a reindent there can
  change what the code does, and the diff alone cannot tell. The list is not complete. Nor does a place get the note where text
  spans lines (a template literal, a triple-quoted string, a heredoc, a trailing backslash), since there the indentation is content.

### Changed

- More files count as sensitive and stay in full: `package.json` (its `prepare` and `postinstall` scripts run on
  `npm install`), `setup.py`, `.pre-commit-config.yaml`, lefthook and mise configuration, `.vscode/tasks.json` (a task can
  run when the folder opens), `.devcontainer/` and `.devcontainer.json`, and the instructions of other agents,
  `GEMINI.md` and `.github/copilot-instructions.md`. The rule behind the list is now written down next to it: a change
  acts without anyone reading it, because the file holds a secret, runs as a side effect of a routine command, or is
  read by an agent as instructions. `pyproject.toml`, `conftest.py` and lockfiles stay out.
- A Bash command that changed a sensitive file among others shows that file's diff in full and sums up the rest. Until
  now one sensitive file kept the whole diff, so with `package.json` on the list every `npm install` would have shown the
  lockfile in full. When every file is sensitive, or the rest is small, the whole diff still stays. The debug log says
  `folded, 1 file, 1 in full (sensitive file)`.
- A NotebookEdit is checked against the sensitive files too. Until now only Edit, Write and Bash were, so a notebook
  inside `.claude/skills/` or `.github/workflows/` was folded.
- The README and the debugging notes say that Claude Code records the files a Bash command changed only inside a git
  repository. Outside one there is no diff to fold even with `bashEditDiffEnabled` on (measured, Claude Code 2.1.316).
- Control characters and bidi marks in a file name are shown escaped, as `\x1b` or `\u202e`. A name holding U+202E,
  such as `report\u202efdp.ts`, can no longer pose as `reportst.pdf`, and an escape sequence in a name can't recolour the line. Claude Code 2.1.316 already
  replaced the bidi marks with `�` before the terminal, so the line was not wrong, but `�` hides what the name holds, and that
  replacement is the host's own behaviour, not something the mod API promises (measured with a live session).

### Fixed

- The checks run from one script, `check.sh`, which the CI and the contributing notes call. The step that lays down the types
  for `tsc` used to run `claude --plugin-dir . -p ok`, which is a full agent session in the clone with the contributor's own
  hooks and settings. Locally it picked up open to-do lists from a memory plugin and carried on with them, up to amending
  commits on the current branch. It now runs `-p /exit`, which Claude Code handles without a model call, with no tools, no user
  settings and no saved session (measured, Claude Code 2.1.316).

## [0.1.0] - 2026-10-31

### Added

- One summary line per file in place of the diff under Edit, Write, NotebookEdit and file-changing Bash calls, with the path
  relative to the project, the first changed line and the added and removed counts. A Bash call is judged small by all its files
  together. Small diffs, diffs held for review, failed calls and the expanded transcript on the main screen stay in full.
- Changes to sensitive files stay in full however large they are: secrets and credentials (`.env*`, `.npmrc`, `.netrc`,
  `.pypirc`, keys, `.ssh/`), what runs on its own (`.git*` files, `.git/`, `.husky/`, `.github/workflows/` and
  `.github/actions/`, `.mcp.json`, `hooks.json`) and what steers Claude or another agent (`settings*.json`, `CLAUDE.md`,
  `AGENTS.md`, and the agents, commands, skills, hooks, rules and output styles in `.claude/`), in any case. A summary line
  would hide what a change to them does. A Bash command that touched one of them keeps its whole diff; the debug log says
  `sensitive file`.
- A Bash call has a diff to fold only when Claude Code records the files it changed. Its setting `bashEditDiffEnabled`, in the
  user settings, turns that on in every permission mode; it is optional, and without it the call shows no diff (measured in the
  `acceptEdits` and `bypassPermissions` modes, Claude Code 2.1.314). The README explains it under "Bash commands".
- `/diff-fold` switches between summaries and full diffs; the choice is kept across sessions. If it cannot be saved, the switch
  still holds for the session and says so.
- Under the fullscreen layout, where ctrl+o keeps the summaries, a **▸ show diff** button under each summary opens that one diff
  in full and **▾ hide diff** folds it again. It has no hotkey, so it takes no key from another mod, and it is left out on the
  main screen: there a click does not reach it (measured, Claude Code 2.1.314) and ctrl+o shows every diff.
- Settings `smallDiffLines` and `icon`.
- One line per decision in the debug log (`--debug-file`): folded or in full, why, and the `isExpanded` and fullscreen values.

### Differences from hide-diffs, which diff-fold is derived from

- No line above the prompt. hide-diffs needs one: a key chord reaches only a button that is drawn. The switch here is a command,
  so nothing has to stay on screen.
- A Bash command that changed files lists each file (up to three, then a count) instead of `Changed 3 files`. A file Claude Code
  has no diff for, such as a binary one, is named with `(no diff)` next to the files that have one instead of being only
  counted.
- The expanded transcript (ctrl+o, `--verbose`) shows every diff in full on the main screen; under the fullscreen layout the
  host reports rows as expanded that it draws folded, so there a button opens one diff and `/diff-fold` switches all.
- A failed notebook edit keeps its result.
- Grouped tool rows, shell command rows and the session tally are left out: diff-fold draws only the result block of an edit.
