# Node z .tools ma wersję przypiętą przez VS Code; wersja systemowa nie jest używana.
export PATH := $(CURDIR)/.tools/node/bin:$(CURDIR)/node_modules/.bin:$(PATH)
ARGS ?= .
PROTO := prototypes/tui
V ?= own

.PHONY: setup build run check format-check lint types test audit format prototypes prototype prototypes-bench

setup: ## Pobiera submoduł VS Code, Node i zależności
	git submodule update --init --depth 1
	./scripts/install-node.sh
	npm ci --no-audit --no-fund

build: ## Buduje program do out/
	node build.mjs

run: build ## Buduje i uruchamia: make run ARGS=ścieżka
	@node out/cli.mjs $(ARGS)

check: ## Format, lint, typy i testy, równolegle
	$(MAKE) --no-print-directory -j4 format-check lint types test

format-check:
	prettier --check --log-level warn 'src/**/*.ts' 'test/**/*.ts' '*.mjs' 'scripts/*.mjs'

lint: ## Analiza statyczna i granice architektury
	eslint .

types:
	node scripts/typecheck.mjs

test: build ## Testy jednostkowe, serwera i całego programu w emulowanym terminalu
	node --test --test-force-exit --import ./scripts/flush-test-output.mjs 'out/test/**/*.test.mjs'

audit: ## Znane podatności w zależnościach
	npm audit

format:
	prettier --write --log-level warn 'src/**/*.ts' 'test/**/*.ts' '*.mjs' 'scripts/*.mjs'

prototypes: ## Buduje prototypy TUI
	cd $(PROTO) && npm ci --silent --no-audit --no-fund && node build.mjs

prototype: ## Uruchamia prototyp: make prototype V=own|ink|tk
	@cd $(PROTO) && node out/$(V).mjs out/projekt/src/textModel.ts out/projekt/src/znaki.ts

prototypes-bench: ## Mierzy prototypy w emulowanym terminalu
	cd $(PROTO) && node bench.mjs && node bench-robust.mjs && node bench-long.mjs && node bench-keys.mjs
