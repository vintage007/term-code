---
name: release
description: Leads a term-code release from the version number to the published final version - proposes the number, opens the version PR, follows the checks and the release candidate, runs the soak test on it, repeats this with the next candidate until no problem is left, hands the approval to the user and checks what was published. Use it whenever the user wants a new version or a candidate, or asks where a release stands ("zrób wydanie", "wydaj nową wersję", "podnieś wersję", "zrób rc", "co z wydaniem?", "czy rc jest gotowe?", "zatwierdziłem", "release 0.2.0"), also when the release was started in another session or by hand.
---

# Release a version

How it works is in `docs/pipeline.md`, and the steps for a person are in `README.md` ("New release"). This is who does what, how to wait, and what to check. A release takes hours or days and often several sessions, so always begin with the state on GitHub, not with what you remember.

## Who decides

A request for a release covers the version PR, following the runs and the soak test of every candidate. These stay with the user:

- **the number** of the version;
- **merging** every PR;
- **the length** of the soak test, or skipping it;
- **leaving a problem** of the program for a later version;
- **the approval** of `final-release`. `gh` is signed in as the user, so the API would accept an approval from you. Never send one: this approval is the only moment when a person decides what gets published. A soak test without problems does not replace it.

Ask before you push a tag, start `release.yml` by hand, or change a published release. Never move or delete a tag or a published version, because someone may already have downloaded it.

## 1. Where the release stands

```sh
git fetch origin --tags
version=v$(git show origin/main:package.json | jq -r .version)
echo "on main: $version"
git ls-remote --tags origin "$version" "$version-rc*"
gh release list --limit 5
gh run list --workflow checks.yml --branch main --event push --limit 1
gh run list --workflow release.yml --limit 5
gh pr list
docker ps --all --filter name=term-code-soak --format '{{.Names}} {{.Status}}'
grep -lF "term-code:${version#v}-rc" logs/*/report.md    # soak tests of the candidates
```

| State | Continue with |
|---|---|
| `$version` has a tag without `-rc`, and its release is published | step 2, a new version; or step 7, if the documentation still has the old number |
| a PR with a new version is open | the user merges it |
| the version is new and has no tag | step 3 |
| the newest tag is `-rcN`, without a soak test | step 4 |
| a soak test of `-rcN` is running, or nobody has looked at its results yet | step 5 |
| `-rcN` has passed the soak test, or the user has skipped it | step 6 |
| `$version` has a tag without `-rc`, but no published release | step 6, after the approval |

## 2. The version PR

List what has changed since the last final version. `gh release view` without a tag never shows a candidate:

```sh
previous=$(gh release view --json tagName --jq .tagName)
COMMITS=$(git rev-list "$previous..origin/main") gh pr list --base main --state merged --limit 1000 \
  --json number,title,mergeCommit \
  --jq '.[] | select(.mergeCommit.oid as $merge | env.COMMITS | contains($merge)) | "#\(.number) \(.title)"'
```

- Propose a number and let the user choose. Before `1.0.0`: `feat:` or a title with `!` raises the second number, and only `fix:` or `perf:` the third. If there is none of these, say that users would get nothing new.
- Show the open PRs and ask which ones belong in this version. They should be merged first: from the version PR on, every merge to `main` makes another candidate, and a merge during the checks cancels them.
- Change the number with this command, on a branch such as `ci/version-0.2.0`:

  ```sh
  PATH="$PWD/.tools/node/bin:$PATH" npm version 0.2.0 --no-git-tag-version
  ```

  It changes `package.json` and `package-lock.json`. Without the option it would also make a commit and the tag `v0.2.0`, which must not exist yet. Enter no `rc` suffix; it comes from the tag.
- Open the PR with the `open-pr` skill, titled `chore: set the version to 0.2.0`. Leave the numbers in the documentation alone until step 7, because the commands there would point to files that do not exist yet.

## 3. From the merge to the candidate

Find the run of the checks for the newest commit on `main` and wait for it in the background:

```sh
gh run list --workflow checks.yml --branch main --event push --limit 1 --json databaseId,headSha,status,url
for _ in $(seq 90); do
  state=$(gh run view <id> --json status,conclusion,attempt --jq '"\(.status) \(.conclusion) attempt \(.attempt)"')
  case $state in completed*|waiting*) break ;; esac
  sleep 60
done
echo "$state"
```

This loop also fits a run of `release`. Do not use `gh run watch` there: a candidate's run stops at `waiting` until someone approves it, so the command would not end. Both runs take from a few minutes to over half an hour, depending on how long the macOS jobs wait for a machine.

After green checks `candidate.yml` creates the tag within a minute. If there is none, `gh run list --workflow candidate.yml --limit 3` and `gh run view <id>` show the reason under `ANNOTATIONS`.

## 4. The candidate

Wait for its run, `gh run list --workflow release.yml --branch v0.2.0-rc1`. `waiting` means that everything has passed and been published. Then check:

