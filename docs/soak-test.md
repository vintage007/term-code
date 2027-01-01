# Soak test: a day of work with a release candidate

The soak test runs the finished program for many hours and uses it the way a person does. It creates, edits, renames, moves and deletes files, searches and replaces, makes commits, branches, merges and conflicts, pushes to a server, works in the terminal, changes settings, themes and shortcuts, resizes the window, quits and starts again. It shows what short tests cannot: memory that grows, a program that slows down, and errors that happen once in a few hundred actions.

It is run by hand on your own computer, usually on a release candidate. CI does not run it. The tester is not part of the program: the packages and the published image do not contain it, and `make soak` adds it only to a separate local image, `term-code-soak`.

## How to run it

You need Docker. Choose the image to test and start:

```sh
make soak SOAK_IMAGE=ghcr.io/vintage007/term-code:0.2.0-rc1
```

The same without `make`:

```sh
TERM_CODE_IMAGE=ghcr.io/vintage007/term-code:0.2.0-rc1 \
  docker compose -f test/soak/compose.yaml up --build --detach
```

For an image from your own code, first run `make package image`, then `make soak`.

The test runs in the background until you stop it:

```sh
make soak-stop
```

The computer must not go to sleep in the meantime. On a Mac, `caffeinate -is` in another terminal window prevents that while the Mac is connected to power.

## What it does

The tester is added to the given image; the program inside is not changed. It starts term-code in a real terminal, presses keys and reads the screen. After every action it checks the result on the disk and in Git, not only on the screen.

- For 20 to 40 minutes it works at the pace of a person, with pauses for thinking. Then for 2 to 5 minutes it works as fast as the program can handle.
- Every 30 to 120 minutes it ends the program and starts it again. Usually it quits, sometimes the "connection" drops or the server is killed.
- After every few starts it begins a new project.
- When something fails, it saves the state, starts a new project and continues.

The container has no network, a read-only file system and at most 2 GB of memory. The Git server is a folder inside it.

## Results

Every run has its own folder in `logs/`, named after its start. Git ignores `logs/`.

| File | What it contains |
|---|---|
| `report.md` | the summary; updated every 5 minutes, so you can read it during the test |
| `actions.jsonl` | every action: its result, duration and the number of log entries that it caused |
| `load.html` | charts of the processor, memory, disk and network; open it in a browser |
| `metrics.jsonl` | the numbers from the charts, processes and open files of the program, every 10 seconds |
| `failures/` | for every failed action: the screen, the state of the repository, the settings and the last log entries |
| `term-code/` | the [logs of the program](logs.md) at the `trace` level, together with every key |

Start with these parts of `report.md`:

1. **Failed actions**: the result was different from the expected one, or nothing happened for 15 seconds. The cause may also be in the tester, so look into the file from the last column.
2. **Unexpected errors and warnings of the program**: entries from its logs that no action explains.
3. **Memory and processes**: numbers that keep growing within one session point to a leak.

An action also fails when the program writes nothing about it in its log.

What the earlier runs found, and what we learned from them: [docs/soak-tests](soak-tests/README.md). Add every long run there.

### Load

`load.html` shows how the program behaves under load. It is updated together with `report.md`, so reload it during the test. It is a single file and connects to nothing.

- **The numbers are those from `docker stats` and Docker Desktop**: processor, memory, disk and network of the whole container. 100% of the processor is one whole core, so a container without a limit can use more than 100%.
- **The client and the server are also shown separately**, because the tester works in the same container. Move the mouse over a chart to see the tester and the rest: Git, ripgrep and the shell.
- **The memory of the client and the server together can be higher than that of the container.** Each of them includes about 50 MB of the program file of Node, which they share and which Docker does not count.
- **The gray background is the fast pace.** Compare it with the pace of a person, and the longest wait with the use of the processor at the same moment.
- **Time range** shows a single hour, with a point for every 10 seconds. With the whole of a long test one point is the average of a longer time, so short peaks look lower.
- **The network is always 0**, because the container has none.
- **On a Mac the disk does not include `logs/`**, because that folder is outside the virtual machine with Docker.

To see how the program works on a weak computer, limit the processor, for example `SOAK_CPUS=0.5 make soak`. This limits the time, not the number of cores: two processes can still work at the same moment, and then both wait. The chart shows the limit as a dashed line.

## Options

Set them as environment variables before the command, for example `SOAK_HOURS=24 make soak`:

| Variable | Default | Effect |
|---|---|---|
| `SOAK_HOURS` | until stopped | ends the test by itself after this many hours |
| `SOAK_PACE` | `mixed` | `person`: only at the pace of a person; `burst`: only as fast as possible |
| `SOAK_SEED` | random | the number from an earlier report repeats the same choices; the course may still differ, because it also depends on time |
| `SOAK_ONLY` | all | only actions whose name matches this regular expression, for example `^git` |
| `SOAK_CPUS` | no limit | how much of the processor the container may use: `1` is one core, `0.5` half of it |
| `SOAK_TOUR` | off | `1`: every action once, then the end; with `SOAK_PACE=burst` it takes less than a minute |

## Adding an action

The actions are in `test/soak/actions/`, one file for each area. A new feature of the program should get its own action there: a name, a weight that says how often it is chosen, and a function that does it and checks the result. Check it without Docker:

```sh
make build
node scripts/build-soak.mjs
SOAK_TOUR=1 SOAK_PACE=burst SOAK_ONLY='^search' SOAK_LOGS=logs SOAK_WORK=/tmp/soak node out/test/soak/main.mjs
```
