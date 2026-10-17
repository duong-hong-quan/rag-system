#!/usr/bin/env bash
# ==============================================================================
# verify-all.sh: High-performance pre-push verification script for RAG System.
# Supports smart change detection (--all, --backend, --frontend or auto-detect).
# Must pass 100% before committing or pushing code.
# ==============================================================================
set -euo pipefail

START_TIME=$(date +%s)
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="${REPO_ROOT}/backend"
FRONTEND_DIR="${REPO_ROOT}/frontend"

echo "=================================================="
echo " 🔍 RUNNING PRE-PUSH QUALITY CHECKS"
echo "=================================================="

# Parse command line flags
CHECK_BACKEND=0
CHECK_FRONTEND=0
FORCE_ALL=0

while [[ $# -gt 0 ]]; do
    case "$1" in
        -a|--all)
            FORCE_ALL=1
            shift
            ;;
        -b|--backend)
            CHECK_BACKEND=1
            shift
            ;;
        -f|--frontend)
            CHECK_FRONTEND=1
            shift
            ;;
        *)
            echo "Unknown option: $1"
            echo "Usage: ./scripts/verify-all.sh [--all|-a] [--backend|-b] [--frontend|-f]"
            exit 1
            ;;
    esac
done

if [ "${FORCE_ALL}" -eq 1 ]; then
    CHECK_BACKEND=1
    CHECK_FRONTEND=1
elif [ "${CHECK_BACKEND}" -eq 0 ] && [ "${CHECK_FRONTEND}" -eq 0 ]; then
    # Smart Change Detection based on Git status and unpushed diffs
    echo "⚡ Detecting changed files across repository..."
    CHANGED_FILES=""
    if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
        # 1. Staged and unstaged working tree changes
        CHANGED_FILES="$(git status --porcelain 2>/dev/null | awk '{print $NF}' || true)"

        # 2. Unpushed commits compared to upstream/origin
        UPSTREAM=$(git rev-parse --abbrev-ref --symbolic-full-name @{u} 2>/dev/null || echo "origin/main")
        if git rev-parse --verify "${UPSTREAM}" >/dev/null 2>&1; then
            UNPUSHED="$(git diff --name-only "${UPSTREAM}"...HEAD 2>/dev/null || true)"
            CHANGED_FILES="${CHANGED_FILES}"$'\n'"${UNPUSHED}"
        elif git rev-parse --verify HEAD~1 >/dev/null 2>&1; then
            LAST_COMMIT="$(git diff --name-only HEAD~1..HEAD 2>/dev/null || true)"
            CHANGED_FILES="${CHANGED_FILES}"$'\n'"${LAST_COMMIT}"
        fi
    fi

    # Clean up blank lines
    CLEAN_CHANGES=$(echo "${CHANGED_FILES}" | sed '/^$/d' | sort -u || true)

    if [ -z "${CLEAN_CHANGES}" ]; then
        echo "ℹ️  No unpushed or uncommitted changes detected. Running full verification suite..."
        CHECK_BACKEND=1
        CHECK_FRONTEND=1
    else
        if echo "${CLEAN_CHANGES}" | grep -q "^backend/"; then
            CHECK_BACKEND=1
        fi
        if echo "${CLEAN_CHANGES}" | grep -q "^frontend/"; then
            CHECK_FRONTEND=1
        fi
        # If root configs/scripts changed, verify both
        if echo "${CLEAN_CHANGES}" | grep -q -E "^(\.github|scripts|infra|pyproject\.toml)/"; then
            CHECK_BACKEND=1
            CHECK_FRONTEND=1
        fi

        if [ "${CHECK_BACKEND}" -eq 0 ] && [ "${CHECK_FRONTEND}" -eq 0 ]; then
            echo "ℹ️  Only non-code files modified (e.g. docs, markdown). All checks passed!"
            echo "=================================================="
            exit 0
        fi
    fi
fi

FAILED=0

# ------------------------------------------------------------------------------
# 1. Backend Verification
# ------------------------------------------------------------------------------
if [ "${CHECK_BACKEND}" -eq 1 ]; then
    echo ""
    echo "👉 [1/2] Checking Backend (Ruff, Mypy, Pytest)..."

    if [ -d "${BACKEND_DIR}/.venv" ]; then
        RUFF_BIN="${BACKEND_DIR}/.venv/bin/ruff"
        MYPY_BIN="${BACKEND_DIR}/.venv/bin/mypy"
        PYTEST_BIN="${BACKEND_DIR}/.venv/bin/pytest"
        ALEMBIC_BIN="${BACKEND_DIR}/.venv/bin/alembic"
    else
        RUFF_BIN="ruff"
        MYPY_BIN="mypy"
        PYTEST_BIN="pytest"
        ALEMBIC_BIN="alembic"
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

    echo "  - Running Alembic migration check (dry-run static SQL)..."
    if ! "${ALEMBIC_BIN}" upgrade head --sql >/dev/null 2>&1; then
        echo "❌ Alembic migration dry-run check failed! Please verify migration scripts."
        FAILED=1
    else
        echo "  ✓ Alembic migration dry-run passed."
    fi

    echo "  - Running Pytest unit tests..."
    if ! "${PYTEST_BIN}" tests/unit/; then
        echo "❌ Pytest unit tests failed!"
        FAILED=1
    else
        echo "  ✓ Pytest passed."
    fi
else
    echo "⏩ [1/2] Skipping Backend checks (no backend changes detected)."
fi

# ------------------------------------------------------------------------------
# 2. Frontend Verification
# ------------------------------------------------------------------------------
if [ "${CHECK_FRONTEND}" -eq 1 ]; then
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
else
    echo "⏩ [2/2] Skipping Frontend checks (no frontend changes detected)."
fi

# ------------------------------------------------------------------------------
# Result Summary
# ------------------------------------------------------------------------------
END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))

echo ""
echo "=================================================="
if [ "${FAILED}" -ne 0 ]; then
    echo " ❌ PRE-PUSH CHECKS FAILED! DO NOT PUSH CODE."
    echo " ⏱️ Time elapsed: ${DURATION}s"
    echo "=================================================="
    exit 1
else
    echo " ✅ ALL QUALITY CHECKS PASSED! READY TO PUSH."
    echo " ⏱️ Completed in ${DURATION}s"
    echo "=================================================="
    exit 0
fi
