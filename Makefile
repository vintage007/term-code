# Node z .tools ma wersję przypiętą przez VS Code; wersja systemowa nie jest używana.
export PATH := $(CURDIR)/.tools/node/bin:$(CURDIR)/node_modules/.bin:$(PATH)
ARGS ?= .

.PHONY: setup build run check format-check lint types test audit format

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
	node --test --test-force-exit 'out/test/**/*.test.mjs'

audit: ## Znane podatności w zależnościach
	npm audit

format:
	prettier --write --log-level warn 'src/**/*.ts' 'test/**/*.ts' '*.mjs' 'scripts/*.mjs'
