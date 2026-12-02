.PHONY: help install dev dev-api dev-web dev-ml build lint test db-up db-down db-migrate db-seed clean

help:
	@echo "ModelForge — common commands"
	@echo "  install      Install all JS workspace deps and Python deps"
	@echo "  dev          Run api + ml + web together"
	@echo "  dev-api      Run NestJS backend (watch mode)"
	@echo "  dev-web      Run Next.js frontend"
	@echo "  dev-ml       Run Python ML service (uvicorn)"
	@echo "  build        Build all workspaces"
	@echo "  lint         Lint all workspaces"
	@echo "  test         Run test suites"
	@echo "  db-up        Start infrastructure (postgres, redis, minio)"
	@echo "  db-down      Stop infrastructure"
	@echo "  db-migrate   Run Prisma migrations"
	@echo "  db-seed      Seed the database"

install:
	npm install
	cd apps/ml && pip install -r requirements.txt

dev:
	npm run dev

dev-api:
	npm run dev:api

dev-web:
	npm run dev:web

dev-ml:
	cd apps/ml && python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

build:
	npm run build

lint:
	npm run lint

test:
	npm run test

db-up:
	docker compose up -d postgres redis minio minio-init

db-down:
	docker compose rm -sf postgres redis minio minio-init

db-migrate:
	npm run db:migrate

db-seed:
	npm run db:seed

clean:
	rm -rf apps/api/dist apps/web/.next apps/web/out apps/ml/artifacts var
