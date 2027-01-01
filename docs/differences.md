# Differences from VS Code

Deliberate deviations and their reasons.

## Shortcuts

The Linux shortcuts apply on every system, because the terminal does not pass on the `Cmd` key. You can change each of them: [Custom shortcuts](keymap.md#custom-shortcuts).

| Shortcut | VS Code | term-code | Reason |
|---|---|---|---|
| `Ctrl+Shift+[`, `Ctrl+Shift+]` | folding and unfolding code | page up, page down | an Apple keyboard has no separate PageUp and PageDown |
| `Ctrl+]`, `Ctrl+[` | increasing and decreasing the line's indentation | next and previous tab | `Ctrl+PageDown` and `Ctrl+PageUp` need keys that are missing; `Tab` and `Shift+Tab` change the indentation |
| `Ctrl+J` | shows or hides the panel | opens the terminal, returns to it, and from the terminal hides the panel | one shortcut that works in every terminal is enough for working with the terminal and files |
| `Ctrl+Shift+J` outside search | none | another terminal | it is next to `Ctrl+J`; ``Ctrl+Shift+` `` works too |
| `Ctrl+D` in a file | selects the next occurrence | deletes the line | the author's preference; `Ctrl+Shift+K` does not arrive from classic terminals, and `Ctrl+K D` selects the next occurrence |
| `Ctrl+K D` | compares the file with the saved version | selects the next occurrence | the author's preference; `Ctrl+D` deletes the line, and comparing with the saved version does not exist yet |
| `Ctrl+Shift+W` in the terminal | closes the program window | ends the shell and closes its tab | the author's preference; `Ctrl+W` in the shell deletes a word |
| `Ctrl+C` in the terminal with text selected | on Linux interrupts the program, on Windows copies | copies and clears the selection; the next one interrupts the program | a classic terminal does not tell `Ctrl+Shift+C` from `Ctrl+C` |
| `Ctrl+]`, `Ctrl+[` in the terminal | go to the shell | next and previous terminal | the same as editor tabs; `Ctrl+PageDown` needs a key that is missing |
| `Ctrl+K N`, `Ctrl+K Shift+N` | none | new file and new folder in the Explorer | VS Code has these commands only under the mouse |
| `Ctrl+K H` | none | shows the commit history | VS Code has no shortcut for it; this one works in every terminal |
| `Ctrl+K G` | none | shows "Source Control" | the VS Code shortcut, `Ctrl+Shift+G`, works too, but a classic terminal does not pass it on |
| `+`, `=`, `-`, `Delete` and `Backspace` on the Git list of changes | none | stage, unstage and discard changes | VS Code has these actions only under the mouse |
| `F7`, `Shift+F7` in the comparison | open the change view for screen readers | next and previous change | the VS Code shortcut, `Alt+F5`, works too, but on an Apple keyboard it needs several keys at once |
| `Ctrl+K Shift+←`, `Ctrl+K Shift+→` | none | move the tab | the VS Code shortcut, `Ctrl+Shift+PageUp` and `Ctrl+Shift+PageDown`, works too, but needs keys that are missing, and some terminals take it over |
| `Ctrl+O` | on Linux opens only a file, on macOS a file or folder | a file or folder | the author's preference; one shortcut is enough |
| `F10` | a debugging step; `Alt` alone opens the menu | the File menu, and from it Edit and Selection with the sideways arrows | the terminal does not pass on `Alt` alone, and `Alt+F` on a Mac often types a character |
| `Backspace` in the Explorer | none | deletes the file, after confirmation | an Apple keyboard has no separate Delete |
| `Ctrl+P` on an open file list | selects, and releasing `Ctrl` opens | selects the next one, and `Enter` opens it | the terminal does not pass on the release of a key |

A classic terminal sends ``Ctrl+` `` the same way as `Ctrl+Space`, so `Ctrl+J`, which always works, opens the terminal.

`Ctrl+Shift+P`, `Ctrl+Shift+F`, `Ctrl+Shift+H` and `Shift+Enter` in the find window arrive only from terminals with extended keys (below). `F1`, with "Find in Files" and "Replace in Files" in it, and `Shift+F3` always work.

The shortcuts for search options (`Alt+C`, `Alt+W`, `Alt+R`, `Alt+L`) often type a character on a Mac, such as "ć", because that is how `Option` works. `Tab` and the space bar then turn the options on. Replacing all matches (`All`) is available the same way, because many terminals do not tell `Ctrl+Alt+Enter` from `Alt+Enter`.

### When `Ctrl+Shift+[` works

A classic terminal sends `Ctrl+[` and `Ctrl+Shift+[` the same way as `Escape`, and `Ctrl+Shift+]` the same way as `Ctrl+]`. The program turns on extended keys where the terminal knows them, for example in iTerm2, kitty, Ghostty, WezTerm and foot.

- **Terminal.app** in macOS does not have them. What remains is `Fn+↑` and `Fn+↓`, that is, PageUp and PageDown, and with `Ctrl` the previous and next tab.
- **tmux** passes them on after you add this to `~/.tmux.conf`:

  ```
  set -s extended-keys on
  set -as terminal-features 'xterm*:extkeys'
  ```

## Behavior

| Area | term-code | Reason |
|---|---|---|
| Starting without a path | opens the current folder | in a terminal the working folder is already chosen |
| Menus | only "File", "Edit" and "Selection"; "File" also has "New Folder", "Rename" and "Delete Permanently" | the other menus are not done yet; VS Code has these three items only under the right mouse button |
| "Edit" menu: "Cut", "Copy" and "Paste" | apply to whatever has the focus, also files in the Explorer; with nothing to copy they are unavailable | in VS Code they are always available, but "Cut" and "Copy" do not work on files from the Explorer |
| "Edit" menu: "Emmet: Expand Abbreviation" | none | Emmet is an extension built into VS Code, and the program does not run extensions yet |
| "Selection" menu: the key for adding a cursor | `Alt` or `Ctrl` on every system | on a Mac, VS Code offers `Cmd`, which the terminal does not pass on |
| "Selection" menu: "Select All" in the terminal | selects the terminal content | it applies to the place with the focus, like "Copy" and "Paste" from the "Edit" menu |
| Right-click menu | only items the program already supports; the activity, title and status bars have no menu | in VS Code you mostly choose there what should be visible, and that does not exist yet |
| "Copy Relative Path" on the root folder | unavailable | VS Code then copies empty text |
| "Open in Integrated Terminal" | also in the palette | every command should work without a mouse; VS Code has it only in the menu |
| Closing several tabs at once | a tab disappears right after you answer the question about its changes | VS Code closes the tabs only after the last answer, and after "Don't Save" and a later "Cancel" it discards the changes in a tab that stays |
| Mouse: pointing without clicking | only opens a hidden side bar, after stopping on an icon; otherwise it highlights nothing and shows no tooltips | the author's preference; every mouse movement would load the SSH connection, so the program asks the terminal for them only when the bar is hidden |
| Mouse: dragging | selects text and moves files in the Explorer and tabs on the bar; it does not move text, open files dropped on the editor or resize panels | not done yet |
| Dragging a file | the status bar also says where it will go | the terminal cannot show a name next to the pointer, and with few colors the highlight is hard to see |
| The question after dropping a file | "Move, Don't Ask Again" as a separate button | a window in the terminal has no checkbox, which VS Code shows next to the buttons |
| Dragging a tab | the tab takes the place of the one it was dropped on | VS Code looks at which half of the tab; in a terminal a tab is only a few characters wide |
| Copying and moving files | one item at a time, without undo; a pasted file does not open | selecting many items and undo do not exist yet; without preview tabs every pasted file would leave an open tab |
| Pasting a cut file when the name is taken | asks whether to replace it or merge the folders, the same as after dragging | VS Code then shows only an error |
| Copying files by dragging with `Ctrl` | none; `Ctrl+C` and `Ctrl+V` work | in iTerm2 `Ctrl` with a click is the right button |
| A copy of a file or folder | appears only once it is complete; a folder with a pipe or socket is not copied | after an error VS Code leaves an incomplete copy, and on a pipe it would hang the server |
| A copy of a program with the `setuid` or `setgid` bit | loses that bit | the copy belongs to you, so others would run it with your permissions |
| Moving to another disk | copies links as links, and removes the source in place | VS Code copies what they point to, loses broken ones, and moves the source to the shared `/tmp` |
| Mouse: clicking a file in the Explorer | opens it on a permanent tab | there are no preview tabs yet, which VS Code replaces with the next file |
| Mouse: clicking a character in the editor | the cursor goes before that character | the terminal reports a cell, not half of it |
| "Open Recent" and working with several folders at once | none | not done yet |
| "Open" and "Save As" windows | a path in a field, with a list below it | this is the VS Code window for remote work; the system one needs a graphical environment |
| The folder where the "Open" window starts | the parent of the open one | other repositories usually are there; VS Code starts from the last file, but `Ctrl+P` opens files from the project faster |
| Deleting files | permanent, without a trash or undo, always after a question | the server has no trash; VS Code does the same when working remotely |
| Deleting a folder | right away, in place | VS Code moves it to `/tmp` and deletes it in the background: on a shared server the content would be visible there, and after quitting the program it would stay on the disk |
| Changing the folder | terminals keep running, and new ones start in the new folder | closing them would stop the programs running in them |
| Renaming or moving an open file | keeps unsaved changes but clears the undo history | VS Code ties that history to the file's location |
| Opening a closed file again | starts with an empty undo history | not done yet; VS Code can still undo the changes from before the file was closed |
| Typing a name in the Explorer | going to another place cancels the change | VS Code then confirms the name, and it is easy to leave the field by accident with a keyboard shortcut |
| `↑` from the first item of the Explorer | selects the whole folder, like clicking an empty area | in VS Code only a click works |
| The tab of an untitled file | always "Untitled-1" | VS Code shows the start of the content on it; not done yet |
| Clipboard | `Ctrl+V` pastes text copied in the program; the terminal's own shortcut pastes text from your computer | the program does not read the user's clipboard |
| Find window | takes a line above the content instead of covering it | in a narrow terminal it would hide the matches |
| Find field | one line, without history under the arrows | not done yet; `\n` in a regular expression finds a new line |
| Terminal | the terminal tabs are in the panel header; without splitting, links and shell integration | not done yet |
| Selecting in the terminal | also includes the cell under the pointer | without this it would be impossible to select the last column |
| Shell in the terminal | does not see the variables of your terminal, such as `TMUX` | it runs in a different terminal, so programs would get wrong information |
| Quitting the program | also ends the shells and what runs in them; background jobs (`&`) depend on the shell, as when closing any terminal | the server exits together with the client |
| Project search | results as a list of files, without a folder tree, a results editor and searching only in open files | not done yet |
| Arrows in the project search fields | go to the next field and to the results | the fields have one line, and macOS captures `Ctrl` with arrows |
| Preview of replacing in the project | on the list of results, without comparing files side by side | not done yet |
| Replacing in files that are not open | cannot be undone; the program warns about it | VS Code undoes it for many files at once, while our undo works within a tab |
| Replacing after a file changed on disk | skips the places whose content changed and says how many | safety: on a server, other people change files too |
| Trusting a folder (Workspace Trust) | the program asks only when you open the Git view or run a Git command, and without approval only Git does not work | nothing else currently runs programs from the open folder; removing the entry from `~/.term-code/trusted-folders.json` withdraws the approval |
| Git: scope | changes, commit, history, branches, `fetch`, `pull` and `push`; without a `stash` list, merging and renaming branches, deleting them on the server, deleting tags, adding servers, creating a repository and several repositories at once | not done yet; you can do these things in the terminal |
| Git: the list next to the "Commit" button | "Commit & Push", "Commit (Amend)", "Create New Branch & Commit", "Commit & Force Push" and "Amend & Force Push"; without "Commit & Sync" | the author chose the set; VS Code does not have three of these items |
| Git: the list next to "Sync Changes" and "Publish Branch" | the same as next to "Commit" | right after a commit is when you most easily notice that it needs amending |
| Git: "Commit (Amend)" without staged changes | the program asks whether to include all of them; if there are none, it asks for a new message | VS Code skips unstaged changes without asking, so the commit would stay the same |
| Git: force push | always with approval, naming the branch being replaced; without "Don't Ask Again" | VS Code blocks it by default, and it is enabled in settings that the program does not support |
| Git: the branch on the status bar | without `*` and `+`, which mean changes in files | this would require checking the whole repository every few seconds, also when the list of changes is not visible |
| Git: the list of branches | the last commit in the same line, and an exactly typed name is selected right away | a list item has one line; in VS Code a branch with a similar name may come first |
| Git: a switch that would overwrite changes | also asks about files that Git does not track; `Force Checkout` discards only what is in the way | VS Code then shows a Git error, and `Force Checkout` discards all changes in the repository |
| Git: stashing changes when switching | without asking for a message; if switching fails, the changes come back right away | fewer steps; in VS Code they would stay stashed |
| Git: a tag without a message when `tag.gpgSign` is on | the program says that a message is needed | VS Code opens the message in an editor tab and waits until it is closed |
| Git: commits on both sides | the program asks whether to merge or rebase | VS Code shows a Git error that tells you to change the settings |
| Git: tags on `pull` | only those that concern the pulled commits, as in Git itself | VS Code pulls all of them and stops if one was moved on the server |
| Git: the "…" menu in the view | none; the commands are in the palette (`F1`) | not done yet |
| Git: refreshing the list | right after a change in an expanded folder, an open file or the `.git` folder, and the rest every few seconds, less often in a large repository; only when the list or a comparison is visible | VS Code watches all folders, which takes a lot of system resources on a server |
| Git: approving a connection to a new SSH server | "no" is selected at the start, and the question contains the whole text from SSH | the question appears while you work, so an accidental `Enter` must not mean approval |
| Git: the password of a GPG key | Git does not ask for it; a commit signed with such a key succeeds when the agent remembers the password, and otherwise the program says [what to do](keymap.md#signed-commits-and-tags) | GPG asks with its own program on a screen occupied by the editor |
| Git: file names with a backslash | actions on such a file are rejected | VS Code turns this character into `/` and would change a different file |
| Git: unstaging a renamed file | also unstages the deletion of the old one | in VS Code the old name stays on the list as deleted |
| Git: reverting a commit and reset | "Revert Commit" and "Reset to Commit..." in the commit menu and in the palette | the author's preference; VS Code does not have them |
| Git: the commit menu | `Space` and `…` in the line also open it; it also has "Undo Last Commit" | the menu must not depend on the right mouse button |
| Git: the files of a commit | below the commit on the list, and each opens separately | VS Code shows them all at once in one editor, which does not exist here yet |
| Git: the message of a commit | below the expanded commit, up to 8 lines; "Copy Commit Message" copies all of it | VS Code shows it in a tooltip under the mouse pointer |
| Git: the result of "Compare with..." | a list of files above the history | as above: VS Code opens an editor for many files |
| Git: the range of the history | "Auto", "All" or one branch; without the "Incoming Changes" and "Outgoing Changes" lines and "Compare with Merge Base" | not done yet; the status bar shows the number of commits to pull and push |
| Git: the length of the history | up to 5000 commits | the layout of the graph is computed from the start after every change |
| Git: labels in the history | all branches and tags: the first with its name, the others as a number | VS Code by default hides those outside the chosen range, so a new tag, for example, would not be visible |
| Git: cherry-pick of a merge commit | the program asks and takes all the changes it brought in | VS Code shows a Git error |
| Git: "Undo Last Commit" | the message returns to the field only if it is empty | VS Code replaces what has already been typed |
| Git: "Open File" on a file from the history | opens the file from disk | a tab with just the old version is not done yet; the comparison shows the old version |
| File history ("Timeline") | only the commits of the open file; without uncommitted changes, folder history and local copies; visible when you trust the repository | not done yet; "Git: Open Changes" shows uncommitted changes |
| Git conflicts | the file opens with markers, without a merge editor | not done yet |
| Comparing files | always side by side | the author's preference; in a narrow window VS Code shows the changes one below the other |
| Comparison: whitespace-only changes | visible | VS Code ignores them by default and has a button for this, which does not exist here yet |
| Comparison: very different files | ends after 0.3 s with a less exact result | VS Code computes in a separate thread for up to 5 s; here that would hold up the keyboard |
| Git changes in the Explorer and next to line numbers | none | not done yet |
| Files larger than 50 MB | project search skips them | the program does not open them, and a long line would have to fit in memory |
| Project search time | at most 5 minutes; after that the results are incomplete and the program says so | the folder may even be `/` |
| Quick open | only files, without symbols (`@`, `#`) and `:` alone | symbols need language extensions, which is the next stage |
| Very large folders | quick open searches up to 300 thousand files and says when the list is incomplete; a full path always works | the list is in the server's memory, and the folder may even be `/` |
| Shortcuts editor: actions | the space bar and the right button open the same list instead of a menu | one place for the keyboard and the mouse |
| Shortcuts editor: `↓`, `↑` and `Enter` in the search field | go to the list and back | macOS captures `Ctrl+↓` |
| Shortcuts editor: the "when" condition | a separate field, without name suggestions | suggestions wait for the next stage |
| Shortcuts editor: the recording window | lists the names of commands with the same shortcut, not just their number | a number cannot be clicked to see them |
| Errors in `keybindings.json` | a notification describes them after saving; valid entries work | underlining errors in JSON does not exist yet |
| A shortcut made of a modifier alone, such as `shift shift` | unavailable | the terminal does not pass on pressing `Shift` alone |
| Command history and search options | remembered until you quit the program | not done yet |
| File encoding | UTF-8 only; other files are not opened | saving would change their content |
| Settings | only the `settings.json` file, without a screen listing the settings and without name suggestions; `Ctrl+,` opens the file | not done yet; [Settings](settings.md) has the list |
| Settings: errors | a notification with the name of the setting and the allowed values; an invalid value has no effect | underlining errors in JSON does not exist yet; VS Code silently corrects some invalid values |
| Project settings | `git.confirmSync` and `explorer.confirmDragAndDrop` work only from the user's file, and file patterns have at most 3 asterisks in one part of the path | security: someone else's repository must not turn off confirmation questions or hang the program |
| Auto save after a conflict or error | waits until you save the file yourself | a window with a question would interrupt typing |
| Themes | 10 built-in ones; without themes from extensions, file icons and matching the system | extensions are the next stage |
| High contrast themes | the selection has a background in the color of the border | VS Code draws a border, for which there is no room in a terminal cell |
| Selected text in a theme where it would be unreadable | white or black | in the terminal a line has more colors than in VS Code, and the theme does not match them to the selection |
| Terminal: `terminal.integrated.scrollback` | at most 50000 lines | every terminal keeps them in memory, and VS Code has no limit |
