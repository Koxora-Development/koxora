import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import {
  applyWorkbook,
  assistantPlans,
  assistantScope,
} from '@koxora/editor-core';
import { createProject } from '@koxora/project';
import { AiReview, AiWorkspace } from './ai-workspace';
import { NavigationContext } from './navigation-context';

it('distinguishes namesakes in the local picker and review without sharing their IDs', () => {
  const now = '2026-06-05T00:00:00.000Z';
  let sequence = 0;
  const id = () =>
    `8ad850c1-942e-409c-a21b-0102${String(++sequence).padStart(8, '0')}`;
  const title = 'Library';
  let project = createProject(title, id, now);
  const documentId = project.documents[0].id;
  project = applyWorkbook(
    project,
    { type: 'newPage', documentId, title },
    id,
    now,
  );
  project = applyWorkbook(project, { type: 'newDocument', title }, id, now);
  const page = project.documents[0].pages[1];
  const scope = assistantScope([{ project, pages: [page.id] }]);
  const [plan] = assistantPlans(
    scope,
    [{ op: 'renamePage', page: 'p1', title: 'Loans' }],
    id,
    now,
  );
  const projectId = project.manifest.projectId;
  const other = id();
  const copy = id();
  const collision = [copy, '6' + copy.slice(1)];
  const markup = renderToStaticMarkup(
    <NavigationContext.Provider
      value={{
        projects: [
          { id: projectId, title },
          { id: other, title },
          { id: id(), title: 'Archive' },
          ...collision.map((id) => ({ id, title: 'Copy' })),
        ],
        busy: false,
        loadProject: async () => project,
        follow: () => {},
        assistant: {
          current: project,
          tools: [],
          settings: () => {},
          apply: () => false,
          saveCopy: async () => false,
          create: async () => false,
        },
      }}
    >
      <AiWorkspace
        locale="en"
        selection={[]}
        busy={false}
        onChange={() => {}}
      />
      <AiReview locale="en" plan={plan} busy={false} />
    </NavigationContext.Provider>,
  );
  expect(markup).toContain('>Archive</option>');
  for (const local of collision)
    expect(markup).toContain('Copy · ' + local + '</option>');
  expect(markup).toContain('Library · ' + other.slice(-8) + '</option>');
  expect(markup).toContain('Library · ' + projectId.slice(-8) + '</option>');
  for (const local of [projectId, documentId, page.id]) {
    const suffix = local.slice(-8);
    expect(markup).toContain('Library · ' + suffix + '</bdi>');
    expect(scope.payload).not.toContain(suffix);
    expect(plan.changes[0].details).not.toContain(suffix);
  }
  expect(JSON.parse(scope.payload).pages[0]).toMatchObject({
    page: 'p1',
    project: title,
    document: title,
    title,
  });
});
