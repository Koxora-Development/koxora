import { ProjectError, validateProject, type Project } from '@koxora/project';
import { rebaseSelfProjectLinks } from './links';
/** Snapshot the complete project while keeping IDs scoped to its workbook. */
export function copyTemplateProject(
  project: Project,
  makeId: () => string,
  now: string,
): Project {
  const { projectId: sourceId } = project.manifest;
  const projectId = makeId();
  if (projectId === sourceId)
    throw new ProjectError('invalid', '$.manifest.projectId', 'duplicateId');

  const copy = structuredClone(project);
  copy.manifest.projectId = projectId;
  copy.manifest.createdAt = now;
  copy.manifest.updatedAt = now;
  rebaseSelfProjectLinks(copy, sourceId);
  validateProject(copy);
  return copy;
}
