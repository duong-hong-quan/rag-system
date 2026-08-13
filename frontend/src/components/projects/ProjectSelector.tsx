"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { createProject } from "@/lib/api/projectApi";
import type { Project } from "@/types/api";

interface ProjectSelectorProps {
  projects: Project[];
  selectedProjectId: string | null;
  onSelect: (projectId: string) => void;
  onProjectCreated: (project: Project) => void;
}

export function ProjectSelector({
  projects,
  selectedProjectId,
  onSelect,
  onProjectCreated,
}: ProjectSelectorProps) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      const project = await createProject({ name: name.trim(), description: description || undefined });
      onProjectCreated(project);
      setName("");
      setDescription("");
      setCreating(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setSubmitting(false);
    }
  };

  if (creating) {
    return (
      <form onSubmit={handleCreate} className="space-y-2 rounded-md border border-black/10 p-3">
        <input
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Project name"
          className="w-full rounded-md border border-black/10 bg-surface px-3 py-2 text-sm
            text-fg-primary placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent-subtle"
        />
        <Textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Description (optional)"
          rows={2}
        />
        {error && <p className="text-xs text-danger">{error}</p>}
        <div className="flex gap-2">
          <Button type="submit" disabled={!name.trim() || submitting}>
            {submitting ? "Creating…" : "Create project"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Select
        value={selectedProjectId ?? ""}
        onChange={(event) => onSelect(event.target.value)}
        className="flex-1"
      >
        <option value="" disabled>
          {projects.length ? "Select a project…" : "No projects yet"}
        </option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </Select>
      <Button type="button" variant="secondary" onClick={() => setCreating(true)}>
        New project
      </Button>
    </div>
  );
}
