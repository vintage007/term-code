# Node in .tools has the version from scripts/node.txt; the system version is not used.
export PATH := $(CURDIR)/.tools/node/bin:$(CURDIR)/node_modules/.bin:$(PATH)
# `make` 3.81 from macOS runs simple commands without a shell and looks for them in the PATH it was started with, not in the one above.
# It always uses the shell when SHELL is not just a path to one.
SHELL := /usr/bin/env sh
ARGS ?= .
VERSION := $(or $(shell ./scripts/version.sh),$(error Could not determine the program version))
IMAGE := term-code:$(VERSION)
SOAK_IMAGE ?= $(IMAGE)
PROTO := prototypes/tui
V ?= own
GITLEAKS := docker.io/zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f

.PHONY: setup build run check format-check lint types test audit secrets format package test-package image test-image audit-image soak soak-stop version prototypes prototype prototypes-bench

setup: ## Downloads the VS Code submodule, Node and dependencies
	git submodule update --init --depth 1
	./scripts/install-node.sh
	npm ci --no-audit --no-fund

build: ## Builds the program into out/
	node build.mjs

run: build ## Builds and runs: make run ARGS=path
	@node out/cli.mjs $(ARGS)

check: ## Formatting, lint, types and tests, in parallel
	$(MAKE) --no-print-directory -j4 format-check lint types test

format-check:
	prettier --check --log-level warn 'src/**/*.ts' 'test/**/*.ts' '*.mjs' 'scripts/*.mjs'

lint: ## Static analysis and architecture boundaries
	eslint .

types:
	node scripts/typecheck.mjs

test: build ## Unit, server and whole-program tests in an emulated terminal
	node --test --test-force-exit --import ./scripts/flush-test-output.mjs 'out/test/{unit,server,e2e}/**/*.test.mjs'

audit: ## Known vulnerabilities in dependencies
	npm audit

secrets: ## Scans the whole Git history for secrets; requires Docker
	docker run --rm --network none --volume "$(CURDIR):/repo:ro" $(GITLEAKS) git --redact --verbose /repo

package: build ## Builds standalone packages for all platforms in dist/
	node scripts/package.mjs

test-package: ## Tests the packages from dist/ on clean systems; on Linux requires Docker
	./scripts/test-package.sh

image: ## Builds the Docker image from the packages in dist/; for both architectures: PLATFORMS=linux/amd64,linux/arm64
	docker buildx build --load $(if $(PLATFORMS),--platform $(PLATFORMS)) --tag $(IMAGE) .

test-image: ## Tests the image: basic features, user files, stopping
	./scripts/test-image.sh $(IMAGE)

audit-image: ## Known vulnerabilities in the image that have a fix
	./scripts/audit-image.sh $(IMAGE)

soak: ## Soak test of an image, in the background until soak-stop: make soak SOAK_IMAGE=ghcr.io/vintage007/term-code:0.2.0-rc1
	mkdir -p logs
	TERM_CODE_IMAGE=$(SOAK_IMAGE) TZ=$${TZ:-$$(readlink /etc/localtime | sed 's|.*/zoneinfo/||')} docker compose --file test/soak/compose.yaml up --build --detach

soak-stop: ## Stops the soak test; the results stay in logs/
	TERM_CODE_IMAGE=$(SOAK_IMAGE) docker compose --file test/soak/compose.yaml down --volumes

format:
	prettier --write --log-level warn 'src/**/*.ts' 'test/**/*.ts' '*.mjs' 'scripts/*.mjs'

version: ## Prints the program version
	@echo $(VERSION)

prototypes: ## Builds the TUI prototypes
	cd $(PROTO) && npm ci --silent --no-audit --no-fund && node build.mjs

prototype: ## Runs a prototype: make prototype V=own|ink|tk
	@cd $(PROTO) && node out/$(V).mjs out/projekt/src/textModel.ts out/projekt/src/znaki.ts

prototypes-bench: ## Measures the prototypes in an emulated terminal
	cd $(PROTO) && node bench.mjs && node bench-robust.mjs && node bench-long.mjs && node bench-keys.mjs
