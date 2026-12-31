---
name: open-pr
description: Takes a finished change in term-code to an open pull request - a branch from the current origin/main, the checks that fit the change, a commit, a push and a PR whose title fits the release description. Use it whenever the user wants a change committed, pushed or turned into a PR in this repository ("zrób PR", "otwórz PR", "zrób commit i wypchnij", "open a PR", "wyślij to na GitHuba"), and at the start of a change, to create the right branch.
---

# Open a pull request

The rules are in `.claude/rules/devops.md` (Git, CI/CD), `code-quality.md` and `security.md`. This is the order of work and the places where it is easy to go wrong.

## What the user has agreed to

A request for a PR covers the commit, the push and the PR. A request for a commit alone covers only the commit. If the user asked for neither, finish the change on a branch, show it and ask. The user merges PRs; never merge one or turn on auto-merge.

## 1. Branch

```sh
git fetch origin
git status -sb
gh pr list --head "$(git branch --show-current)" --state all
```

- The user often merges a PR during a session. If the PR of the current branch is merged, start a new branch; a commit added to the old one would reach nobody.
- Start from `origin/main`, because the local `main` may be old: `git switch --no-track -c <type>/<name> origin/main`. Uncommitted changes move along. If Git refuses because of a conflict, stop and ask instead of using `stash`, `reset` or `checkout --`.
- One branch holds one logical change. Leave out unrelated changes and tell the user about them.

## 2. Checks

Choose them by what has changed compared with `origin/main`:

| Change | Checks before the PR |
|---|---|
| documentation alone (`docs/`, `.claude/`, `.md`) | the files, commands and links it mentions exist |
| workflows (`.github/`) | the YAML parses to the intended values; for a script, a run of its logic on real data that changes nothing on GitHub |
| code, tests, build or dependencies | `make check` and `make audit` |
| packages or the image | also `make package test-package` or `make image test-image audit-image`, because a PR does not test them |

- `make check` rebuilds `out/`. First run `pgrep -fl out/cli.mjs`: if the user has the program open, ask them to close it.
- `make audit` does not depend on `make check`, so run both at the same time.
- A change in behavior also needs tests and, where the rules say so, an update of `README.md` or `docs/`.
- If a check fails, fix the cause or stop and show the output. If one was skipped, say so in the PR.

## 3. Title

The release description is made from the titles of merged PRs (`docs/pipeline.md`, "Release description"), so the title is text for users. Ask one question: would someone who uses the program notice this change?

- **Yes:** `feat:`, `fix:` or `perf:`, written from their point of view. `fix: open the typed item when the server answers out of order`, not `fix: race in the open dialog`.
- **No:** `build:`, `ci:`, `test:`, `docs:`, `refactor:` or `chore:`, even when it repairs something. The PR from the branch `fix/make-pinned-node` was rightly called `build: use Node from .tools in every make command on macOS`.
- `!` after the type marks a change that breaks something for users.

## 4. Commit

```sh
git add <files>
git diff --cached
git config user.email
```

- Add files by name, not with `git add -A`, and read the staged diff: the repository is public, so look for secrets, private addresses and local paths.
- The e-mail address must be a GitHub `noreply` one. If it is not, stop and ask; do not change the configuration yourself.
- Conventional Commits, in English. The body says why, when the title does not make it obvious. Add the attribution lines that the session requires.

## 5. Push and PR

```sh
git push -u origin <branch>
gh pr create --base main --head <branch> --title "<title>" --body-file - <<'EOF'
<body>
EOF
```

- Push only this branch, by name. Never use `--all` or `--mirror`, because old local branches are not meant for the public repository, and never push to a remote other than `origin`.
- If Git asks for a password, use the sign-in from `gh` for this one command: `git -c credential.helper= -c credential.helper='!gh auth git-credential' push -u origin <branch>`.
- The body is short and in English: what was wrong or missing, what changes, how it was checked, and what could not be checked before the merge. For example, a workflow started by `workflow_run` always comes from `main`, so its change is visible only after the merge.

## 6. Report

Give the user the link, what the PR contains and what is still unverified. Call the checks green only after `gh pr checks <number>` shows it. A macOS job cancelled after 15 minutes without a machine is not a failure of the change; the `rerun` workflow starts it again by itself.
