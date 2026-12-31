---
name: release
description: Leads a term-code release from the version number to the published final version - proposes the number, opens the version PR, follows the checks, the release candidate and its tests, hands the approval to the user and checks what was published. Use it whenever the user wants a new version or a candidate, or asks where a release stands ("zrób wydanie", "wydaj nową wersję", "podnieś wersję", "zrób rc", "co z wydaniem?", "czy rc jest gotowe?", "zatwierdziłem", "release 0.2.0"), also when the release was started in another session or by hand.
---

# Release a version

How it works is in `docs/pipeline.md`, and the steps for a person are in `README.md` ("New release"). This is who does what, how to wait, and what to check. A release takes hours or days and often several sessions, so always begin with the state on GitHub, not with what you remember.

## Who decides

A request for a release covers the version PR and following the runs. These stay with the user:

- **the number** of the version;
- **merging** every PR;
- **the approval** of `final-release`. `gh` is signed in as the user, so the API would accept an approval from you. Never send one: this approval is the only moment when a person decides what gets published.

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
```

| State | Continue with |
|---|---|
| `$version` has a tag without `-rc`, and its release is published | step 2, a new version; or step 6, if the documentation still has the old number |
| a PR with a new version is open | the user merges it |
| the version is new and has no tag | step 3 |
| the newest tag is `-rcN` | step 4 |
| `$version` has a tag, but no published release | step 5 |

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
- Open the PR with the `open-pr` skill, titled `chore: set the version to 0.2.0`. Leave the numbers in the documentation alone until step 6, because the commands there would point to files that do not exist yet.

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
3. the link to the run, where they choose **Review deployments**, `final-release`, **Approve and deploy**, or, if something is wrong, tell you what to fix;
4. a request not to merge anything else before the approval, unless it should be in this version.

The approval waits up to 30 days. If there are several candidates, name the one to approve; the others stay as they are. End your turn here instead of waiting.

## 5. The final version

After the approval a new run starts for the tag `v0.2.0`: `gh run list --workflow release.yml --branch v0.2.0`. This one ends by itself. Call the version released only after you have checked:

- `gh release list`: `v0.2.0` is `Latest`, and its candidates are gone;
- `gh release view v0.2.0 --json assets,body`: three packages, `SHA256SUMS` and the description;
- the package for this computer, as in step 4;
- `docker buildx imagetools inspect ghcr.io/vintage007/term-code:0.2.0`: `linux/amd64` and `linux/arm64`. Without Docker, say that this was skipped.

## 6. The number in the documentation

`git grep -nF 0.1.0 -- README.md docs` finds the old number. Change it in the commands that install or run the program. Leave the examples of tags in "New release" and the sentence about the `rc` suffix. Run the changed download commands from `README.md` in a temporary folder, then propose a PR through `open-pr`, titled `docs: …`. It makes no new candidate, because the version is already released.

## When something fails

| What happened | What to do |
|---|---|
| a job had no machine ("The job was not acquired by Runner" under `ANNOTATIONS`) | nothing; `rerun` repeats it, so look at `attempt` again after two minutes. After the third attempt: `gh run rerun <id> --failed` |
| `verify` stops at `make audit` | a vulnerability published after the checks; update the dependency in a PR, and its merge makes the next candidate |
| a test of the packages or the image | read `gh run view <id> --log-failed`, and the table on the page of the run for the system. Fix it in a PR. Do not rerun it in the hope that it passes |
| the tag exists, but its release has not started | with consent, `gh workflow run release.yml --ref <tag>` |
| `final-release` expired or could not create the tag | with consent, push the tag as described in `README.md`, step 5 |
| the final version fails because of a real error | its tag already exists, so `candidate.yml` treats this number as used. Fix the error and release the next number |
