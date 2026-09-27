#!/usr/bin/env bash
# ==============================================================================
# verify-all.sh: Comprehensive quality check script for RAG System.
# Must pass 100% before committing or pushing code.
# ==============================================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="${REPO_ROOT}/backend"
FRONTEND_DIR="${REPO_ROOT}/frontend"

echo "=================================================="
echo " 🔍 RUNNING PRE-PUSH QUALITY CHECKS"
echo "=================================================="

FAILED=0

# ------------------------------------------------------------------------------
# 1. Backend Verification
# ------------------------------------------------------------------------------
echo ""
echo "👉 [1/2] Checking Backend (Ruff, Mypy, Pytest)..."

if [ -d "${BACKEND_DIR}/.venv" ]; then
    PYTHON_BIN="${BACKEND_DIR}/.venv/bin/python"
    RUFF_BIN="${BACKEND_DIR}/.venv/bin/ruff"
    MYPY_BIN="${BACKEND_DIR}/.venv/bin/mypy"
    PYTEST_BIN="${BACKEND_DIR}/.venv/bin/pytest"
else
    PYTHON_BIN="python3"
    RUFF_BIN="ruff"
    MYPY_BIN="mypy"
    PYTEST_BIN="pytest"
fi

cd "${BACKEND_DIR}"

echo "  - Running Ruff linter (src tests)..."
if ! "${RUFF_BIN}" check src tests; then
    echo "❌ Ruff lint failed! Please fix formatting/imports."
    FAILED=1
else
    echo "  ✓ Ruff passed."
fi

echo "  - Running Mypy type checker (src)..."
if ! "${MYPY_BIN}" src; then
    echo "❌ Mypy type check failed!"
    FAILED=1
else
    echo "  ✓ Mypy passed."
fi

echo "  - Running Pytest unit tests..."
if ! "${PYTEST_BIN}" tests/unit/; then
    echo "❌ Pytest unit tests failed!"
    FAILED=1
else
    echo "  ✓ Pytest passed."
fi

# ------------------------------------------------------------------------------
# 2. Frontend Verification
# ------------------------------------------------------------------------------
echo ""
echo "👉 [2/2] Checking Frontend (ESLint, TypeScript, Build)..."
cd "${FRONTEND_DIR}"

echo "  - Running ESLint..."
if ! npm run lint; then
    echo "❌ ESLint check failed!"
    FAILED=1
else
    echo "  ✓ ESLint passed."
fi

echo "  - Running TypeScript typecheck..."
if ! npm run typecheck; then
    echo "❌ TypeScript typecheck failed!"
    FAILED=1
else
    echo "  ✓ TypeScript passed."
fi

echo "  - Running Next.js production build..."
if ! npm run build; then
    echo "❌ Next.js build failed!"
    FAILED=1
else
    echo "  ✓ Next.js build passed."
fi

# ------------------------------------------------------------------------------
# Result Summary
# ------------------------------------------------------------------------------
echo ""
echo "=================================================="
if [ "${FAILED}" -ne 0 ]; then
    echo " ❌ PRE-PUSH CHECKS FAILED! DO NOT PUSH CODE."
    echo "=================================================="
    exit 1
else
    echo " ✅ ALL QUALITY CHECKS PASSED! READY TO PUSH."
    echo "=================================================="
    exit 0
fi
