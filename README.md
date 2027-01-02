# term-code

A code editor that runs entirely in the terminal and looks and works as much like VS Code as possible. It is built on the code of [Code - OSS](https://github.com/microsoft/vscode). It is meant for servers without a graphical interface or a browser, such as bastion hosts.

This project is not a Microsoft product and is not endorsed by Microsoft.

## Status

The first part of the local version works: the File, Edit and Selection menus, an Explorer that creates, copies, moves, renames and deletes files, tabs, editing with syntax highlighting and VS Code commands, saving with protection against data loss, the Command Palette, quick file opening, find and replace in a file and across the project, a terminal, user and project settings with color themes and auto save, custom keyboard shortcuts, the mouse, and Git: the list of changes, side-by-side comparison, commits (including amending the last one and pushing right away), history with reverting and cherry-picking commits, branches, `pull` and `push`.

## Running

You can run the program from a standalone package or from the Docker image. A package needs no root, no internet and no Node installation. The commands below open the folder `~/project`; put your own in its place. The latest version number is on the [Releases](https://github.com/vintage007/term-code/releases) page. `Ctrl+Q` quits the program.

A permanent installation, a server without internet, updating, removing and Git in the container: [docs/install.md](docs/install.md).

### macOS: package

For Apple Silicon (M1 or newer) and macOS 13.5 or newer. Download the package, check that it is intact, unpack it and run it:

```sh
VERSION=0.2.0
PACKAGE=term-code-$VERSION-darwin-arm64
curl -fLO "https://github.com/vintage007/term-code/releases/download/v$VERSION/{$PACKAGE.tar.gz,SHA256SUMS}"
shasum -a 256 --check --ignore-missing SHA256SUMS
tar -xzf "$PACKAGE.tar.gz"
"./$PACKAGE/bin/term-code" ~/project
```

macOS may block a package downloaded with a browser instead of `curl`: [how to unblock it](docs/install.md#on-a-mac).

### Linux: package

For x64 and arm64 with glibc 2.28 or newer, which means Debian 10, Ubuntu 20.04, RHEL 8 or newer. On an ARM processor (`uname -m` prints `aarch64`) replace `linux-x64` with `linux-arm64`.

```sh
VERSION=0.2.0
PACKAGE=term-code-$VERSION-linux-x64
curl -fLO "https://github.com/vintage007/term-code/releases/download/v$VERSION/{$PACKAGE.tar.gz,SHA256SUMS}"
sha256sum --check --ignore-missing SHA256SUMS
tar -xzf "$PACKAGE.tar.gz"
"./$PACKAGE/bin/term-code" ~/project
```

### macOS and Linux: Docker

The same command works on both systems, because the image has both architectures. It is downloaded on the first run.

```sh
docker run -it --rm \
  --user "$(id -u):$(id -g)" \
  -e TERM -e COLORTERM \
  -v ~/project:/work \
  -v term-code:/data \
  ghcr.io/vintage007/term-code:0.2.0
```

The program sees only the folder given before `:/work`. Settings and copies of unsaved files stay in the `term-code` volume for next time. What each option does: [docs/install.md](docs/install.md#docker-image).

### Windows

TODO: there is no package for Windows, and nothing has been tested on it yet.

### From source

On macOS and Linux:

```sh
make setup                 # once: the VS Code submodule, Node and dependencies
make run ARGS=~/project    # a folder or a file; without ARGS, the current folder
```

Without `make`, after building: `.tools/node/bin/node out/cli.mjs ~/project`.

## Shortcuts

The VS Code shortcuts for Linux apply, also on a Mac, because the terminal does not pass on `Cmd`. The most important ones are below, the full list is in [docs/keymap.md](docs/keymap.md), and the differences are in [docs/differences.md](docs/differences.md).

| Shortcut | Action |
|---|---|
| `F1` | Command Palette |
| `F10`, `Alt+F` | File menu: everything you can do with files and folders |
| `F10` and `→`, `Alt+E` | Edit menu: undo, clipboard, find and comments |
| `F10` and `→` twice, `Alt+S` | Selection menu: selecting, copying and moving lines, multiple cursors |
| `Ctrl+O` | open a folder, a repository or a file |
| `Ctrl+N`, `Ctrl+K N`, `Ctrl+K Shift+N` | new untitled file, new file in a folder, new folder |
| `F2`, `Delete` in the Explorer | rename, delete permanently after confirmation |
| `Ctrl+C`, `Ctrl+X`, `Ctrl+V` in the Explorer | copy, cut, paste into the selected folder |
| `Ctrl+P` | open a file by name; `name:12` goes to that line |
| `Ctrl+F`, `Ctrl+H` | find, replace; `F3` and `Shift+F3` move between matches |
| `Ctrl+Shift+F`, `Ctrl+Shift+H` | find, replace in the project; without extended keys: `F1` and "Find in Files" |
| `F4`, `Shift+F4` | next, previous match in the project |
| `Ctrl+K G` | Git: changed files; `+` stages, `-` unstages, `Space` shows the changes; [how to make a commit](docs/keymap.md#how-to-make-a-commit), [amend it or push it right away](docs/keymap.md#other-kinds-of-commits), [switch branches](docs/keymap.md#branches), [pull and push changes](docs/keymap.md#pull-and-push) |
| `Ctrl+K H` | commit history; `Enter` shows what a commit changed, and `Space`, [what you can do with it](docs/keymap.md#what-you-can-do-with-a-commit): revert, cherry-pick, reset… |
| `F7`, `Shift+F7` | next, previous change in the comparison |
| `Tab`, `Space` while searching | go to the options, turn one on or off |
| `Ctrl+S`, `Ctrl+K S` | save, save all |
| `Ctrl+W`, `Ctrl+Q` | close the tab, quit |
| `Ctrl+]`, `Ctrl+[`, `Alt+1`…`Alt+9` | next tab, previous tab, tab with that number |
| `Ctrl+K Shift+←`, `Ctrl+K Shift+→` | move the tab left, right |
| `Ctrl+K Ctrl+S` | keyboard shortcuts: change one, add another to the same command, restore the default |
| `Ctrl+K Ctrl+T` | color theme |
| `F1` and "Open User Settings" | [settings](docs/settings.md): indentation, auto save, hidden files and more |
| `F6` | go to the next part of the window: editor, terminal, side bar |
| `Ctrl+Shift+E` | go to the Explorer and back |
| `Ctrl+B` | show or hide the side bar; when hidden, it also opens when you point at an icon on the left |
| `Ctrl+J`, `Ctrl+Shift+J`, `Ctrl+Shift+W` | terminal: open it, return to it or hide it; open another one; close it |
| `Ctrl+D` | delete a line in a file |
| `Ctrl+K D` | select a word, then the next identical ones, to change them all at once |
| `Ctrl+Shift+[`, `Ctrl+Shift+]` | page up, page down |
| `Enter`, `Space`, `←`, `→` in the Explorer | open, preview, collapse, expand |

The VS Code commands for the cursor, words, lines, indentation and comments work in the editor.

The mouse works as in VS Code: clicking, selecting, dragging files and tabs, the wheel and the right-click menu, also in the terminal. In iTerm2 the right button has to be [enabled once in the settings](docs/keymap.md#right-click-menu). Details: [docs/keymap.md](docs/keymap.md#mouse), and separately [how to select and copy text](docs/keymap.md#how-to-select-and-copy-text) and [how to move a file, folder or tab](docs/keymap.md#how-to-move-a-file-folder-or-tab). The keyboard can do all of this too; the one exception is selecting part of the text in the terminal, because there the keyboard only selects everything ("Terminal: Select All").

## Architecture

The client (the interface) and the server (files, search, terminal, Git) are two processes connected by a Unix socket. They speak the VS Code protocol, so later the client will also be able to connect to a server on another computer.

| Folder | Contents |
|---|---|
| `src/cli` | starting the program and the server |
| `src/client` | the interface: terminal, editor, window |
| `src/server` | the VS Code server limited to the services we need |
| `src/shared` | the contract between client and server, limits |
| `src/upstream` | the only place that imports VS Code modules |
| `lib/vscode` | VS Code sources pinned to a release |
| `licenses` | licenses of bundled programs whose packages do not include them |
| `scripts` | installing Node, building the packages and testing them |
| `.github` | GitHub Actions jobs |
| `runners` | GitLab runners on a Mac: installation, configuration and [instructions](runners/README.md) |

A package is the program from `out/`, Node, the native parts for one platform, and the licenses. The packages for all platforms come from one build, and the Docker image from the same packages.

On the server, `ripgrep`, the same one as in VS Code, searches for files and text in the project. It skips files listed in `.gitignore` and folders such as `node_modules`. Open files are searched by the client, so the results also include unsaved changes.

Git is the `git` program installed on the server. It is run by the command layer of VS Code's Git extension, while the view and the actions are ours.

## Security and data

- The server listens only on a Unix socket in a private folder and requires a one-time token. It opens no ports and exits together with the client.
- The shell runs on the server, and its control sequences are handled by an emulator inside the program. They never reach your terminal, so a program in the panel cannot, for example, change your clipboard. It receives mouse events only if it asks for them, and only from the panel area.
- File content reaches the screen only after control characters are replaced with visible ones. Messages from libraries are silenced while the program occupies the screen.
- The program runs Git only once you trust the repository, because its settings can point to programs to execute. The approvals are in `~/.term-code/trusted-folders.json`. Git has no access to your terminal, so neither Git nor a script run during a commit can ask for anything directly on the screen.
- Git and SSH ask for server passwords in the program's window, through a Unix socket in the same private folder. Only a running Git command that knows the one-time token can ask. The program does not display, store or log passwords; Git itself can remember them if `credential.helper` is set.
- Discarding changes in Git is permanent and always requires confirmation.
- The program collects no telemetry and never connects to the network on its own. It contacts a Git server only when you tell it to.
- Deleting is permanent, because the server has no trash, and it always requires confirmation. Files disappear right away, with no copy in `/tmp`, and for a symbolic link only the link is removed.
- Copying never replaces anything, and a copy appears only once it is complete, without the `setuid` and `setgid` bits. Moving never replaces anything without asking. When moving to another disk, a full copy is made first and only then is the source removed, also without a trace in `/tmp`.
- Saving keeps the owner, permissions and links. A file changed by someone else is not overwritten without asking.
- If saving is interrupted or the SSH connection drops, unsaved content goes to `~/.term-code/recovery`. The next start tells you where it is.
- Project settings (`.vscode/settings.json`) may come from a stranger, so they cannot turn off confirmation questions, and file patterns in them are limited. Details: [docs/settings.md](docs/settings.md#project-settings).
- Your own settings and shortcuts (`User/settings.json`, `User/keybindings.json`), logs and copies are in `~/.term-code`, readable only by you. The program does not read the settings of an installed VS Code. `TERM_CODE_DATA_DIR` sets a different folder.
- The program keeps no log unless you start it with `--log info`. The log says what you did and with which files, without file content or typed text, and is deleted after 7 days. Only `--log trace`, meant for tests, also saves everything you type. Details: [docs/logs.md](docs/logs.md).

## Development

`make check` runs formatting, lint, type checks and tests, and `make audit` checks for known vulnerabilities. GitHub Actions repeats this for every pull request (tests on Linux x64 and arm64 and on macOS 15 and 26) and scans the Git history for secrets; for a pull request that only touches documentation it only scans for secrets. After a merge, all the checks run again on `main`. If you have Docker, `make secrets` runs the same scan on your computer.

| Command | Action |
|---|---|
| `make package` | builds the packages for all platforms in `dist/`, with checksums |
| `make test-package` | runs them without internet or root on Debian 10 and 13, AlmaLinux 8 and Fedora 45, and on a Mac also on macOS; requires Docker |
| `make image` | builds the Docker image from the packages |
| `make test-image` | tests the image, also with a read-only file system and after `docker stop` |
| `make audit-image` | scans the image for vulnerabilities that already have a fix |
| `make soak`, `make soak-stop` | uses an image like a person for many hours, for example a release candidate for a whole day; [how it works](docs/soak-test.md) |

The Node version and its checksums are in `scripts/node.txt`. The file explains why it is temporarily newer than in VS Code.

CI builds and tests the packages and the image only after a tag is created, so after changing them run these commands yourself or make a release candidate. How this works, on which systems the packages are tested and where to see the results: [docs/pipeline.md](docs/pipeline.md).

GitHub sometimes has no free macOS machine. It then cancels the job after 15 minutes, and the whole run turns red although nothing is broken. The `rerun` workflow starts such jobs again by itself, so wait before you act: the run turns yellow again. It does not touch a run in which any job got a machine and failed. One run can be repeated at most 50 times, which takes up to 13 hours. This is the limit of GitHub, so after that the run cannot be repeated by hand either. To start new checks, close the pull request and open it again; on `main` the next merge starts them.

### New release

1. Change `version` in `package.json` in a pull request and merge it. Enter only the version, without the `rc` suffix.
2. When the checks on `main` are green, the `candidate` workflow tags that commit as a release candidate, such as `v0.1.0-rc1`, and starts its release. From then on every merge to `main` gives the next candidate: `rc2`, `rc3` and so on up to `rc99`, with no further change to `package.json`. This ends with the release of the final version, and nothing more is tagged until `version` changes again.

   You can also push such a tag yourself, for example for an older commit:

   ```sh
   git fetch origin
   git tag v0.1.0-rc1 <commit>
   git push origin v0.1.0-rc1
   ```

3. CI makes sure that this commit has passed all the checks on `main` and that no new vulnerabilities are known in the dependencies. Then it builds and tests the packages, builds the image from them and tests that too, one stage after another. If a stage fails, the next one does not start. If you pushed a tag yourself before `main` was green, rerun the `verify` job later; a new tag is not needed.
4. The packages with checksums appear on the [Releases](https://github.com/vintage007/term-code/releases) page, and the image for both architectures in the `ghcr.io/vintage007/term-code` registry. These are the same files that passed the tests. They carry the `rc1` suffix in their names and in `term-code --version`. The description lists what has changed since the previous final version. It is made from the titles of the merged pull requests, as described in [docs/pipeline.md](docs/pipeline.md#release-description).
5. Try the candidate, also with the [soak test](docs/soak-test.md). If it needs a fix, merge the fix and wait for the next candidate. If it is good, make the actual release: on the [Actions](https://github.com/vintage007/term-code/actions/workflows/release.yml) page open the run of this candidate and choose **Review deployments**, `final-release`, **Approve and deploy**. The `final-release` job, which has been waiting for this, creates the tag `v0.1.0` on the same commit and starts its release.

   Every candidate has its own `final-release` job. Approve only the one you want to release and leave the others.

   The job appears only when all the earlier stages have passed. It waits up to 30 days and then fails, which changes nothing in the published candidate. GitHub does not let it create the tag if the files in `.github/workflows` have changed on `main` since the candidate. In both cases push the tag yourself, with the same effect:

   ```sh
   git fetch origin --tags
   git tag v0.1.0 v0.1.0-rc1
   git push origin v0.1.0
   ```

   CI goes through the same stages again. It refuses a commit that has not been released successfully as a candidate for this version. After the release it removes the packages and images of all the candidates for this version; their tags stay.

If the number in the tag does not match `package.json`, no release is made. A tag in any other form, such as `v0.1.0-RC1`, starts nothing. Do not create a release by hand on the Releases page, because CI will then not add the packages to it.

## License

[MIT](LICENSE), © 2026 Robert Wasilewski. Contains code from Code - OSS, © Microsoft Corporation, under the MIT license. License texts and information about third-party components are written to `out/licenses` during the build.
