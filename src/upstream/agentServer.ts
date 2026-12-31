/**
 * Separate from `server.ts`: this module is imported, through a replacement, by `src/server/services.ts`, which would create a circular
 * dependency.
 */
export { createServer } from 'vs/server/node/remoteExtensionHostAgentServer.js';
