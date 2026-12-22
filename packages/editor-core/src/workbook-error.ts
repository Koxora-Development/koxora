export class WorkbookError extends Error {
  constructor(
    public code:
      'lastPage' | 'lastDocument' | 'references' | 'invalid' | 'historyLimit',
  ) {
    super(code);
  }
}
