import { measure } from './bench.mjs';

process.stdout.write(JSON.stringify(await measure(process.argv[2], JSON.parse(process.argv[3]))), () => process.exit(0));
