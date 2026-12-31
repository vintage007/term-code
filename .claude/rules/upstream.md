# VS Code code and licenses

## Submodule and patches
- The sources are in `lib/vscode`, pinned to the tag of a stable release, never to `main`.
- Do not edit files in `lib/vscode` directly. A necessary change is a separate, small patch in `patches/` with a description: what it changes, why, and when it can be removed.
- Order of preference: using a module unchanged, then configuration (the product description in `build.mjs`), then our own implementation of an interface from VS Code, then replacing a module, and a patch last.
- Replacing a module is an entry in `overrides` in `build.mjs`: our file replaces a whole VS Code file, without changing the submodule. The file must describe what it replaces and why. The build stops when VS Code removes a module that is being replaced.
- An update is a separate PR from the `upstream/<tag>` branch: the new tag, applying the patches, full tests, a review of changes in the modules used and in the licenses.

## What to use
- Take only the modules needed by a working feature. Before writing your own logic for the editor, shortcuts, themes, settings, search or protocol, look for it in `lib/vscode/src/vs`.
- Use the `common` and `node` layers. The editor's view model (`vs/editor/common/viewModel`) does not depend on a browser.
- The `browser` and `electron-*` layers and `vs/sessions` are forbidden by default. An exception requires checking that the module with its whole import tree works without a DOM. Today these are the editor commands and the reaction to the mouse (`src/upstream/commands.ts`), context keys and TextMate highlighting.
- VS Code modules are not a stable API. Import them through thin adapters in `src/upstream/`, so that a change in a new release touches one place.
- The client and the server come from the same build. The VS Code server rejects a client with a different commit; do not work around this.
- Do not include Copilot features, agents, telemetry or Microsoft experiments.

## MIT license
- The project is under the MIT license, © Robert Wasilewski (`LICENSE`). Microsoft's code stays under their notice: keep Microsoft's copyright headers in files that are copied or changed.
- Every package and every image contains: the project's `LICENSE`, `LICENSE.txt` and `ThirdPartyNotices.txt` from VS Code, and the licenses of the other dependencies.
- MIT covers the VS Code repository, not everything around it. Check the license of every built-in extension and binary separately.

## Trademarks and the Marketplace
- The names "Visual Studio Code" and "VS Code" and their logos must not be part of the product's name, icon or domain. A statement of fact, such as "based on Code - OSS", must not suggest Microsoft's endorsement.
- Do not use the Visual Studio Marketplace or extensions from it: its terms allow them only in Microsoft products. This also applies to `.vsix` files downloaded from it.
- Do not use Microsoft's prebuilt VS Code Server binaries. We build the server from source.
