---
name: clean-up
description: Removes what work on term-code has left on this computer - results of soak tests in logs/, Docker images, containers and volumes, worktrees, scratch folders and scripts of ended sessions, temporary folders of tests and forgotten processes. It lists everything with sizes, says what is worth keeping, and deletes only what the user has confirmed. Use it whenever the user wants to clean up, free space or know what takes it ("posprzątaj", "usuń stare logi", "usuń niepotrzebne obrazy", "wyczyść po testach", "usuń pliki tymczasowe", "zwolnij miejsce", "co zajmuje miejsce?", "kończy mi się dysk", "clean up"), and offer it after a release, a soak test or a longer piece of work.
---

# Clean up after the work

Builds, tests and releases leave gigabytes behind, and nothing deleted here comes back. Names are not proof: a folder called `term-code-proba` in `/tmp` looked like a leftover of a test, but it was made for the user to try the program, and it had a file they had edited. So the order is always the same: look, propose, ask, delete by name, check.

A request to clean up is a request for a proposal. It is consent only for things that the user has named exactly.

## 1. Look

```sh
.claude/skills/clean-up/scripts/survey.sh
```

It only reads and takes about 10 seconds. Square brackets say what speaks for keeping something.

| What | Propose to remove | Keep, or ask about it separately |
|---|---|---|
| runs in `logs/` | older runs whose conclusions are in `docs/soak-tests/` or in `logs/notes.md` | the newest long run, because the next one is compared with it, and `logs/notes.md` |
| images of this project | candidates, `term-code:…` built here, `term-code-soak`, experiments `tc-…` | the released version |
| other images | – | the ones that a script uses, because the next test would download them again; the rest may belong to another project |
| containers and volumes | testers that have ended | volumes without a name; a tester that runs; the volume `term-code`, which has the user's settings and unsaved files |
| worktrees | nothing uncommitted and nothing unpushed | the others |
| scratch folders of sessions | sessions that have ended | the folder of this session, and the ones that changed in the last 24 hours, are used by a process or are mentioned by another project |
| temporary folders | those from `survey.sh temporary`, when no test is running | the ones listed by name |
| processes | `its program is gone` | the others |
| `.tools/grype`, `dist/` | when space is needed: they come back, but as a download of gigabytes or a build | `.tools/node*`, `node_modules/`, `out/` |

Then look inside everything that the table does not settle. In scratch folders search for what exists nowhere else: patches, notes, copies of the repository with changes, and trial projects that were given to the user. Tell the user about each of them instead of counting it among the rest. Look at Git repositories there with `git --no-optional-locks`, because an ordinary `git status` changes a file and the survey then says that the folder has changed lately.

- In a copy of the repository only the files that Git does not know matter:

  ```sh
  find <copy>/src <copy>/test -type f | while IFS= read -r file; do
    git cat-file -e "$(git hash-object --no-filters "$file")" 2> /dev/null || echo "$file"
  done
  ```

- A volume without a name can belong to any project. Look with `docker run --rm --network none --volume <name>:/volume:ro <image> ls -A /volume`, using an image that is already here.

Some things are never part of a clean-up: `~/.term-code` (settings and recovered files), local branches, tags, published versions, and the images, volumes and scratch folders of other projects. The Docker build cache is shared by all projects, so only give its size and the command `! docker builder prune --force`, and say that it slows down the next build in every project. Without `--force` the command waits for an answer that cannot be typed after `!`, and removes nothing.

## 2. Ask

Show a table in plain words: what it is, how much space, and your proposal. Say which things cannot be recreated, which come back by themselves, and which were made in other sessions. Give the sum as "up to": images share layers, and on a Mac copies made with `cp -c` share their content, while `du` counts each of them in full. The first clean-up had 12.6 GB on the list and gave back 5.3 GB.

End with one question that names exactly what would be deleted and what stays. Save the list of paths and names in the scratchpad, so that later you delete this list and not a new one.

## 3. Delete

Run the survey again first. Another session may have started a tester or a worktree since the question, and what is used now stays.

- Use the full names from the list. No `prune`, no wildcards and no `--force`: when Docker or Git refuses, something still uses the thing, so find out what.
- Images: `docker image rm <names>`. Containers: `docker rm --volumes <names>`, because otherwise the volumes that the image creates stay without a name; a tester with `make soak-stop`. Volumes: `docker volume rm <names>`.
- Worktrees: `git worktree remove <folder>`. The branch stays.
- Folders: `rm -rf` with full paths. Copies made for a tester have a link to the real `logs/`; find links with `find <folder> -maxdepth 2 -type l` and remove them first.
- Temporary folders: their names may contain spaces, so read the saved output of `survey.sh temporary` line by line:

  ```sh
  while IFS= read -r folder; do rm -rf "$folder"; done < <saved list>
  ```

- Processes: check with `ps -p <pid> -o args` that the number still belongs to the same program, then `kill <pid>`.

## 4. Check and report

Run the survey once more, and start what had to survive, for example `docker run --rm ghcr.io/vintage007/term-code:<version> --version`. Compare `docker system df` and `df -h .` with the state from before, and report the difference, not the sizes from the list.

Tell the user how much space came back, what stayed and why. Correct `session.md` and your memory if they mention something that is gone.

If the same kind of leftover appears every time, look for what leaves it, such as a test that does not end its server, and propose a fix. Cleaning again and again would only hide it.

## Leave less behind

The survey recognises things by their names and places. During other work, keep temporary files in the scratchpad of the session, begin the names of your own images with `tc-`, and remove worktrees and copies as soon as their PR is merged.
