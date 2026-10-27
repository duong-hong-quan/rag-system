---
name: security-audit
description: >-
  Comprehensive security audit procedures for the RAG system, covering OWASP Top 10,
  authentication & session tokens, RBAC & tenant isolation, prompt injection & RAG guardrails,
  infrastructure & Docker security, API security, and dependency vulnerability scanning.
---

# Security Audit Skill

This skill defines the multi-domain security audit protocol for this enterprise RAG system.

## 1. Audit Scope & Vectors

1. **Authentication & Session Security**:
   - JWT validation, expiration, and secret strength.
   - HttpOnly / Secure / SameSite cookie flags for refresh tokens.
   - Token revocation and reuse detection (`refresh_tokens` table).
   - Password hashing (Argon2 / Bcrypt) and local credentials handling.

2. **Access Control & Tenant Isolation (Multi-Tenancy)**:
   - Mandatory `project_id` scoping across all queries, chunks, documents, and conversations.
   - RBAC matrix enforcement (`Admin`, `Developer`, `Reviewer`, `Member`).
   - IDOR prevention on document retrieval, ingestion jobs, and chat messages.

3. **RAG & LLM-Specific Vulnerabilities**:
   - Prompt injection / Jailbreak protections and Guardrail Tau (`RAGAPP_GUARDRAIL_TAU`).
   - Context poisoning / Indirect prompt injection via ingested files.
   - System prompt leaks and unauthorized tool/function calling.
   - Document access filtering (ensuring semantic search only yields authorized chunks by tag/role).

4. **API & Input Validation**:
   - File upload validation (MIME types, path traversal, decompression bombs).
   - SQL Injection (SQLAlchemy ORM + parameterized raw queries).
   - CORS policy (`RAGAPP_API_CORS_ORIGINS`).
   - Rate limiting and payload size limits (`client_max_body_size`).

5. **Infrastructure & Deployment Security**:
   - Nginx proxy headers, timeouts, and route isolation.
   - Docker container privilege separation (non-root execution).
   - WireGuard configuration & OpenProject sync network exposure.
   - Secrets management (`.env`, hardcoded API keys in code or git history).

6. **Dependencies & Supply Chain**:
   - Known CVEs in Python packages (`pip audit` / safety).
   - Known CVEs in Node.js packages (`npm audit`).

## 2. Audit Workflow

1. Scan codebase for hardcoded secrets, API keys, tokens, or default passwords.
2. Verify tenant isolation in database queries (`backend/src/ragapp/`).
3. Verify authentication, cookies, and RBAC middleware.
4. Verify document ingestion pipelines, file parsers, and MinIO storage operations.
5. Review Docker Compose, Nginx configurations, and CI/CD workflows.
6. Generate a comprehensive Security Audit Report highlighting Critical, High, Medium, and Low severity findings with remediation guidance.
