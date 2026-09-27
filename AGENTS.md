# Antigravity Agent Directives & Repository Rules

## 🚨 MANDATORY RULE: PRE-PUSH QUALITY VERIFICATION

> **CRITICAL DIRECTIVE**: Under NO circumstances may the AI agent execute `git push` without first running and passing 100% of the project's quality checks. A "blind push" or pushing code with unverified linters/tests is strictly forbidden.

### 1. Verification Protocol Before Every Git Push

Before any `git push origin <branch>`:
The agent **MUST** run the verification suite and confirm that **ALL** checks exit with status code `0`.

You can run the unified check script from the repository root:
```bash
./scripts/verify-all.sh
```

Or execute the checks for the modified domains:

#### A. Backend Checks (if any file in `backend/` was modified)
1. **Ruff Linter & Import Sorter**:
   ```bash
   cd backend && ./.venv/bin/ruff check src tests
   ```
   *Requirement*: `All checks passed!` (0 errors). Never leave un-sorted or un-formatted imports (Ruff `I001`).
2. **Mypy Static Type Checker**:
   ```bash
   cd backend && ./.venv/bin/mypy src
   ```
   *Requirement*: `Success: no issues found` (0 errors).
3. **Pytest Unit Test Suite**:
   ```bash
   cd backend && ./.venv/bin/pytest tests/unit/
   ```
   *Requirement*: 100% tests passed.

#### B. Frontend Checks (if any file in `frontend/` was modified)
1. **ESLint**:
   ```bash
   cd frontend && npm run lint
   ```
   *Requirement*: `0 errors` (No syntax, hook, or formatting errors).
2. **TypeScript Typecheck**:
   ```bash
   cd frontend && npm run typecheck
   ```
   *Requirement*: Exit code `0` (0 type errors).
3. **Next.js Production Build**:
   ```bash
   cd frontend && npm run build
   ```
   *Requirement*: All routes prerender and compile successfully without build errors.

---

### 2. Failure Recovery Protocol

If ANY check fails:
1. **STOP**: Do NOT execute `git commit` or `git push`.
2. **ANALYZE & FIX**: Inspect the failure output, identify the root cause, and apply the necessary fixes.
3. **RE-VERIFY**: Re-run the failed check and the full suite until all steps report success.
4. **PROCEED**: Only once all tests and linters pass cleanly, proceed to stage, commit, and push.

---

### 3. General Codebase Guidelines
- **Comments & Prompts**: 100% English for code comments, docstrings, and LLM system prompts.
- **Tenant Isolation**: All database queries and RAG operations must enforce `project_id`.
- **UI Consistency**: Use Material Design 3 design tokens (`bg-surface-container-lowest`, `border-outline-variant/30`, `rounded-xl`, `font-headline-sm`, `material-symbols-outlined`).
