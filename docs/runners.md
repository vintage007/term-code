# Runners: architecture and pipeline

This page describes which machines run the jobs of the project and why. How to install and use the runners, step by step: [runners/README.md](../runners/README.md). Both diagrams are also in one file for printing: [runners-architecture.pdf](runners-architecture.pdf).

> **State on 2027-01-02:** the scripts of the runners are ready. The pipeline on GitLab, which the second diagram shows, is the target and does not exist yet. Until then, checks and releases work on GitHub, as described in [pipeline.md](pipeline.md).

## Where the jobs run

![GitLab gives jobs to GitLab Runner on the Mac, which starts them in copies of Tart machines and in Docker containers. GitHub receives main and final versions.](images/runners-architecture.svg)

- **GitLab** holds the code, the merge requests, the pipeline, the candidates and the final releases.
- **The Mac** runs most of the jobs. One GitLab Runner asks GitLab for jobs over HTTPS. GitLab never connects to the Mac, so the Mac has no open port.
- **The machines of GitLab** run only what the Mac cannot do well or safely.
- **GitHub** receives the same `main` and the final releases.

### A job on macOS

1. GitLab Runner receives a job with the tag `macos-27` or `macos-15`.
2. `executor.sh prepare` makes a copy of the machine with that system and starts it. The copy shares its unchanged data with the original, so it is made at once.
3. `executor.sh run` sends the commands of the job to the copy with `tart exec`.
4. `executor.sh cleanup` deletes the copy, also after a failed or cancelled job.

The original machine is never started by a job. Every job therefore begins with the same, clean system.

### A job on Linux

GitLab Runner starts a container from the image named in the job and deletes it afterwards. The container has the arm64 processor of the Mac, without emulation.

## What runs where

![Stages of the pipeline: checks, candidate, packages, package tests, image and release, each with the machine that runs it](images/runners-pipeline.svg)

| Job | Where | Why there |
|---|---|---|
| `make test` on macOS 15 and 27 | Mac, Tart | the oldest and the newest macOS in the tests |
| `make test` on arm64 | Mac, Docker | the processor of the Mac |
| formatting, lint, types, vulnerabilities, secret scan | Mac, Docker | the result does not depend on the processor |
| `make package` | Mac, Docker | it makes the packages for all platforms on any processor |
| `make test` on x64 | GitLab | see [x64](#x64) |
| tests of the Linux packages, the image | GitLab | they start containers by themselves, see [Docker](#docker) |
| test of the macOS package | Mac, Tart | |

The order of the stages and the rules of a release are the same as in [pipeline.md](pipeline.md): one build of the packages, the same files in the tests and in the release, and a final version only from the commit of a tried candidate.

## Why it is built this way

### x64

Docker on a Mac only emulates an x64 processor. In a trial on 2027-01-02 on a MacBook Pro with M4 Pro:

| Trial | Result |
|---|---|
| `make test` on arm64, as a GitLab job | all passed; 64 seconds with the preparation |
| all the tests on emulated x64, as many files at a time as processors | 15 of 1056 failed, most of them exceeded their time limits |
| all the tests on emulated x64, three files at a time (`--test-concurrency=3`) | all passed; 212 seconds instead of 31 on arm64 |
| `tar` from Fedora 45 on emulated x64 | does not work: `Function not implemented` |
| `make package` on both | works |

The packages therefore need a real x64 processor. `make test` could run on the Mac, but it would take seven times longer there, and a failure would not say whether the program or the emulation is wrong. That is why x64 stays on the machines of GitLab, and the emulation is a way out when the minutes run out. `make test` would then need a setting for the number of files at a time.

### Docker

Jobs that build and test the image or test the Linux packages start containers. On the Mac they would need the Docker socket, and with it a job can read and change all the files of the user. On GitLab every job has its own machine, so there is nothing to protect there.

### Finished processes in containers

The first process of a container has to clean up after finished processes. GitLab Runner starts `bash` there, which does it, and all the tests pass. In a container started by hand, add `--init` to `docker run`. Without it the test "a refusal also stops SSH" fails.

### Minutes

The free plan of GitLab gives 400 minutes a month for its own machines. In December 2026, when all the jobs ran there, 417 were used and the pipelines stopped. Jobs on the Mac do not count. What remains is `make test` on x64, about 5 minutes for each pipeline, and a few jobs for each release.

### Copies instead of permanent machines

GitLab Runner could also work inside two machines that are always on. Then each would take its 6 GB of memory all day, files from one job would be visible to the next one, and the tokens would be within reach of the jobs.

### `tart exec` instead of SSH

The ready-made executor for Tart connects to the machine over SSH. Since version 15, macOS blocks such connections for programs started in the background until someone agrees in a window. In the trial on macOS 27 a job waited without end. `tart exec` does not use the network.

## Limits

- At most two macOS jobs at a time, because Apple allows two virtual machines with macOS on one Mac. By default two jobs of any kind, so that the time limits of the tests are kept.
- When the Mac is off or asleep, its jobs wait. A merge request cannot be merged until they finish.
- Nothing newer or older than macOS 27 and 15 is tested, so versions 13.5 to 14 remain unchecked, as before.

## Changing the diagrams

The sources are the two SVG files in `docs/images/`. After a change, make the PDF again on a Mac:

```sh
swift scripts/runners-pdf.swift
```
