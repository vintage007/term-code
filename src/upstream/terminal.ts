/** The server part of the terminal. */
export { Emitter, type Event } from 'vs/base/common/event.js';
export { DisposableStore } from 'vs/base/common/lifecycle.js';
export { OS, isMacintosh } from 'vs/base/common/platform.js';
export { sanitizeProcessEnvironment } from 'vs/base/common/processes.js';
export { getSystemShell } from 'vs/base/node/shell.js';
export type { IServerChannel } from 'vs/base/parts/ipc/common/ipc.js';
export type { ILogService } from 'vs/platform/log/common/log.js';
export type { IProductService } from 'vs/platform/product/common/productService.js';
export { ProcessPropertyType, type ITerminalProcessOptions } from 'vs/platform/terminal/common/terminal.js';
export { TerminalDataBufferer } from 'vs/platform/terminal/common/terminalDataBuffering.js';
export { TerminalProcess } from 'vs/platform/terminal/node/terminalProcess.js';
