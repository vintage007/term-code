---
name: soak-test
description: Leads a long test of a finished term-code image from the start to a written report - starts the tester in Docker, stops it, finds the cause of every failure in the logs, fixes the program or the tester, confirms the fixes with fast testers and adds the run to the history in docs/soak-tests. Use it whenever the user wants a long or complex test, asks how one is going, wants it stopped or its logs analysed, or wants the results written down ("uruchom testera", "zrób długi test", "test przez dobę", "zatrzymaj test", "przeanalizuj logi", "jak idzie test?", "podsumuj testy", "soak test"). The `release` skill uses it for every release candidate.
---

# Run a soak test and learn from it

How the tester works, its options and its files are in `docs/soak-test.md`, and the log of the program in `docs/logs.md`. This is the order of work, and what the earlier runs in `docs/soak-tests/` have taught. Read the newest report there first, because its "Left open" is where to look again.

The tester runs only on the user's computer: never in CI, a package or the published image.

## 1. Start

```sh
docker ps --filter name=term-code
SOAK_HOURS=12 make soak SOAK_IMAGE=ghcr.io/vintage007/term-code:0.2.0-rc1
```

If the user has not said how long the test should run, ask before the start, and recommend one of these:

| `SOAK_HOURS` | When |
|---|---|
| `2` | a few small fixes: one to four sessions, enough for races, but not for what grows with time |
| `12` | the usual choice before a final version: a night. The first run, which found 12 problems, took 13 hours |
| `24` | big changes in the protocol, files, memory or the server |
| not set | the user wants to stop it themselves |

- If a tester is already running, ask before you replace it.
- Test a release candidate, or an image built from a commit (`make package image`). With uncommitted code nobody can later say what was tested.
- Remind the user that the computer must not sleep (`caffeinate -is`, connected to power).
- After a few minutes look at `report.md`. A failure this early is usually a mistake of the tester, and it would repeat for hours.
- With a length, wait for the end in the background: `docker wait term-code-soak-soak-1`. It prints `1` when the tester gave up after 10 failures in a row.
- The run outlives the session, so save a memory with its start, length, image and folder, and what to do after it, also the step of `release`. Delete it after the analysis.
- While it runs, do not run the project's tests on the same computer. If you must, write down the times, because the measurements from those minutes are worthless.

If the program ends by itself during the run, do not wait: find the cause, fix it and start again.

## 2. Stop and look

Stop it when the user says so. After the agreed time it ends by itself, and the first command only removes the container:

```sh
make soak-stop
.claude/skills/soak-test/scripts/summary.sh logs/<start of the run>
```

Then, in this order:

1. **Failures, grouped by cause.** The same missing text in many actions is usually one cause, and it may be in the action before. In `failures/` there are the screen and the last log entries; for the rest, take the minute before the failure from `term-code/`.
2. **Who is wrong.** Write down the order of events that gives exactly this screen. If a person doing the same would be surprised, it is the program. If the tester did not wait for the right thing, it is the tester. Of the first 17 failures 13 were mistakes of the tester.
3. **Errors and warnings that no action explains** (`report.md`).
4. **Times.** The same median for many different actions is a timer. Waits of seconds are a pause between checks. Compare with the previous report.
5. **Load** (`load.html`, the same by hour in `report.md`). Look for a processor that does not calm down at the pace of a person, and for waits that grow together with it. Compare the client and the server, not the whole container: the tester, Git and the shell are in it too.
6. **Memory** within one session, not between sessions; the lines in `load.html` break between them. To prove a leak, repeat one action several hundred times and read `heapUsed` after `global.gc()`.
7. **What was not tested.** Which sequence of ordinary actions does the tester never do? The worst problem of the first run, a crash after `Ctrl+Z` in a reopened file, was in such a sequence.

Keep notes in `logs/notes.md`, in English, one point for each cause. The logs contain every key, so they never leave the computer.

## 3. Fix

- Begin with a test that fails because of the problem, as in `flaky-test`. If nothing reproduces it, say so; do not present a guess as a fix.
- Check whether the newest released version has the problem too. The user needs to know that, and it decides about a release.
- A mistake of the tester is fixed in `test/soak/`, separately from the program (`test:`). A problem that it could not find gets a new action.
- One branch for each thing that the user would want to merge separately; what ends the program goes alone and first. Run `make check` on every branch, not only on all of them together: one fix can hide a problem in the test of another. Run one set at a time, because two at once make tests time out.

## 4. Confirm

Build an image with all the fixes, then start four testers at once at a fast pace:

```sh
.claude/skills/soak-test/scripts/burst.sh term-code:<version> 0.15
```

Nine minutes gave 10834 actions, and races show best at this pace. Every failure goes back to step 2. Races in the protocol, signals and watching files often appear only on Linux, so passing tests on a Mac are not enough. If the problem was memory or something that grows, repeat the long run.

## 5. Write it down

Every long run gets a report, also one that found nothing:

- `docs/soak-tests/<date of the start>.md`, with the parts of the previous one: what was tested, problems of term-code with the cause and the fix, mistakes of the tester, before and after, conclusions, left open;
- a row in the table in `docs/soak-tests/README.md`.

Take every number from the results again, not from memory. Say what was not tested. The repository is public: no private paths, names or content of the logs.

If a conclusion changes how the next test should be done, change this skill or `docs/soak-test.md` too.

## 6. Hand it over

Tell the user, in plain words: how long it ran, how many actions failed and why, what was wrong in the program, and whether a release is needed. Open the PRs with the `open-pr` skill once the user agrees; the report may go together with the last of them or alone as `docs:`. During a release go back to step 5 of the `release` skill: it says what the result means for the candidate and when these PRs may be merged.

Images and folders in `logs/` take up space. Offer to remove the ones you created; the newest run stays, because the next one is compared with it.
