# History of the soak tests

One file for every long [soak test](../soak-test.md): what was tested, what it found, what caused it and what we learned. The raw results stay on the computer where the test ran, in `logs/`, because they are large and contain everything that was typed.

| Start | Program | Time | Actions | Failed | Crashes | Client / server memory | Found in term-code |
|---|---|---|---|---|---|---|---|
| [2026-12-31](2026-12-31.md) | 0.1.0 with logs (#21), Linux arm64 | 13 h | 16714 | 17 | 0 | 234–279 / 88–110 MB | 12 problems, 2 of which end the editor |
| [2027-01-01](2027-01-01.md) | 0.2.0-rc1, Linux arm64 | 2 h | 4232 | 0 | 0 | 257–266 / 92–96 MB | 1 problem, a needless message |
| [2027-01-02](2027-01-02.md) | 0.2.0-rc4, Linux arm64 | 10 h | 14685 | 0 | 0 | 243–280 / 90–96 MB | nothing |

Crashes are only those during the test itself. Memory is the lowest and the highest hourly average.