- **The description:** `gh release view v0.2.0-rc1 --json body --jq .body`. The final version gets the same one. A wrong entry is corrected in the title of its PR, also after the merge; propose the new title and change it only with consent.
- **The files:** three packages and `SHA256SUMS`. Download the one for this computer with `gh release download` into a temporary folder, check the checksum, unpack it, and compare `bin/term-code --version` with the tag and its commit.
- **The way to the approval:** `git diff --stat v0.2.0-rc1 origin/main -- .github/workflows` must print nothing, or GitHub will not let `final-release` create the tag. If it prints something, a newer candidate is needed.

Give the user:

1. the link to the candidate's page and the changes worth trying;
2. the commands that download and run it: the block for their system from `README.md`, with `VERSION=0.2.0-rc1`;
3. a request not to merge anything else before the approval, unless it should be in this version.

Do not give the link for the approval yet. Go on to step 5 in the same turn.

## 5. The soak test of the candidate

Invoke the `soak-test` skill for the image of this candidate, `ghcr.io/vintage007/term-code:0.2.0-rc1`. It asks the user for the length, leads the test and looks for the causes. The next candidates of the same version get the same length without a question, unless the user says otherwise. If the user skips the test, go to step 6 and say there that it was not done.

| Result | What to do |
|---|---|
| no problem of term-code | the candidate has passed: step 6 |
| only mistakes of the tester | passed too, because the tester is not in the packages. If they ended the test early or kept a part of the program from being tested, fix the tester and repeat the test on the same candidate |
| a problem of term-code | not passed. Fix it and confirm the fix as in `soak-test`, open the PR with `open-pr`, and after the merge go back to step 3 with the next candidate, which gets the whole test again |
| a problem that the user decides to leave for later, or one already under "Left open" in the newest report | does not stop the release; it stays under "Left open" |

- Several fixes: ask the user to merge them one after another, and test only the candidate made from the last one.
- Until the final version is out, every merge to `main` makes another candidate that nobody has tested. So the report of a passed test and the fixes of the tester wait: open their PRs, and ask the user to merge them after the final version, or together with a fix of the program.

## 6. The approval and the final version

Give the user:

1. the result of the soak test: the candidate, how long it ran, how many actions there were, what failed and why;
2. the link to the run of this candidate, where they choose **Review deployments**, `final-release`, **Approve and deploy**, or, if something is wrong, tell you what to fix.

The approval waits up to 30 days from the moment when the candidate was ready, and the soak test takes a part of that time. If there are several candidates, name the one that has passed; the others stay as they are. End your turn here instead of waiting.

After the approval a new run starts for the tag `v0.2.0`: `gh run list --workflow release.yml --branch v0.2.0`. This one ends by itself. Call the version released only after you have checked:

- `gh release list`: `v0.2.0` is `Latest`, and its candidates are gone;
- `gh release view v0.2.0 --json assets,body`: three packages, `SHA256SUMS` and the description;
- the package for this computer, as in step 4;
- `docker buildx imagetools inspect ghcr.io/vintage007/term-code:0.2.0`: `linux/amd64` and `linux/arm64`. Without Docker, say that this was skipped.

## 7. The number in the documentation

`git grep -nF 0.1.0 -- README.md docs` finds the old number. Change it in the commands that install or run the program. Leave the examples of tags in "New release" and the sentence about the `rc` suffix. Run the changed download commands from `README.md` in a temporary folder, then propose a PR through `open-pr`, titled `docs: …`. It makes no new candidate, because the version is already released. Now the user can also merge the PRs that waited in step 5.

At the end offer the `clean-up` skill: a release leaves images, packages and logs of its candidates on the computer.

## When something fails

| What happened | What to do |
|---|---|
| a job had no machine ("The job was not acquired by Runner" under `ANNOTATIONS`) | in `checks` nothing; `rerun` repeats it, so look at `attempt` again after two minutes. After attempt 51 GitHub allows no more reruns, also by hand; `README.md`, "Development", says how to start new checks. In `release`: `gh run rerun <id> --failed`. `rerun` did not react to the release of `v0.2.0-rc1`, most likely because a workflow had started it: GitHub starts nothing after events caused by `GITHUB_TOKEN` |
| `verify` stops at `make audit` | a vulnerability published after the checks; update the dependency in a PR, and its merge makes the next candidate |
| a test of the packages or the image | read `gh run view <id> --log-failed`, and the table on the page of the run for the system. Fix it in a PR. Do not rerun it in the hope that it passes |
| the tag exists, but its release has not started | with consent, `gh workflow run release.yml --ref <tag>` |
| `final-release` expired or could not create the tag | with consent, push the tag as described in `README.md`, step 5 |
| the final version fails because of a real error | its tag already exists, so `candidate.yml` treats this number as used. Fix the error and release the next number |
