/** Osobno od `server.ts`: ten moduł importuje przez podmianę `src/server/services.ts`, co dałoby zależność cykliczną. */
export { createServer } from 'vs/server/node/remoteExtensionHostAgentServer.js';
