(() => {
  // The staging script substitutes these literals in the disposable frontend.
  // prettier-ignore
  const config = {
    origin: "REHEARSAL_ORIGIN",
    fromVersion: "REHEARSAL_VERSION_A",
    toVersion: "REHEARSAL_VERSION_B",
  };
  const projectName = 'Project retained across a signed update';
  const installError = 'Could not install the update. Please try again.';
  const saveError =
    'Could not save your open project. Resolve the save issue before installing the update.';
  const uiTimeout = 30_000;
  const installTimeout = 330_000;
  let version = 'unknown';

  function pause() {
    return new Promise((resolve) => setTimeout(resolve, 100));
  }

  async function waitFor(description, probe, timeout = uiTimeout) {
    const deadline = performance.now() + timeout;
    do {
      const result = probe();
      if (result) return result;
      await pause();
    } while (performance.now() < deadline);
    throw new Error(`Timed out waiting for ${description}`);
  }

  function visible(element) {
    return element.getClientRects().length > 0;
  }

  function label(element) {
    return (element.getAttribute('aria-label') ?? element.textContent)
      .replace(/\s+/g, ' ')
      .trim();
  }

  function button(name, scope = document) {
    return [...scope.querySelectorAll('button:not(:disabled)')].find(
      (element) => visible(element) && label(element) === name,
    );
  }

  async function click(name, scope = document) {
    const element = await waitFor(`button ${name}`, () => button(name, scope));
    element.click();
  }

  function message(scope, selector, text) {
    return [...scope.querySelectorAll(selector)].some(
      (element) => visible(element) && label(element) === text,
    );
  }

  async function request(path, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(config.origin + path, {
        cache: 'no-store',
        ...options,
        signal: controller.signal,
      });
      if (!response.ok)
        throw new Error(`Rehearsal server ${path} replied ${response.status}`);
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  function report(event, detail) {
    return request('/evidence', {
      method: 'POST',
      body: JSON.stringify({ event, version, detail }),
    });
  }

  async function expectPhase(expected) {
    const phase = (await request('/phase')).trim();
    if (phase !== expected)
      throw new Error(`Expected rehearsal phase ${expected}, found ${phase}`);
  }

  async function setupStorage() {
    const keep = 'Keep default and continue';
    const initial = await waitFor(
      'storage onboarding or the editor',
      () => button(keep) ?? button('Settings…'),
    );
    if (label(initial) === keep) {
      initial.click();
      await waitFor('the editor after storage onboarding', () =>
        button('Settings…'),
      );
    }
  }

  async function updates(openButton = 'Settings…') {
    await click(openButton);
    const dialog = await waitFor('the settings dialog', () =>
      document.querySelector('.office-settings-dialog[open]'),
    );
    await click('Updates', dialog);
    const expected = `Installed version ${version}`;
    await waitFor(expected, () => message(dialog, 'p', expected));
    return dialog;
  }

  async function checkForUpdate(dialog, expected) {
    await click('Check for updates', dialog);
    await pause();
    await waitFor(expected, () => {
      if (
        message(
          dialog,
          '[role="alert"]',
          'Could not check for updates. Please try again.',
        )
      )
        throw new Error(`Update check failed while expecting ${expected}`);
      return message(dialog, '[role="status"]', expected);
    });
  }

  function projectTitle() {
    return document.querySelector('.office-document-name input');
  }

  function saved() {
    return waitFor('the local project to be saved', () =>
      message(document, '.save-status', 'Saved on this device'),
    );
  }

  async function previousVersion(core) {
    await expectPhase('cold');
    const dialog = await updates();
    await checkForUpdate(dialog, 'Koxora is up to date.');
    await report('no-update', 'The installed version found no update.');

    await expectPhase('corrupt');
    const available = `Koxora ${config.toVersion} is available.`;
    await checkForUpdate(dialog, available);
    await click('Install and restart', dialog);
    await waitFor(
      'the altered AppImage or installer to be rejected',
      () => {
        if (message(dialog, '[role="alert"]', saveError))
          throw new Error('Project saving failed before the signature check');
        return message(dialog, '[role="alert"]', installError);
      },
      installTimeout,
    );
    const intact = await core.invoke('desktop_update_status');
    if (intact.version !== config.fromVersion)
      throw new Error('The installed version changed after a failed update');
    await report('bad-signature', 'The altered update was rejected.');

    await expectPhase('valid');
    await checkForUpdate(dialog, available);
    await click('Close', dialog);
    await click('New project');
    const title = await waitFor('the project title input', projectTitle);
    await saved();
    title.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    ).set.call(title, projectName);
    title.dispatchEvent(new Event('input', { bubbles: true }));

    const installDialog = await updates('Update available');
    await report(
      'before-install',
      `Install ${config.toVersion} after editing ${projectName}.`,
    );
    await click('Install and restart', installDialog);
    await waitFor(
      'the previous version to restart into the signed update',
      () => {
        if (message(installDialog, '[role="alert"]', saveError))
          throw new Error('The project could not be saved before installing');
        if (message(installDialog, '[role="alert"]', installError))
          throw new Error('The correctly signed update could not be installed');
        // The native restart tears down this WebView. The new one reports success.
        return false;
      },
      installTimeout,
    );
  }

  async function updatedVersion() {
    await expectPhase('valid');
    const dialog = await updates();
    await click('Close', dialog);
    const reopened = await waitFor(
      'the stored project to be available',
      () => projectTitle()?.value === projectName || button('Open project'),
    );
    if (reopened instanceof HTMLButtonElement) reopened.click();
    await waitFor(
      'the edited project title to survive restart',
      () => projectTitle()?.value === projectName,
    );
    await saved();
    await report('updated', `The restarted app opened ${projectName}.`);
  }

  async function run() {
    const core = await waitFor(
      'native update commands',
      () => window.__TAURI__?.core,
    );
    const status = await core.invoke('desktop_update_status');
    version = status.version;
    if (status.mode !== 'direct')
      throw new Error(`Expected a direct updater, got ${status.mode}`);
    await setupStorage();
    if (version === config.fromVersion) await previousVersion(core);
    else if (version === config.toVersion) await updatedVersion();
    else throw new Error(`Unexpected installed version ${version}`);
  }

  void run().catch(async (error) => {
    const detail = error instanceof Error ? error.message : String(error);
    console.error('Signed desktop update rehearsal failed', error);
    try {
      await report('failed', detail);
    } catch (reportError) {
      console.error('Could not send rehearsal evidence', reportError);
    }
  });
})();
