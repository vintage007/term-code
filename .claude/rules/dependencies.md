# Dependencies and versions

- Use the latest **stable** versions of libraries and tools. No alpha, beta, RC or nightly.
- **Exception: what we share with VS Code.** Node, TypeScript and shared libraries (such as `node-pty`, `@xterm/*`, `vscode-textmate`) have the version from the pinned VS Code release, even if it is a beta. Node follows `lib/vscode/.nvmrc`. Do not bump them separately.
- Do not give versions from memory. Check before adding, for example `npm view <package> version time.modified license` or the project's releases page.
- "Latest" does not mean "floating": record the exact version and commit the lock file. In CI, install only from the lock file.
- A new dependency needs a justification. First what VS Code has, then modules built into Node, then current dependencies. Check maintenance, vulnerabilities and license compatibility with MIT.
- Package install scripts are disabled by default; allow only the necessary ones, such as native modules.
- A native module must work on every supported platform and in the container. Check this before adding it.
- Do updates in separate commits, major versions one at a time and after reading the changelog. Then run the full tests and `make audit`.
- If the latest version cannot be used, say so and record the reason next to the pinned version.
