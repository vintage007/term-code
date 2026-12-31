---
name: flaky-test
description: Finds out why a test in term-code fails only sometimes, or failed in CI on a change that cannot be the cause, then fixes the cause and proves the fix with numbers. Use it whenever a test is red in CI but passes locally, passes after a rerun, or times out now and then ("test padł na macOS", "CI jest czerwone", "test raz przechodzi, raz nie", "niepewny test", "zbadaj, czemu test nie przeszedł", "flaky test", "Timed out waiting for"), and before rerunning any job that started and failed.
---

# Fix an unreliable test

A test that fails now and then is a report about a race, and at first nobody knows whether the race is in the test or in the program. Three cases from this repository, each with a different kind of cause:

| Case | What was wrong |
|---|---|
| PR #14, `Ctrl+O opens the chosen file` | **the program**: answers from the server came in another order, and a user could open the wrong file |
| commit `aa61d16`, `ends the shell on exit` | the test looked before the system had ended the shell |
| PR #19, `in the terminal selects, copies and switches tabs` | the test sent a second Ctrl+C that bash does not always handle the same way |

So suspect the program first. A rerun, a longer timeout, a retry or a skipped test would have hidden the bug from #14. That is why such jobs are never repeated automatically (`.claude/rules/devops.md`). Rerun one by hand only when the cause is known, and with the user's consent.

## 1. What failed

```sh
gh pr checks <number>
gh run view <run> --attempt <attempt> --log --job <job>
```

- Always give `--attempt`. Without it `gh` shows the log of the newest attempt, which may be a green one, even for a job from an older attempt.
- "The job was not acquired by Runner" in the annotations means that there was no machine. That is not a failed test, and `rerun.yml` handles it.
- After `failing tests:` the log has the name of the test, what it waited for, and the screen at that moment. Compare the screen with the condition: it usually shows whether the program did the right thing.

Then check the history. The script lists the tests that failed in the newest runs, also in attempts that later passed:

```sh
.claude/skills/flaky-test/scripts/failures.sh
```

The same test on unrelated branches means that the current change is not the cause. A test that has never failed before, in code that the change touches, probably is not a flaky one.

## 2. A cause you can explain

Read the test, `test/e2e/harness.ts` and the code behind it, and write down the order of events that gives exactly the screen from the log. Races seen here:

- the condition was already true before the key, so the test did not wait for anything;
- the effect is visible, but Git, the shell or a process has not finished yet;
- answers of the server come in another order than the questions;
- a menu or a question covers the line that the test reads;
- `Escape` right before another key is read as `Alt` with that key;
- keys sent in a row reach the shell while it is changing its mode.

## 3. Reproduce it

Without this, a fix is a guess. Build, then repeat the test for 50 seconds; use the full name of the test, without the names of its groups:

```sh
make build
.claude/skills/flaky-test/scripts/repeat.sh out/test/e2e/mouse.test.mjs 'name of the test'
.claude/skills/flaky-test/scripts/repeat.sh out/test/e2e/mouse.test.mjs 'name of the test' linux
```

- First run `pgrep -fl out/cli.mjs`: `make build` replaces `out/`, so ask the user to close the program if it is open.
- `linux` needs Docker and gives each run one processor. Some races appear only on a slow machine.
- If it never fails, take the suspected part out of the program, for example the shell alone in `node-pty`, and vary the delay between the steps. For PR #19 this gave 22 failures in 1381 trials, while the whole test passed 269 times on the Mac and 196 times in Linux.
- If that does not work either, force the order from step 2 in a unit test, for example with a server whose first answer comes last.

If nothing reproduces it, say so and show what you know. Do not present a guess as a fix.

## 4. Fix the cause

- **In the program:** a test that forces the bad order and fails without the fix. The PR is a `fix:`, described the way a user would notice it.
- **In the test:** wait for the state that the next step really needs, or remove the step that causes the race. The PR is a `test:`.
- Use the same fix in other tests with the same pattern; `git grep` finds them.

## 5. Prove it

1. Repeat the test as in step 3, before and after the fix, and give both numbers. If it failed once in 100 runs, 50 good runs prove nothing: have at least three times as many as it took on average to see one failure.
2. Check that the test still catches a broken program. Break the behavior it guards in a copy, so that `out/` and the working tree stay untouched:

   ```sh
   copy=$(mktemp -d)
   for entry in $(ls -A | grep -vxE '\.git|out|dist'); do cp -cR "$entry" "$copy/"; done
   # break the program in $copy/src
   TERM_CODE_COMMIT=$(git rev-parse HEAD) make -C "$copy" build
   "$copy/.claude/skills/flaky-test/scripts/repeat.sh" out/test/e2e/mouse.test.mjs 'name of the test'
   ```

   All runs must fail. The copy has no Git data, so the build needs the commit in `TERM_CODE_COMMIT`. On Linux use `cp -R`. Delete the copy afterwards.
3. `make check` and `make audit`.

## 6. Hand it over

Keep the fix on its own branch, separate from the PR where the test failed, and open the PR with the `open-pr` skill once the user agrees. Its description has the cause, the numbers from step 5 and a link to the failed run.

The PR that was blocked needs one of these, and the user decides:

- `gh run rerun <run> --failed` repeats the job with the old test, which will probably pass;
- **Update branch** after the fix is merged takes the new test, but runs all the checks again. A rerun does not take it, because it uses the old merge with `main`.
