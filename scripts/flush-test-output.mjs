// `--test-force-exit` ends a test process before its results reach the main process: some tests disappear
// from the report while the exit code is still 0. A blocking write prevents this. Remove this file when Node fixes the bug:
// https://github.com/nodejs/node/issues/64833
process.stdout._handle?.setBlocking?.(true);
