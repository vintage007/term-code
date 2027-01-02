# DevOps

These rules apply to files being created or changed. Do not add CI, containers or infrastructure unless the user asks.

## Automation
- The `Makefile` is the only source of commands. CI calls the same `make` targets instead of duplicating commands. Basic targets: `check`, `lint`, `test`, `build`, `audit`, `upstream` (submodule and patches).
- Builds are reproducible: pinned tool versions, a lock file, a pinned submodule.
- The application version has a single source, and releases have SemVer tags: `vX.Y.Z`, release candidates from `vX.Y.Z-rc1` to `vX.Y.Z-rc99`. The `rc` suffix comes from the tag and appears in the names of packages and the image and in `--version`. `--version` also shows the VS Code version the build is based on.

## Standalone package
- One archive per platform, with its own Node and native modules. It works after unpacking: no Node installation, no root and no internet.
- Platforms as in `project.md`: Linux x64, Linux arm64 and macOS arm64.
- Build native modules for Linux against glibc 2.28 and verify this in CI, because a build made on a newer system will not start on an older one.
- It contains only what the program uses. Watch its size and startup time. Tests and the soak tester (`test/soak/`) are only for the repository: they never get into the packages or the published image, and the soak test runs only locally, not in CI.
- The final test runs the finished archive on a clean system, not code from the repo: the oldest and newest supported Debian, Fedora and macOS. GitHub offers macOS 15 and newer, so CI does not cover versions 13.5 to 14.

## Container
- Built from the same archive as the standalone package.
- One multi-architecture image: `linux/amd64` and `linux/arm64`. A base with glibc, not Alpine.
- Multi-stage, a minimal final image, a non-root user, `.dockerignore`. Base images with a specific version and digest, never `latest`.
- Works through `docker run -it` with a mounted folder, without a network, without `--privileged` and with a file system that is read-only outside the data folder. Files saved in the mounted folder keep the user as their owner.
- Handles signals and terminal resizing correctly.

## CI/CD (GitHub Actions)
- The minimum for every PR: formatting, types, lint, tests, build, `make audit` and a secret scan. A failure of any of them blocks the merge. Exception: PRs with documentation alone (`docs/`, `.claude/`, `.md` files) run only the secret scan. On `main` everything runs after every merge, because a release relies on that result. Protection of `main` should require a single result, `checks-passed`: skipped matrix jobs do not report their names and would block the merge.
- Packages and the image are built only after a release tag is created, release candidates included. Stages run in order: verification, packages, image, release. Verification does not repeat the checks: it requires a successful run of them on `main` for the tagged commit and runs `make audit` again. `candidate.yml` creates the candidate's tag after every successful run of the checks on `main`, as long as the version in `package.json` has no final tag. A tag without the `rc` suffix also requires a successful release of a candidate for the same version from the same commit. The `final-release` job at the end of a candidate's release creates that tag after an approval; the `final-release` environment in the repository settings must require it, and the job refuses to work without it. The image is built from packages that passed the tests. After a final release, the packages and images of its candidates are removed; their tags stay.
- No Docker-in-Docker: every job has its own virtual machine with Docker, so the image and the tests use the same `make` commands as locally. Jobs do not run in containers.
- Tests run on Linux x64 and arm64 and on macOS arm64, on the oldest and newest version that GitHub offers (15 and 26).
- A job for which GitHub had no machine is rerun automatically, at most 50 times for one run, which is the limit of GitHub (`rerun.yml`). A job that started and failed is never rerun automatically, because that would hide unreliable tests.
- Pin actions to a full SHA with the version number in a comment, images to a digest, and machines to a specific system version, never `latest`. Every job has `timeout-minutes`.
- The repo is public, so a PR may come from a stranger. `permissions` defaults to `contents: read`; only release jobs can write. Do not use `pull_request_target` and do not put `${{ github.* }}` directly into scripts. `workflow_run` also has a token that can write, so a workflow started by it must not check out or run anything from the other run.
- Fetch the submodule shallowly (`make setup`), because the VS Code history is very large.
- Build artifacts once and publish the same ones that passed the tests; attach checksums to releases.

## Configuration
- Configuration through `settings.json`, flags and environment variables, with safe defaults.
- Secrets never end up in the repo, images or logs. Access follows the principle of least privilege.

## Git
- Changes reach `main` only through a pull request (PR). Do not commit or push directly to `main`.
- Every new feature has its own `feature/<name>` branch and its own PR. Other changes: `fix/<name>`, `ci/<name>`, `docs/<name>`, `upstream/<tag>`. Start a branch from the current `main`.
- A PR is merged with a green `checks-passed` result.
- Conventional Commits (`feat:`, `fix:`, `chore:`…), one logical change per commit.
- The title of a PR has the same form, and the release description is made from it. `feat:`, `fix:` and `perf:` are only for changes that a user of the program notices, including a new VS Code version and a removed vulnerability; `!` marks a change that breaks something for them. Write such a title for that user. Changes to building, tests and CI are `build:`, `test:` and `ci:`, even when they fix something.
