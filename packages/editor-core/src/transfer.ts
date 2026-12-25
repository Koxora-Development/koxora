import {
  createProject,
  synchronizeIndexes,
  validateProject,
  type Project,
} from '@koxora/project';
import { activePageId, selectPage } from './project-view';
import { conflict, copyResources, redirectLinks } from './transfer-tools';
export type ProjectTransfer =
  | { kind: 'page'; id: string; documentId: string; index?: number }
  | { kind: 'document'; id: string; index?: number };

export function transferToProject(
  original: Project,
  target: Project,
  command: ProjectTransfer,
  blank: { page: string; document: string },
  makeId: () => string,
  now: string,
): { source: Project; destination: Project; pageId: string } {
  const from = original.manifest.projectId;
  const to = target.manifest.projectId;
  if (from === to) conflict();
  const source = structuredClone(original);
  const destination = structuredClone(target);
  const doc = source.documents.find((d) =>
    command.kind === 'document'
      ? d.id === command.id
      : d.pages.some((p) => p.id === command.id),
  );
  if (!doc) conflict();
  const pages =
    command.kind === 'document'
      ? doc.pages
      : doc.pages.filter((p) => p.id === command.id);
  const owner =
    command.kind === 'document'
      ? doc
      : destination.documents.find((d) => d.id === command.documentId);
  if (!owner) conflict();
  const moved = new Set(pages.map((p) => p.id));
  const targets = new Set(pages.flatMap((p) => p.nodes.map((n) => n.id)));
  const selection = activePageId(source);
  if (destination.documents.some((d) => d.pages.some((p) => moved.has(p.id))))
    conflict();
  redirectLinks(source, from, to, moved);
  redirectLinks(destination, from, to, moved);

  // Action ownership may have survived an earlier move between documents.
  for (const item of source.documents) {
    const stays = (effect: { targetId: string }) =>
      !targets.has(effect.targetId);
    for (const action of item.actions) {
      if (
        action.operation === 'expand' &&
        typeof action.parameters.nodeId === 'string' &&
        targets.has(action.parameters.nodeId) !== targets.has(action.targetId)
      )
        conflict();
    }
    if (item === owner) {
      if (item.actions.some(stays) || item.animations.some(stays)) conflict();
      continue;
    }
    owner.actions.push(...item.actions.filter((a) => !stays(a)));
    owner.animations.push(...item.animations.filter((a) => !stays(a)));
    item.actions = item.actions.filter(stays);
    item.animations = item.animations.filter(stays);
  }
  const length =
    command.kind === 'document'
      ? destination.documents.length
      : owner.pages.length;
  const index = command.index ?? length;
  if (!Number.isSafeInteger(index) || index < 0 || index > length) conflict();
  if (command.kind === 'document') destination.documents.splice(index, 0, doc);
  else owner.pages.splice(index, 0, ...pages);
  copyResources(source, destination, pages, owner, command.kind === 'document');
  function emptyDocument() {
    const empty = createProject(blank.page, makeId, now).documents[0];
    empty.title = blank.document;
    empty.locale = doc!.locale;
    return empty;
  }
  if (command.kind === 'document') {
    source.documents = source.documents.filter((d) => d !== doc);
    if (!source.documents.length) source.documents.push(emptyDocument());
  } else {
    doc.pages = doc.pages.filter((p) => !moved.has(p.id));
    if (!doc.pages.length) doc.pages = emptyDocument().pages;
  }
  destination.manifest.requiredFeatures = [
    ...new Set([
      ...destination.manifest.requiredFeatures,
      ...source.manifest.requiredFeatures,
    ]),
  ];
  for (const project of [source, destination])
    project.manifest.updatedAt = new Date(
      Math.max(Date.parse(now), Date.parse(project.manifest.updatedAt)),
    ).toISOString();
  const first = command.kind === 'page' ? doc : source.documents[0];
  const remaining = synchronizeIndexes(
    moved.has(selection)
      ? selectPage(source, first.id, first.pages[0].id)
      : source,
  );
  const pageId = moved.has(selection) ? selection : pages[0].id;
  const received = synchronizeIndexes(
    selectPage(destination, owner.id, pageId),
  );
  const required = new Set(target.manifest.requiredFeatures);
  try {
    validateProject(remaining);
    validateProject(received, undefined, required);
    received.manifest.requiredFeatures = [...required];
  } catch {
    conflict();
  }
  return { source: remaining, destination: received, pageId };
}
