# Node z .tools ma wersję z scripts/node.txt; wersja systemowa nie jest używana.
export PATH := $(CURDIR)/.tools/node/bin:$(CURDIR)/node_modules/.bin:$(PATH)
ARGS ?= .
VERSION := $(or $(shell ./scripts/version.sh),$(error Nie udało się ustalić wersji programu))
IMAGE := term-code:$(VERSION)
PROTO := prototypes/tui
V ?= own
GITLEAKS := docker.io/zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f

.PHONY: setup build run check format-check lint types test audit secrets format package test-package image test-image audit-image version prototypes prototype prototypes-bench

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
	node --test --test-force-exit --import ./scripts/flush-test-output.mjs 'out/test/{unit,server,e2e}/**/*.test.mjs'

audit: ## Znane podatności w zależnościach
	npm audit

secrets: ## Szuka sekretów w całej historii Git; wymaga Dockera
	docker run --rm --network none --volume "$(CURDIR):/repo:ro" $(GITLEAKS) git --redact --verbose /repo

package: build ## Składa samodzielne paczki dla wszystkich platform do dist/
	node scripts/package.mjs

test-package: ## Sprawdza paczki z dist/ w czystych systemach; na Linuksie wymaga Dockera
	./scripts/test-package.sh

image: ## Buduje obraz Docker z paczek z dist/; dla obu architektur: PLATFORMS=linux/amd64,linux/arm64
	docker buildx build --load $(if $(PLATFORMS),--platform $(PLATFORMS)) --tag $(IMAGE) .

test-image: ## Sprawdza obraz: działanie, pliki użytkownika, zatrzymanie
	./scripts/test-image.sh $(IMAGE)

audit-image: ## Znane podatności w obrazie, dla których jest poprawka
	./scripts/audit-image.sh $(IMAGE)

format:
	prettier --write --log-level warn 'src/**/*.ts' 'test/**/*.ts' '*.mjs' 'scripts/*.mjs'

version: ## Wypisuje wersję programu
	@echo $(VERSION)

prototypes: ## Buduje prototypy TUI
	cd $(PROTO) && npm ci --silent --no-audit --no-fund && node build.mjs

prototype: ## Uruchamia prototyp: make prototype V=own|ink|tk
	@cd $(PROTO) && node out/$(V).mjs out/projekt/src/textModel.ts out/projekt/src/znaki.ts

prototypes-bench: ## Mierzy prototypy w emulowanym terminalu
	cd $(PROTO) && node bench.mjs && node bench-robust.mjs && node bench-long.mjs && node bench-keys.mjs
