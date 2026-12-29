# Node z .tools ma wersję przypiętą przez VS Code; wersja systemowa nie jest używana.
export PATH := $(CURDIR)/.tools/node/bin:$(PATH)

.PHONY: setup

setup: ## Pobiera submoduł VS Code i Node
	git submodule update --init --depth 1
	./scripts/install-node.sh
