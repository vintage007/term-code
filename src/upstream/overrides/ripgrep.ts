/** Zastępuje `vs/base/node/ripgrep.ts` do czasu dodania wyszukiwania, żeby nie dołączać nieużywanego programu. */
export async function rgDiskPath(): Promise<string> {
	throw new Error('Wyszukiwanie nie jest jeszcze dostępne');
}
