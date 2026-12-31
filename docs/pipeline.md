# Pipeline: how packages are built, tested and released

There is no separate build for Debian, AlmaLinux or Fedora. There are three packages, one per **platform**, and the Linux ones work on every distribution with glibc 2.28 or newer. The distributions appear only in the tests: the same finished package is unpacked and run on each of them.

| Package | Works on | Tested on |
|---|---|---|
| `linux-x64` | Linux with glibc 2.28 or newer | Debian 10 and 13, AlmaLinux 8, Fedora 45 |
| `linux-arm64` | as above, on an ARM processor | the same four systems |
| `darwin-arm64` | macOS 13.5 or newer, Apple Silicon | macOS 15 and 26 |

The Docker image is built from the two Linux packages.

This page describes how it works. The steps for making a release are in the [README](../README.md#new-release).

## What runs when

| Event | Workflow | What it does |
|---|---|---|
| pull request, merge to `main` | `checks.yml` | formatting, lint, types, vulnerabilities, secret scan, and `make test` on Ubuntu 24.04 (x64 and arm64) and macOS 15 and 26 |
| green checks on `main`, while the version in `package.json` is not released yet | `candidate.yml` | tags the commit as the next candidate, `vX.Y.Z-rcN`, and starts its release |
| tag `vX.Y.Z-rcN` or `vX.Y.Z` | `release.yml`, which calls `package.yml` and `image.yml` | builds, tests and publishes the packages and the image |
| the end of `checks.yml` or `release.yml` | `rerun.yml` | starts again the jobs for which GitHub had no machine |

`make test` in `checks.yml` tests the program built from source, directly on the machine. **The packages and the other Linux systems are tested only after a tag is created.** A problem that occurs only on Fedora therefore shows up at the release candidate, not in the pull request.

## Release stages

```mermaid
flowchart TD
    candidate["candidate<br>after green checks on main, tags vX.Y.Z-rcN"] --> tag
    tag["tag vX.Y.Z-rcN or vX.Y.Z"] --> verify["verify<br>checks passed on main, make audit"]
    verify --> build["package<br>make package: three packages"]
    build --> x64["package-test, ubuntu-24.04<br>Debian 10 and 13, AlmaLinux 8, Fedora 45 on x64"]
    build --> arm64["package-test, ubuntu-24.04-arm<br>the same four systems on arm64"]
    build --> mac15["package-test, macos-15"]
    build --> mac26["package-test, macos-26"]
    x64 --> image["image<br>built, tested and scanned on amd64 and arm64"]
    arm64 --> image
    mac15 --> image
    mac26 --> image
    image --> registry["release-image<br>one image for both architectures in ghcr.io"]
    registry --> release["release<br>packages, SHA256SUMS and a description of the changes on the Releases page"]
    release -->|candidate| final["final-release<br>waits for an approval, then tags vX.Y.Z"]
    release -->|final version| remove["remove-candidates<br>deletes the packages and images of the candidates"]
```

A stage starts only when the previous one has passed completely. The packages are built once per tag. The later jobs download those same files, so what is published is exactly what was tested.

## Building the packages

One job on Ubuntu x64 builds all three packages with `make package`. Nothing is compiled for a particular system, so no machine with that system is needed:

| Part of the package | Where it comes from |
|---|---|
| the program (`lib/`) | `make build`: JavaScript, the same for all platforms |
| Node (`lib/node`) | the official build from nodejs.org for each platform; the version and checksums are in `scripts/node.txt` |
| `node-pty`, which runs the terminal | the npm package, which has ready files for each platform; the Linux ones need glibc 2.28 |
| `ripgrep`, which searches | the npm package `@vscode/ripgrep-universal`; on Linux it is linked statically, so it does not depend on glibc |
| `bin/term-code` | `scripts/launcher.sh`, which starts the program in the Node from the package |
| `licenses/` | the licenses of everything above |

`scripts/package.mjs` puts these together into `dist/term-code-<version>-<platform>.tar.gz` and writes the checksums to `dist/SHA256SUMS`. It gives the files fixed dates, permissions and order, so that the same code gives the same package. A package larger than 60 MB stops the build, because that usually means something unnecessary got in.

There are no `.deb` or `.rpm` packages.

## Testing the packages

Each of the four `package-test` jobs downloads the packages and runs `make test-package`, which is `scripts/test-package.sh`.

**Linux.** GitHub has no machines with Debian, AlmaLinux or Fedora, so the Ubuntu machine only runs Docker, and each system is a container in it. The four containers run at the same time, on the processor of the machine, without emulation:

| System | Why this one |
|---|---|
| Debian 10 | the oldest supported Debian, glibc 2.28 |
| AlmaLinux 8 | the oldest supported system of the RHEL family, glibc 2.28 |
| Debian 13 | the newest Debian |
| Fedora 45 | the newest Fedora |

A container has no network, no root and nothing installed in addition to the base image. The repository provides only the test, mounted read-only. The package is unpacked with the `tar` of that system, and the test itself runs in the Node from the package.

**macOS.** It cannot run in a container, so the package is unpacked and tested directly on the `macos-15` and `macos-26` machines.

The test is `test/e2e/smoke.test.ts`. It runs the program in an emulated terminal and checks what the package takes from outside its own code:

- starting through a symbolic link from a folder with a space, and `--version`;
- syntax highlighting, saving a file, and leaving no trace after quitting;
- finding files and text, which uses `ripgrep`;
- a command in the terminal, which uses `node-pty` and the shell of the system;
- Git: where it is missing, as in the containers, a message says so; where it is installed, the program asks for a password.

All the other tests run in `make test`, not on the packages.

### Where to see the results

The jobs are named after the machine, so the list on the left shows only Ubuntu and macOS. The result for each system is in a table on the page of the run (**Summary**), and the full output is in the log of the job, in the step `make build test-package`, under headings such as `== fedora:45 x86_64`. One failed system fails the job and stops the release.

## The image

`image.yml` runs once on x64 and once on arm64, each time on a machine with that processor:

1. `make image` unpacks the finished Linux package into Debian 13 with Git, SSH and `less`.
2. `make test-image` runs the test described above inside the image. It also runs the image the way a user does, without a network and with a read-only file system: the owner of saved files, a change of the window size, `docker stop` with unsaved changes, and processes left behind by the terminal.
3. `make audit-image` fails when the image has a serious vulnerability that already has a fix.

`release-image` then joins both into one image, and Docker chooses the right architecture by itself.

## Candidate and final version

The version in `package.json` decides when candidates are made. Raising it starts them: from then on every merge to `main` with green checks gives the next one, also a merge of documentation alone. The tag of the final version stops them. `candidate.yml` skips a commit that is no longer the newest on `main` or already is a candidate, and says so on the page of its run.

A final version is the same commit as its candidate, but it goes through all the stages again, because the version number is inside the package. `verify` refuses a final version whose commit has not been released as a candidate.

## Release description

The `release` job writes the description from the titles of the pull requests merged since the previous final version. Only changes that a user of the program notices get there:

| Title of the pull request | Section |
|---|---|
| `feat!: …`, `fix!: …` or another type with `!` | Breaking changes |
| `feat: …` | New |
| `perf: …` | Faster |
| `fix: …` | Fixed |
| any other, such as `ci:`, `build:`, `docs:`, `test:`, `refactor:` or `chore:` | left out |

At the end there is a link to all the changes, also those left out.

A candidate is compared with the previous final version, not with the previous candidate. Its description is therefore the one that the final version will get, and it can be read before the approval. To correct it, change the title of the pull request on GitHub, which also works after the merge: the final version reads the titles again. A description that is already published can be edited on the Releases page.

## What is not tested

- macOS 13.5 to 14: GitHub has no machines with them.
- The packages on Linux systems other than the four above, such as Ubuntu or RHEL 9. They should work, because their glibc is newer than 2.28.
- The packages in pull requests. After a change to them, run the commands below or make a release candidate.

## On your own computer

```sh
make package                    # all three packages, in dist/
make test-package               # needs Docker for the Linux systems
make image test-image audit-image
```

Containers have the processor of the computer, so a Mac tests `linux-arm64` and its own package, but not `linux-x64`. On a Mac without Docker only the macOS package is tested.

## Changing the tested systems

The Linux systems are the `images` list in `scripts/test-package.sh`. Each entry has a tag and a digest, which this command prints in the first lines:

```sh
docker buildx imagetools inspect docker.io/library/fedora:45
```

The macOS versions are the `os` list in `.github/workflows/package.yml`, and for `make test` in `checks.yml`. After a change, update the tables on this page and in the README.
