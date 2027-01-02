# GitLab runners on a Mac

Scripts that turn a Mac with Apple Silicon into the runners of the project on GitLab. Jobs on your own runners do not use the compute minutes of GitLab.

| Runner and tag | Where its jobs run |
|---|---|
| `macos-27` | a fresh copy of a virtual machine with macOS 27 (Golden Gate), made by [Tart](https://tart.run) |
| `macos-15` | the same with macOS 15 (Sequoia) |
| `linux-arm64` | a container in Docker Desktop |

One GitLab Runner works on the Mac and serves all three. For each macOS job it copies the machine, runs the job in the copy and deletes it, so no job sees what another one left. The copy takes almost no space, because APFS stores only the differences. Machines use the processor and memory only during a job.

## What you need

- A Mac with Apple Silicon and macOS 26 or newer, [Homebrew](https://brew.sh) and, for the Linux runner, Docker Desktop.
- 24 GB of memory is enough for two jobs at a time.
- About 100 GB of free space for both machines, or about 60 GB for one. See [Disk space](#disk-space).

## Installation

Run the commands in the folder of the project, in a terminal on the Mac itself, not over SSH.

### 1. Tart, GitLab Runner and the machines

```sh
./runners/install.sh             # both machines
./runners/install.sh macos-15    # or only one; the other can be added later
```

This downloads 25 to 32 GB for each machine. The script stops before the download if there is too little space. It can be run again at any time and does only what is missing.

`The request timed out., attempting to re-try...` is not a failure: Tart repeats that part by itself. If the whole download stops with an error, run the script again: it keeps the parts that are complete and downloads the rest. Do not use other `tart` commands in between, because they delete an unfinished download.

### 2. A trial without GitLab

```sh
./runners/try.sh macos-27 'sw_vers'
./runners/try.sh macos-27
```

The first command shows that the machine starts. The second one downloads the project from GitHub and runs all its tests in the machine.

### 3. Runners on GitLab

On the [CI/CD settings](https://gitlab.com/vintage-group/term-code/-/settings/ci_cd) page open **Runners** and choose **Create project runner**. Do it once for each runner:

| Field | Value |
|---|---|
| Tags | `macos-27`, then `macos-15`, then `linux-arm64` |
| Run untagged jobs | off |
| Runner description | the same as the tag |
| Lock to current projects | on |

After **Create runner**, the page shows a token that begins with `glrt-`. GitLab shows it only once, so keep the page open for the next step. The commands that GitLab suggests there are not needed.

### 4. Configuration

```sh
./runners/configure.sh
```

The script asks for the token of each runner, checks it on GitLab and writes the configuration to `~/.term-code-runners`. Nothing of it gets into the repository. A machine that is not installed is skipped.

### 5. Start

```sh
./runners/service.sh start
./runners/service.sh status
```

From now on the runners also start after every login. On the page from step 3 they have a green dot.

## Every day

```sh
./runners/service.sh status    # is it on, and which jobs have a machine now
./runners/service.sh log       # what GitLab Runner writes
./runners/service.sh stop      # off, also after the next login; interrupts running jobs
./runners/service.sh start
```

- **Sleep.** While plugged in, the Mac does not fall asleep by itself, but closing the lid without an external display still puts it to sleep. Jobs then wait on GitLab until it wakes up.
- **Docker Desktop has to be running** for Linux jobs. Turn on **Start Docker Desktop when you sign in** in its settings.
- **Load.** At most two jobs run at the same time (`CONCURRENT_JOBS` in `settings.sh`). The tests have time limits, so a higher number, or hard work on the Mac during the tests, can make them fail.

## Jobs

The tag chooses the runner. A job without a tag goes to the machines of GitLab and uses the minutes.

```yaml
test-macos:
  parallel:
    matrix:
      - SYSTEM: [macos-15, macos-27]
  tags: [$SYSTEM]
  script:
    - make setup
    - make test

test-linux:
  tags: [linux-arm64]
  image: debian:trixie-20261218-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
  before_script:
    - apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl git make procps > /dev/null
    # Root can write to every file, so the tests of refused access need an ordinary user.
    - useradd --create-home ci && chown -R ci .
    - su ci -c "make setup"
  script:
    - su ci -c "make test"
```

### Linux on x64

The runner has no tag for x64. Docker on a Mac can only emulate that processor, which is slower and not complete: `tar` from Fedora 45 stops with `Function not implemented`, so the packages cannot be tested this way. Run jobs for x64 on the machines of GitLab, with the tag `saas-linux-small-amd64`. The free plan has 400 minutes a month, and `make test` takes about 5. If the minutes run out, `make test` can also pass under emulation; [docs/runners.md](../docs/runners.md#x64) has the results of the trial.

Building is different. `make package` makes the packages for all platforms, x64 included, on any processor.

### Jobs that use Docker

`make image`, `make test-image`, `make audit-image`, `make secrets` and `make test-package` start containers by themselves, and a job on `linux-arm64` has no access to Docker. This is on purpose: with the Docker socket a job could read and change all your files on the Mac.

## Disk space

The machine with macOS 27 takes about 38 GB and the one with macOS 15 up to 50 GB. `install.sh` also leaves 15 GB for the copies.

If there is too little space, the machines can be on an external SSD formatted as APFS. Add this line to `~/.zshrc`, open a new terminal and start with step 1:

```sh
export TART_HOME=/Volumes/<name of the disk>/tart
```

The disk has to be connected whenever the runners are on. macOS asks once whether the program may use it.

## Changes

- **Settings**, such as the memory of the machines or the number of jobs, are in `settings.sh`. Afterwards run `configure.sh` and `service.sh start`; the tokens stay. The processors and memory of a machine that is already installed change with `tart set term-code-macos-27 --cpu 4 --memory 6144`.
- **A newer system in a machine.** The images are pinned by digest. This prints the current one:

  ```sh
  docker buildx imagetools inspect ghcr.io/cirruslabs/macos-golden-gate-base:latest
  ```

  Put the digest in `settings.sh`, then delete the old machine and download the new one:

  ```sh
  ./runners/service.sh stop
  tart delete term-code-macos-27
  tart prune --entries caches --older-than 0
  ./runners/install.sh macos-27
  ./runners/service.sh start
  ```

- **A newer GitLab Runner.** Change `RUNNER_VERSION` and `RUNNER_SHA256`, then run `install.sh` and `service.sh start`.

## Removal

```sh
./runners/service.sh stop
tart delete term-code-macos-27 term-code-macos-15
tart prune --entries caches --older-than 0
rm -r ~/.term-code-runners
brew uninstall tart
```

`tart prune` also deletes images that you downloaded for other purposes. Delete the runners on the page from step 3 as well.

## Security

- A job can do anything inside its machine or container, but the files of the Mac are not shared with it. It does have a network connection, also to other devices in your home network. Run only code that you trust, and do not run pull requests of strangers from GitHub here before reading them.
- The tokens are in `~/.term-code-runners`, in files that only you can read. They never get into the machines. A token allows receiving the jobs of this project, so if it leaks, delete the runner on GitLab.
- The images come from [cirruslabs/macos-image-templates](https://github.com/cirruslabs/macos-image-templates). The user `admin` in them has the password `admin`. The machine is reachable only from this Mac and lives as long as the job.
- Apple allows two virtual machines with macOS at a time on one Mac. Each macOS runner therefore takes one job at a time, and while both work, no other virtual machine with macOS can start.

## When something does not work

| Symptom | What to do |
|---|---|
| a job waits with the message that no runner is available | `service.sh status`; the tag in `.gitlab-ci.yml` has to be the same as the tag of the runner |
| `The copy of … did not start` | `tart run term-code-macos-27` opens the machine in a window and shows the reason; often another machine with macOS is running |
| Linux jobs fail with `Cannot connect to the Docker daemon` | start Docker Desktop |
| `prepare environment: exit status 1` | a file with the shell profile in the machine returned an error |

## How a job reaches the machine

`executor.sh` is a [custom executor](https://docs.gitlab.com/runner/executors/custom/) of GitLab Runner. It sends the commands with `tart exec`, which does not use the network. The ready-made [gitlab-tart-executor](https://github.com/cirruslabs/gitlab-tart-executor) uses SSH, and macOS blocks connections to the local network for programs started in the background, so its jobs wait until someone agrees in a window, again after every update.
