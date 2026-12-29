// `--test-force-exit` kończy proces testów, zanim jego wyniki dotrą do procesu głównego: część testów znika
// z raportu, a kod wyjścia to nadal 0. Zapis blokujący temu zapobiega. Usuń ten plik, gdy Node naprawi błąd:
// https://github.com/nodejs/node/issues/64833
process.stdout._handle?.setBlocking?.(true);
