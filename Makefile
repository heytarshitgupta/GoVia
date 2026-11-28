.PHONY: help install install-backend install-frontend migrate seed reset test build dev backend frontend smoke

help:
	@echo "GoVia local targets"
	@echo "  make install           Install backend and frontend dependencies"
	@echo "  make migrate           Apply database migrations"
	@echo "  make seed              Insert idempotent demonstration data"
	@echo "  make reset             Remove demonstration data and reseed"
	@echo "  make test              Run the backend integration suite"
	@echo "  make build             Build the frontend for production"
	@echo "  make backend           Start the API with node --watch"
	@echo "  make frontend          Start the Vite dev server"
	@echo "  make smoke             Run the end-to-end HTTP smoke test"

install: install-backend install-frontend

install-backend:
	cd backend && npm install

install-frontend:
	cd frontend && npm install

migrate:
	cd backend && npm run migrate

seed:
	cd backend && npm run seed

reset:
	cd backend && npm run reset:demo && npm run seed

test:
	cd backend && npm test

build:
	cd frontend && npm run build

backend:
	cd backend && npm run dev

frontend:
	cd frontend && npm run dev

smoke:
	./scripts/smoke-test.sh
