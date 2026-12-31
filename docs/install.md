# Installation

You can run the program in two ways:

- **from a package**: a single file that you only have to unpack. It needs no root, no internet and no installed Node;
- **from the Docker image**, if the server has Docker.

The Git features need the `git` program. The image already includes it; with a package it has to be on the server. Without it, everything else works normally.

## Where to get the packages

They are on the [Releases](https://github.com/vintage007/term-code/releases) page. You can also build them on your own computer; they end up in the `dist/` folder:

```sh
make setup      # once
make package    # packages for all systems
```

| File | For |
|---|---|
| `term-code-<version>-linux-x64.tar.gz` | Linux on an Intel or AMD processor |
| `term-code-<version>-linux-arm64.tar.gz` | Linux on an ARM processor |
| `term-code-<version>-darwin-arm64.tar.gz` | Mac with Apple Silicon, macOS 13.5 or newer |
| `SHA256SUMS` | checksums |

A version with the `rc` suffix and a number, such as `0.1.0-rc1`, is a release candidate that precedes the actual `0.1.0`. Its packages and image are removed once `0.1.0` is released.

Linux needs the glibc library 2.28 or newer, which means Debian 10, Ubuntu 20.04, RHEL 8 or newer. `uname -m` shows the server's processor: `x86_64` is x64 and `aarch64` is arm64.

## Package on a server

1. Copy the package and the checksums to the server:

   ```sh
   scp term-code-0.1.0-linux-x64.tar.gz SHA256SUMS server:
   ```

2. On the server, check that the file is intact. `OK` should appear next to the package name:

   ```sh
   sha256sum --check --ignore-missing SHA256SUMS
   ```

3. Unpack it:

   ```sh
   mkdir -p ~/.local/opt ~/.local/bin
   tar -xzf term-code-0.1.0-linux-x64.tar.gz -C ~/.local/opt
   ```

4. Create a link to the program:

   ```sh
   ln -sfn ~/.local/opt/term-code-0.1.0-linux-x64/bin/term-code ~/.local/bin/term-code
   ```

5. Run it:

   ```sh
   ~/.local/bin/term-code ~/project
   ```

   If `~/.local/bin` is in your `PATH` variable, `term-code ~/project` is enough.

**Updating:** unpack the new package and repeat step 4 with its name. Your settings stay, because they are in `~/.term-code`.

**Removing:** delete the program folder and the link. To also remove settings, logs and copies of unsaved files, delete `~/.term-code`.

### On a Mac

Unpack the package with `tar`, as above. A package downloaded with a browser may be blocked, because macOS does not know its author. To remove the block, before unpacking:

```sh
xattr -d com.apple.quarantine term-code-0.1.0-darwin-arm64.tar.gz
```

## Docker image

You can pull the image of a released version from the project's registry; then replace the name `term-code:0.1.0` in the commands below with the full one:

```sh
docker pull ghcr.io/vintage007/term-code:0.1.0
```

You can also build it yourself from the packages in `dist/`:

```sh
make image      # creates term-code:0.1.0
```

To move it to a server without access to the registry, send it as a file: `docker save term-code:0.1.0 | ssh server docker load`. The image must match the server's architecture. `make image PLATFORMS=linux/amd64,linux/arm64` builds both at once.

Open the current folder:

```sh
docker run -it --rm \
  --user "$(id -u):$(id -g)" \
  -e TERM -e COLORTERM \
  -v "$PWD":/work \
  -v term-code:/data \
  term-code:0.1.0
```

| Part of the command | What it is for |
|---|---|
| `--user …` | saved files belong to you |
| `-e TERM -e COLORTERM` | full colors |
| `-v "$PWD":/work` | the folder you open; the program can access nothing else |
| `-v term-code:/data` | settings, copies of unsaved files and [logs](logs.md), if you turn them on, are kept for next time |

To open a file right away, add its name at the end, for example `term-code:0.1.0 README.md`.

The `term-code` volume belongs to the user who ran the program first. Another person on the same server should use a different name, for example `-v term-code-anna:/data`.

The image also works with stricter limits. You can add any of these:

```sh
--network none --read-only --cap-drop ALL --security-opt no-new-privileges
```

The terminal in the program runs inside the container, so it only sees `/work` and the programs from the image.

### Git in the container

- **Name and email for commits**: add `-v ~/.gitconfig:/data/.gitconfig:ro`.
- **`pull` and `push` over HTTPS**: work right away, the program asks for the password or token.
- **`pull` and `push` over SSH**: the container has to know your user and keys. On Linux add:

  ```sh
  -v /etc/passwd:/etc/passwd:ro -v ~/.ssh:"$HOME/.ssh":ro
  ```
