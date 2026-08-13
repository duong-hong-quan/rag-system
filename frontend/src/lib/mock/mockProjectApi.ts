/**
 * Canned projects + per-project document history so the project UI can be
 * built/tested without a live backend — mirrors mockQueryApi's role for chat.
 * mockIngestApi and mockDocumentApi register/read through the functions
 * here rather than each other's internals, keeping one source of truth for
 * mock project/document/version state.
 */

import type { DocumentSummary, DocumentVersion, Project, ProjectCreateRequest } from "@/types/api";

const PROJECTS: Project[] = [];
const DOCUMENTS: Record<string, DocumentSummary[]> = {};
const VERSIONS: Record<string, DocumentVersion[]> = {}; // keyed by document_id

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mockCreateProject(request: ProjectCreateRequest): Promise<Project> {
  await delay(200);
  if (PROJECTS.some((p) => p.name === request.name)) {
    throw new Error(`Project '${request.name}' already exists`);
  }
  const project: Project = {
    id: crypto.randomUUID(),
    name: request.name,
    description: request.description ?? null,
    created_at: new Date().toISOString(),
  };
  PROJECTS.unshift(project);
  DOCUMENTS[project.id] = [];
  return project;
}

export async function mockListProjects(): Promise<Project[]> {
  await delay(150);
  return PROJECTS;
}

export async function mockListProjectDocuments(projectId: string): Promise<DocumentSummary[]> {
  await delay(150);
  return DOCUMENTS[projectId] ?? [];
}

export async function mockListDocumentVersions(documentId: string): Promise<DocumentVersion[]> {
  await delay(150);
  return VERSIONS[documentId] ?? [];
}

export function _mockRegisterDocument(projectId: string, summary: DocumentSummary): void {
  const existing = DOCUMENTS[projectId] ?? (DOCUMENTS[projectId] = []);
  const index = existing.findIndex((d) => d.id === summary.id);
  if (index >= 0) existing[index] = summary;
  else existing.unshift(summary);
}

export function _mockRegisterVersion(documentId: string, version: DocumentVersion): void {
  const existing = VERSIONS[documentId] ?? (VERSIONS[documentId] = []);
  existing.unshift(version);
}

export function _mockGetVersion(documentId: string, versionId: string): DocumentVersion | null {
  return (VERSIONS[documentId] ?? []).find((v) => v.id === versionId) ?? null;
}
