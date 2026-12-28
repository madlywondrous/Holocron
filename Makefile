 # Holocron Makefile

.DEFAULT_GOAL := help

NPM ?= npm
NPX ?= npx
PORT ?= 3000
BACKEND_PORT ?= 8000
PYTHON ?= $(shell command -v /opt/homebrew/bin/python3.12 2>/dev/null || command -v python3 2>/dev/null || echo python3)

.PHONY: help install backend-install ci-install dev dev-frontend desktop backend build start lint typecheck check clean clean-all rebuild

help: ## Show available Make targets
	@echo "Holocron — Available Make Targets:"
	@echo ""
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_-]+:.*## / {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Install Node.js frontend dependencies
	$(NPM) install

backend-install: ## Create Python virtualenv (.venv) and install optional FastAPI/Uvicorn packages
	$(PYTHON) -m venv .venv
	.venv/bin/pip install -r backend/requirements.txt

ci-install: ## Clean install frontend dependencies from package-lock.json
	$(NPM) ci

dev: ## Start both the Python backend (:8000) and Next.js dev server (:3000)
	HOLOCRON_BACKEND_PORT=$(BACKEND_PORT) $(NPM) run dev -- --port $(PORT)

dev-frontend: ## Start only the Next.js development server (browser/standalone mode)
	$(NPM) run dev:next -- --port $(PORT)

desktop: ## Launch Holocron as a native Tauri v2 desktop window
	$(NPM) run desktop

backend: ## Start only the Python backend server on BACKEND_PORT (default 8000)
	HOLOCRON_BACKEND_PORT=$(BACKEND_PORT) $(PYTHON) backend/main.py

build: ## Build the production Next.js application
	$(NPM) run build

start: ## Start the production Next.js server (runs prestart check automatically)
	$(NPM) run start -- --port $(PORT)

lint: ## Run ESLint across the codebase
	$(NPM) run lint

typecheck: ## Run TypeScript compiler typechecking without emitting files
	$(NPX) tsc --noEmit

check: lint typecheck ## Run both ESLint and TypeScript typechecking

clean: ## Remove build artifacts (.next, Python cache, TypeScript build cache)
	rm -rf .next out tsconfig.tsbuildinfo backend/__pycache__

clean-all: clean ## Remove build artifacts, node_modules, and .venv
	rm -rf node_modules .venv

rebuild: clean build ## Clean build artifacts and create a fresh production build
