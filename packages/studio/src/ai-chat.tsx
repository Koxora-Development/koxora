import {
  listedSteps,
  validateSteps,
  proposedSteps,
  afterStep,
  type StepSequence,
} from './ai-steps';
import { StepEditor } from './ai-step-editor';
import {
  useContext,
  useId,
  useLayoutEffect,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import { NavigationContext } from './navigation-context';
import { AccessPicker } from './ai-access';
import { includeCreatedProject, useProjectScope } from './ai-project-scope';
import { AiWorkspace, AiReview } from './ai-workspace';
import {
  assistantProject,
  reviewProjectColors,
  compileDiagram,
  pageCode,
  assistantPlans,
  parseActionProposal,
  hasToolCalls,
  type AssistantSelection,
  type DiagramSource,
} from '@koxora/editor-core';
import {
  aiError,
  feedbackText,
  type AiFeedback,
  providerName,
  destination,
  useAi,
  type Profile,
  type Turn,
  type Reply,
  type Timing,
} from './ai-context';
import { native } from './native-core';
import { aiRequest, preventRepeatedRequest } from './ai-request';

import {
  type ChatFile,
  acceptedFiles,
  readChatFiles,
  fileLabel,
} from './ai-files';
import { AiFileList, ChatPrompt } from './ai-file-list';
import {
  byteSize,
  enabledModels,
  recentTurns,
  windowFor,
  validId,
} from './ai-history';
function proposedDiagram(answer: string) {
  const text = answer.trim();
  if ((text.match(/^\x60{3}/gm)?.length ?? 0) > 2) return null;
  const fenced =
    /^\x60{3}(?:mermaid|mmd|dot|graphviz|md|markdown)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}[ \t]*$/im.exec(
      text,
    );
  const candidate = (fenced?.[1] ?? text).trim().replace(/\r\n?/g, '\n');
  const heading =
    candidate.startsWith('#') &&
    candidate
      .split('\n')
      .every((line) => !line.trim() || /^#{1,6}\s/.test(line));
  return heading ||
    /^(?:classDiagram|stateDiagram-v2|erDiagram|flowchart|graph|gantt|digraph)\b/.test(
      candidate,
    )
    ? candidate
    : null;
}

function Durations({ locale, timing }: { locale: string; timing: Timing }) {
  const format = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'second',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  });
  return (
    <>
      {timing.first !== undefined && (
        <span>
          {translate(locale, 'ai.firstOutput')}{' '}
          {format.format(timing.first / 1000)}
        </span>
      )}
      <span>
        {translate(locale, 'ai.totalTime')} {format.format(timing.total / 1000)}
      </span>
    </>
  );
}

function Progress({
  locale,
  started,
  preview,
}: {
  locale: string;
  started: number;
  preview?: string;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setSeconds(Math.floor((performance.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [started]);
  return (
    <div className="ai-author">
      <i aria-hidden="true" />
      <span role="status">
        {translate(
          locale,
          preview === undefined ? 'ai.wait' : 'ai.streamActive',
        )}
      </span>
      <time>
        {new Intl.NumberFormat(locale, {
          style: 'unit',
          unit: 'second',
          unitDisplay: 'narrow',
        }).format(seconds)}
      </time>
    </div>
  );
}

function Usage({
  turn,
  locale,
  capacity,
}: {
  turn: Turn;
  locale: string;
  capacity: number | null;
}) {
  const usage = turn.usage;
  if (!usage) return null;
  const number = new Intl.NumberFormat(locale);
  const percent = capacity
    ? new Intl.NumberFormat(locale, {
        style: 'percent',
        maximumFractionDigits: 1,
      }).format((usage.input + usage.output) / capacity)
    : null;
  const title = translate(locale, 'ai.counts', {
    input: number.format(usage.input),
    output: number.format(usage.output),
  });
  return (
    <div className="ai-usage" title={title} aria-label={title} role="group">
      <span>↑ {number.format(usage.input)}</span>
      <span>↓ {number.format(usage.output)}</span>
      {percent && (
        <span>
          {translate(locale, 'ai.context')} {percent}
        </span>
      )}
      {!!usage.reasoning && (
        <span>
          {translate(locale, 'ai.reasoning')} {number.format(usage.reasoning)}
        </span>
      )}
    </div>
  );
}

export function AiChat({
  locale,
  profile,
  host,
  source,
  onReview,
  reviewBlocked,
}: {
  locale: string;
  profile: Profile;
  host: HTMLElement | null;
  source: DiagramSource;
  onReview?: (text: string) => void;
  reviewBlocked?: boolean;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const navigation = useContext(NavigationContext);
  const create = navigation?.assistant?.create;
  const tools = navigation?.assistant?.tools ?? [];
  const [selection, setSelection] = useState<AssistantSelection[]>([]);
  const [generation, setGeneration] = useState(0);
  const {
    conversation: {
      draft: prompt,
      turns,
      pending,
      access,
      stopped,
      waiting,
      error,
      errorTiming,
      errorPreview,
      withoutHistory,
    },
    update,
    settings,
    change,
    switching,
  } = useAi()!;
  const { scope, loading, failed } = useProjectScope(
    access,
    selection,
    generation,
    prompt,
  );
  // Only a mounted chat with the original grant and unchanged active
  // snapshot may commit an edit. Never use an old navigation closure.
  const live = useRef<{
    access: typeof access;
    assistant: NonNullable<typeof navigation>['assistant'];
  } | null>(null);
  useLayoutEffect(() => {
    live.current = switching
      ? null
      : { access, assistant: navigation?.assistant };
    return () => {
      live.current = null;
    };
  }, [access, navigation, switching]);
  const owner = useId();
  const [attach, setAttach] = useState<DiagramSource | null>(null);
  // Positive consent for an extra attachment is page-local. A refusal travels
  // with the unsent draft, including after a failed request or page switch.
  const planContext = JSON.stringify([
    profile.provider,
    profile.origin,
    profile.model,
  ]);
  const active = navigation?.assistant?.current?.manifest.projectId;
  const [sequence, setSequence] = useState<StepSequence>();
  const steps =
    sequence && sequence.index < sequence.prompts.length ? sequence : undefined;
  if (
    sequence &&
    (sequence.context !== planContext ||
      (steps && (steps.access !== access || steps.active !== active)))
  )
    setSequence(undefined);
  const [grantHistory, setGrantHistory] = useState(false);
  const withHistory =
    !withoutHistory &&
    !(sequence && sequence.index < sequence.prompts.length) &&
    (profile.includeHistory || grantHistory);
  const [contextOpen, setContextOpen] = useState(false);

  // The pane host itself survives tab switches, but its DOM attachment
  // represents the visible chat and must still exist before sending.
  const gate = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    if (steps && !host?.isConnected) {
      gate.current?.abort();
      pending?.stop();
    }
  });
  useLayoutEffect(
    () => () => {
      gate.current?.abort();
    },
    [access, planContext, active],
  );
  const contextId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const last = turns.at(-1)?.id;
  const follow = useRef(true);
  useLayoutEffect(() => {
    const list = transcript.current;
    if (
      list &&
      !contextOpen &&
      (pending?.preview === undefined || follow.current)
    )
      list.scrollTop = list.scrollHeight;
  }, [last, pending, contextOpen, host]);
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    input.style.height = 'auto';
    if (prompt && !pending) input.style.height = input.scrollHeight + 'px';
  }, [prompt, pending, host]);

  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [reading, setReading] = useState(false);
  const busy = waiting || switching || reading || !!navigation?.busy;
  const blocked = scope === false || loading || failed;
  const errorKey = typeof error === 'string' ? error : error?.key;
  const setError = (error: AiFeedback | null) =>
    update((old) => ({
      ...old,
      error,
      errorTiming: undefined,
      errorPreview: undefined,
      stopped: false,
    }));
  const locked = useRef(false);
  async function addFiles(chosen: File[]) {
    if (busy || locked.current || !chosen.length) return;
    locked.current = true;
    setReading(true);
    setError(null);
    try {
      const result = await readChatFiles(files, chosen, profile.provider);
      if (typeof result === 'string') setError(result);
      else {
        setFiles(result);
        field.current?.focus();
      }
    } finally {
      setReading(false);
      locked.current = false;
    }
  }
  const name = providerName(locale, profile.provider);
  const server = destination(profile.provider, profile.origin);
  const sendLabel = translate(locale, 'ai.send', { name });
  const attached = source === attach && !!source.text;
  const capacity = windowFor(profile, profile.model);
  const recent = useMemo(
    () =>
      recentTurns(profile, turns, {
        request: prompt,
        format: attached ? source.format : 'json',
        ...(scope ? { workspace: scope.payload } : {}),
        ...(attached ? { diagram: source.text } : {}),
        ...(files.length ? { files } : {}),
      }),
    [
      profile,
      turns,
      prompt,
      source.format,
      source.text,
      attached,
      scope,
      files,
    ],
  );
  const attachments =
    (scope ? scope.targets.size : 0) +
    Number(attached) +
    Number(!!recent.length && withHistory);
  const options = settings.profiles.flatMap((p) =>
    enabledModels(p).map((model) => ({
      profile: p,
      model,
      id: p.provider + ':' + model,
    })),
  );
  async function selectModel(id: string) {
    const option = options.find((item) => item.id === id);
    if (!option || busy || locked.current) return;
    locked.current = true;
    try {
      await change({
        action: 'select',
        profile: option.profile,
        model: option.model,
      });
      setSelection([]);
      setGeneration((n) => n + 1);
      setGrantHistory(false);
      setFiles([]);
      setAttach(null);
      setContextOpen(false);
    } catch (e) {
      setError(aiError(e));
    } finally {
      locked.current = false;
    }
  }
  const canRun =
    steps &&
    !steps.review &&
    steps.access === access &&
    steps.active === active &&
    access?.mode === 'all' &&
    !!scope &&
    !attached &&
    !files.length &&
    !selection.length &&
    !!navigation?.assistant?.checkStep;
  async function plan() {
    if (
      !native ||
      busy ||
      locked.current ||
      !prompt.trim() ||
      byteSize(prompt) > 8192
    )
      return;
    locked.current = true;
    setContextOpen(false);
    try {
      let prompts = listedSteps(prompt);
      if (!prompts) {
        const op = aiRequest<Reply>(native, 'ai_chat', {
          // The desktop command requires a channel. Do not expose partial
          // steps before validating the complete, final response.
          progress:
            native.Channel && new native.Channel<string>(() => undefined),
          request: {
            profile,
            prompt,
            planning: true,
            format: 'json',
            source: null,
            workspace: null,
            history: [],
          },
        });
        update((old) => ({
          ...old,
          waiting: true,
          stopped: false,
          error: null,
          pending: { text: prompt, started: performance.now(), stop: op.stop },
        }));
        const reply = await op.result;
        if (!live.current || live.current.access !== access) throw 'cancelled';
        prompts = proposedSteps(reply);
      }
      setSequence({
        prompts,
        context: planContext,
        index: 0,
        active,
        access,
        auto: false,
        review: false,
      });
      update((old) => ({
        ...old,
        draft: prompts[0],
        error: null,
        stopped: false,
      }));
    } catch (error) {
      if (error === 'cancelled') update((old) => ({ ...old, stopped: true }));
      else
        setError(
          error instanceof Error || error === 'invalid'
            ? 'ai.badPlan'
            : aiError(error),
        );
    } finally {
      locked.current = false;
      update((old) => ({ ...old, waiting: false, pending: undefined }));
    }
  }
  // Approval to run the visible list is bound to this exact scope. A new
  // request is scheduled only after a validated native edit was committed.
  const continueRun = useEffectEvent(() => {
    if (!steps?.auto) return;
    if (
      failed ||
      scope === false ||
      !host?.isConnected ||
      !prompt.trim() ||
      prompt !== steps.prompts[steps.index]
    ) {
      setSequence({ ...steps, auto: false });
      return;
    }
    if (busy || loading || locked.current) return;
    if (!canRun) {
      setSequence({ ...steps, auto: false });
      return;
    }
    void send(true);
  });
  useEffect(() => {
    if (!steps?.auto) return;
    const timer = setTimeout(() => continueRun(), 120);
    return () => clearTimeout(timer);
  }, [steps, busy, loading, failed, scope, host, prompt, canRun]);
  async function send(run = false) {
    if (!native || busy || locked.current || !prompt.trim() || !!blocked)
      return;
    if (steps?.review || (run && !canRun)) return;
    if (steps) {
      try {
        validateSteps(
          steps.prompts.map((text, i) => (i === steps.index ? prompt : text)),
        );
      } catch {
        setSequence({ ...steps, auto: false });
        setError('ai.badPlan');
        return;
      }
    }
    const history =
      withHistory && !steps
        ? recent.map(({ prompt, answer }) => ({ prompt, answer }))
        : [];
    if (byteSize(prompt) > 8192) {
      setError('ai.invalid');
      return;
    }
    locked.current = true;
    let revisions: Map<string, string> | undefined;
    if (steps) {
      setSequence({ ...steps, auto: false });
      if (access?.mode === 'all' && scope) {
        const controller = new AbortController();
        gate.current = controller;
        const stop = () => controller.abort();
        update((old) => ({
          ...old,
          waiting: true,
          pending: { text: prompt, started: performance.now(), stop },
        }));
        try {
          const check = navigation?.assistant?.checkStep;
          if (!check || steps.access !== access || steps.active !== active)
            throw new Error();
          const targets = Array.from(
            new Set(Array.from(scope.targets.values(), (t) => t.project)),
          );
          revisions = await check(targets, steps.revisions);
          if (
            gate.current !== controller ||
            controller.signal.aborted ||
            !host?.isConnected ||
            live.current?.access !== access ||
            live.current?.assistant?.current !== navigation?.assistant?.current
          )
            throw new Error();
          setSequence({ ...steps, revisions, auto: false });
        } catch {
          locked.current = false;
          const cancelled = controller.signal.aborted || !host?.isConnected;
          update((old) => ({
            ...old,
            waiting: false,
            pending: undefined,
            stopped: cancelled,
            error: cancelled ? null : 'ai.conflict',
          }));
          return;
        } finally {
          if (gate.current === controller) gate.current = null;
        }
      }
    }
    const started = performance.now();
    follow.current = true;
    let first: number | undefined;
    const timing = () => ({ first, total: performance.now() - started });
    let received = '';
    let stoppedLocally = false;
    const stop = () => {
      stoppedLocally = true;
      operation.stop();
    };
    // A channel belongs to exactly one invocation. Only the final Rust reply
    // can enter history or the action validator, even after a stop or switch.
    const progress =
      native.Channel &&
      new native.Channel<string>((delta) => {
        // Rust filters heartbeats and signals the first tool call with ''.
        if (typeof delta !== 'string') return;
        first ??= performance.now() - started;
        received += delta;
        // Do not display partial action JSON, XML or fenced source as prose.
        const preview =
          /^\s*[<{[`]/u.test(received) || hasToolCalls(received)
            ? ''
            : received;
        update((old) =>
          old.pending?.stop === stop && !old.pending.saving
            ? { ...old, pending: { ...old.pending, preview } }
            : old,
        );
      });
    const sentFiles = files.length ? files.map(fileLabel) : undefined;
    const operation = aiRequest<Reply>(native, 'ai_chat', {
      progress,
      request: {
        profile,
        prompt,
        history,
        format: attached ? source.format : 'json',
        workspace: scope?.payload ?? null,
        ...(files.length ? { files } : {}),
        source: attached ? source.text : null,
      },
    });
    update((old) => ({
      ...old,
      waiting: true,
      errorPreview: undefined,
      errorTiming: undefined,
      pending: { text: prompt, started, sentFiles, stop },
      stopped: false,
      // If sending fails, removed attachments must not free room for extra
      // history on retry. Successful replies reset this draft-only choice.
      withoutHistory:
        old.withoutHistory ||
        (profile.autoHistory && Boolean(files.length || attached || scope)),
      error: null,
    }));
    setContextOpen(false);
    setSelection([]);
    setGeneration((n) => n + 1);
    setAttach(null);
    setGrantHistory(false);
    setFiles([]);
    try {
      const {
        text: answer,
        model,
        nativeCall,
        usage,
        summary,
        interruption,
      } = await operation.result;
      if (
        typeof answer !== 'string' ||
        !answer.trim() ||
        byteSize(answer) > 256 * 1024
      )
        throw new Error();
      const toolReply = nativeCall || hasToolCalls(answer);
      let toolProposal;
      if (toolReply) {
        if (interruption) throw interruption;
        try {
          toolProposal = parseActionProposal(answer, scope || undefined);
        } catch {
          throw 'unsupportedTool';
        }
        if (!toolProposal) throw 'unsupportedTool';
        // Creating a project and invoking an allowed Studio control do not
        // require sharing existing pages. Explicit aliases can be inactive.
        const [first] = toolProposal.actions;
        if (
          first.op === 'tool' &&
          !tools.some((item) => item.id === first.name)
        )
          throw 'unsupportedTool';
        if (
          first.op !== 'createProject' &&
          first.op !== 'tool' &&
          (!scope ||
            (!scope.activePage &&
              toolProposal.actions.some(
                (action) => !Object.hasOwn(action, 'page'),
              )))
        )
          throw 'sharePage';
      }
      const turn: Turn = {
        id: crypto.randomUUID(),
        prompt,
        sentFiles,
        answer: toolReply ? '' : answer,
        timing: timing(),
        model:
          model &&
          validId(model) &&
          (model !== profile.model || profile.showUsage)
            ? model
            : undefined,
        owner,
        capacity:
          model && model !== profile.model
            ? typeof profile.modelWindows?.[model] === 'number'
              ? profile.modelWindows[model]
              : null
            : capacity,
        usage,
        summary,
        interruption,
        outsideHistory: !!steps || !!interruption || toolReply,
      };
      // Incomplete replies are readable only. A story or a code example
      // is ordinary text unless it actually contains an action envelope.
      let standalone = false;
      if (!interruption)
        try {
          const proposal =
            toolProposal ??
            (/"actions"\s*:/.test(answer)
              ? parseActionProposal(answer, scope || undefined)
              : null);
          if (proposal) {
            const { actions } = proposal;
            standalone = proposal.standalone;
            turn.structured = true;
            const tool = actions.length === 1 ? actions[0] : null;
            if (tool?.op === 'createProject' && create) {
              const project = assistantProject(
                tool,
                () => crypto.randomUUID(),
                new Date().toISOString(),
              );
              // Never auto-create a second copy of the active project on a
              // follow-up. A structurally identical copy can offer colors only.
              if (
                scope?.activePage &&
                scope.targets.get(scope.activePage)?.project.manifest.title ===
                  project.manifest.title
              )
                standalone = false;
              const colors = scope && reviewProjectColors(scope, project, tool);
              if (scope && colors) {
                standalone = false;
                if (colors.length)
                  turn.plans = assistantPlans(
                    scope,
                    colors,
                    () => crypto.randomUUID(),
                    new Date().toISOString(),
                  );
                else turn.result = 'ai.noChanges';
              } else if ('colorsOnly' in proposal) turn.invalid = true;
              else turn.project = project;
            } else if (
              tool?.op === 'tool' &&
              typeof tool.name === 'string' &&
              Object.keys(tool).length === 2 &&
              tools.some((item) => item.id === tool.name)
            ) {
              turn.tool = tool.name;
            } else if (scope) {
              turn.plans = assistantPlans(
                scope,
                actions,
                () => crypto.randomUUID(),
                new Date().toISOString(),
                access?.mode === 'all',
              );
              // Identical labels and cells produce no plan to review or apply.
              if (!turn.plans.length) turn.result = 'ai.noChanges';
            } else turn.invalid = true;
          } else if (!onReview) {
            const text = proposedDiagram(answer);
            if (text) {
              const format = text.trimStart().startsWith('digraph')
                ? 'dot'
                : text.trimStart().startsWith('#')
                  ? 'md'
                  : 'mmd';
              turn.project = compileDiagram(
                { format, text },
                true,
                t('project.untitled'),
                () => crypto.randomUUID(),
                new Date().toISOString(),
              );
            }
          }
        } catch {
          turn.invalid = true;
        }
      const assistant = live.current?.assistant;
      const unchanged = () =>
        !stoppedLocally &&
        live.current?.access === access &&
        live.current?.assistant?.current === navigation?.assistant?.current;
      const deletion = turn.plans?.some((plan) => plan.deletion);
      let created: string | undefined;
      if (
        access?.mode === 'all' &&
        !turn.invalid &&
        !turn.result &&
        turn.structured
      ) {
        if (!standalone || deletion || (run && (turn.project || turn.tool))) {
          turn.reviewRequired = true;
          if (turn.plans || turn.project) turn.reviewAccess = access;
        } else if (!assistant || !unchanged()) {
          turn.result = 'ai.conflict';
        } else if (turn.project) {
          update((old) => ({ ...old, pending: undefined }));
          if (await assistant.create(turn.project, unchanged)) {
            created = turn.project.manifest.projectId;
            turn.title = turn.project.manifest.title;
            turn.project = undefined;
            turn.result = 'ai.opened';
          } else turn.result = 'ai.conflict';
        } else if (turn.plans) {
          turn.result = await assistant.savePlans(
            turn.plans,
            access,
            unchanged,
            false,
            (done, total) =>
              update((old) =>
                old.pending?.stop === stop
                  ? {
                      ...old,
                      pending: {
                        ...old.pending,
                        saving: { current: done + 1, total },
                      },
                    }
                  : old,
              ),
            (id, token) => revisions?.set(id, token),
          );
          if (
            turn.result === 'ai.stopped' ||
            (stoppedLocally && turn.result === 'ai.conflict')
          )
            throw 'cancelled';
          if (
            turn.result === 'ai.savedProjects' ||
            turn.result === 'ai.noChanges' ||
            turn.result === 'ai.applied'
          ) {
            turn.title = turn.plans
              .map((p) => p.after.manifest.title)
              .join(', ');
            turn.plans = undefined;
          }
        } else if (turn.tool) {
          const tool = assistant.tools.find((item) => item.id === turn.tool);
          if (
            tool &&
            !tool.disabled &&
            (!assistant.current ||
              access.ids.includes(assistant.current.manifest.projectId))
          ) {
            tool.run();
            turn.title = tool.label;
            turn.tool = undefined;
          } else turn.result = 'ai.conflict';
        }
      } else if (
        access &&
        standalone &&
        !deletion &&
        live.current?.access === access &&
        turn.plans &&
        assistant
      ) {
        const plan = turn.plans.find(
          (plan) => plan.before === assistant.current,
        );
        if (
          plan &&
          plan.after.manifest.title === plan.before.manifest.title &&
          assistant.apply(plan)
        ) {
          turn.result = 'ai.applied';
          turn.plans = turn.plans.filter((item) => item !== plan);
        }
      }
      if (turn.project) turn.title = turn.project.manifest.title;
      else if (turn.plans)
        turn.title = turn.plans
          .map((plan) => plan.before.manifest.title)
          .join(', ');
      else if (turn.tool)
        turn.title = tools.find((item) => item.id === turn.tool)?.label;
      let nextDraft = '';
      if (steps) {
        const committed =
          standalone &&
          !turn.reviewRequired &&
          !deletion &&
          !turn.invalid &&
          !turn.interruption &&
          (turn.result === 'ai.savedProjects' ||
            turn.result === 'ai.noChanges' ||
            (turn.result === 'ai.applied' && !turn.plans?.length));
        const retry = turn.interruption || turn.invalid;
        const next = afterStep(
          { ...steps, revisions },
          prompt,
          committed ? 'ok' : retry ? 'retry' : 'review',
          run && !stoppedLocally && !!host?.isConnected,
        );
        setSequence(
          next.index === next.prompts.length
            ? { ...next, revisions: undefined, access: undefined }
            : next,
        );
        nextDraft = next.review ? '' : (next.prompts[next.index] ?? '');
      }
      // Release full project snapshots when another answer arrives.
      update((old) => {
        // Evict the oldest replaceable turn without changing the order sent
        // to the provider. Keep the latest pending workbook across follow-ups.
        const pinned = !turn.project && old.turns.find((item) => item.project);
        const discard =
          old.turns.length >= 50
            ? old.turns.find((item) => item !== pinned)
            : undefined;
        const recent = old.turns
          .filter((item) => item !== discard)
          .map((item) => {
            if (item === pinned) {
              // Keep the unsaved proposal visible but never resurrect its payload
              // in a later request after it aged out of the sliding window.
              return discard && old.turns[0] === item
                ? { ...item, outsideHistory: true }
                : item;
            }
            const {
              id,
              timing,
              model,
              prompt,
              sentFiles,
              answer,
              invalid,
              owner,
              capacity,
              outsideHistory,
              result,
              title,
              structured,
              usage,
              summary,
              interruption,
            } = item;
            return {
              id,
              timing,
              model,
              prompt,
              sentFiles,
              answer,
              invalid,
              owner,
              capacity,
              outsideHistory,
              result,
              title,
              structured,
              usage,
              summary,
              interruption,
            };
          });
        return {
          ...old,
          ...includeCreatedProject(old.access, access, created),
          draft: nextDraft,
          pending: undefined,
          withoutHistory: false,
          turns: [...recent, turn],
        };
      });
    } catch (e) {
      if (e === 'cancelled') update((old) => ({ ...old, stopped: true }));
      else {
        const errorTiming = timing();
        const error = aiError(e);
        const key = typeof error === 'string' ? error : error.key;
        const retain = [
          'ai.network',
          'ai.timeout',
          'ai.providerTimeout',
          'ai.streamFormat',
          'ai.unavailable',
        ].includes(key);
        update((old) => ({
          ...old,
          error,
          errorPreview: retain ? old.pending?.preview : undefined,
          errorTiming,
          stopped: false,
        }));
      }
    } finally {
      locked.current = false;
      update((old) => ({ ...old, pending: undefined, waiting: false }));
    }
  }
  function finish(turn: Turn, result: MessageKey) {
    const projectId = turn.project?.manifest.projectId;
    update((old) => ({
      ...old,
      ...includeCreatedProject(
        old.access,
        turn.reviewAccess,
        result === 'ai.opened' ? projectId : undefined,
      ),
      turns: old.turns.map((item) =>
        item === turn
          ? {
              ...item,
              title: item.project?.manifest.title,
              project: undefined,
              reviewAccess: undefined,
              reviewRequired: false,
              result,
            }
          : item,
      ),
    }));
  }
  async function accept(turn: Turn) {
    if (!turn.project || !create || busy || locked.current) return;
    locked.current = true;
    update((old) => ({ ...old, waiting: true, error: null }));
    try {
      if (await create(turn.project)) finish(turn, 'ai.opened');
      else setError('ai.conflict');
    } catch {
      setError('ai.conflict');
    } finally {
      locked.current = false;
      update((old) => ({ ...old, waiting: false }));
    }
  }
  if (!host) return null;
  return createPortal(
    <section className="source-chat">
      <div
        className="ai-transcript"
        role="log"
        aria-label={t('source.chat')}
        ref={transcript}
        onScroll={(event) => {
          const list = event.currentTarget;
          follow.current =
            list.scrollHeight - list.scrollTop - list.clientHeight < 48;
        }}
      >
        {turns.map((turn) => {
          // Commands and approvals refer to the page that issued the request.
          const current = turn.owner === owner;
          const tool = current && tools.find((item) => item.id === turn.tool);
          const structured =
            turn.project || turn.result || turn.structured || turn.invalid;
          const proposal =
            !structured && !turn.interruption && proposedDiagram(turn.answer);
          return (
            <div key={turn.id} className="ai-turn">
              <ChatPrompt text={turn.prompt} sentFiles={turn.sentFiles} />
              <div className="ai-answer">
                {turn.summary && (
                  <details className="ai-summary">
                    <summary>{t('ai.reasoningSummary')}</summary>
                    <p dir="auto">{turn.summary}</p>
                  </details>
                )}
                {turn.reviewRequired && !turn.plans && (
                  <p role="status">{t('ai.reviewRequired')}</p>
                )}
                {(turn.result === 'ai.conflict' ||
                  turn.result === 'ai.partialSave') && (
                  <p className="source-feedback" role="alert">
                    {t(turn.result)}
                  </p>
                )}
                {turn.project && create ? (
                  <>
                    <strong dir="auto">{turn.project.manifest.title}</strong>
                    <ul>
                      {turn.project.documents.map((doc) => (
                        <li key={doc.id}>
                          <details className="ai-document">
                            <summary>
                              <bdi>{doc.title}</bdi> ·{' '}
                              <bdi>
                                {doc.pages.map((page) => page.title).join(', ')}
                              </bdi>
                            </summary>
                            {doc.pages.map((page) => (
                              <div key={page.id}>
                                <bdi>{page.title}</bdi>
                                <pre dir="ltr">{pageCode(page).text}</pre>
                              </div>
                            ))}
                          </details>
                        </li>
                      ))}
                    </ul>
                    <div className="ai-actions">
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() => finish(turn, 'project.cancel')}
                      >
                        {t('project.cancel')}
                      </button>
                      <button
                        className="button primary"
                        disabled={busy}
                        onClick={() => void accept(turn)}
                      >
                        {t('ai.create')}
                      </button>
                    </div>
                  </>
                ) : turn.result === 'ai.applied' ||
                  turn.result === 'ai.noChanges' ? (
                  <span role="status">{t(turn.result)}</span>
                ) : turn.result === 'ai.opened' ||
                  turn.result === 'ai.savedProjects' ? (
                  <span role="status">
                    {translate(locale, turn.result, {
                      title: turn.title ?? '',
                    })}
                  </span>
                ) : turn.title && !tool && !(current && turn.plans?.length) ? (
                  <bdi>{turn.title}</bdi>
                ) : null}
                {turn.answer &&
                  (!structured || turn.invalid) &&
                  (proposal ? (
                    <pre dir="auto">{turn.answer}</pre>
                  ) : (
                    <div className="ai-reply" dir="auto">
                      {turn.answer}
                    </div>
                  ))}
                {turn.interruption && (
                  <>
                    <p className="source-feedback" role="status">
                      {feedbackText(locale, aiError(turn.interruption))}
                    </p>
                    {turn.id === last && !prompt && !pending && (
                      <button
                        type="button"
                        className="button"
                        disabled={busy}
                        onClick={() => {
                          update((old) => ({
                            ...old,
                            draft: turn.prompt,
                            withoutHistory: true,
                            error: null,
                            stopped: false,
                          }));
                          field.current?.focus();
                        }}
                      >
                        {t('ai.editRequest')}
                      </button>
                    )}
                  </>
                )}
                {turn.invalid && (
                  <p className="source-feedback" role="alert">
                    {t('ai.reject')}
                  </p>
                )}
                {tool && (
                  <button
                    className="button"
                    disabled={busy || tool.disabled}
                    onClick={tool.run}
                  >
                    {tool.label}
                  </button>
                )}
                {current &&
                  (turn.reviewAccess
                    ? turn.plans?.slice(0, 1)
                    : turn.plans
                  )?.map((plan) => (
                    <AiReview
                      key={plan.before.manifest.projectId}
                      plan={plan}
                      remaining={
                        turn.reviewAccess ? turn.plans?.slice(1) : undefined
                      }
                      reviewAccess={turn.reviewAccess}
                      onCommitted={
                        steps?.review && turn.id === last
                          ? (id, token) => steps.revisions?.set(id, token)
                          : undefined
                      }
                      conflict={
                        turn.result === 'ai.conflict' ||
                        turn.result === 'ai.partialSave'
                      }
                      locale={locale}
                      busy={busy || Boolean(navigation?.busy)}
                    />
                  ))}
                {current && onReview && proposal && (
                  <button
                    className="button"
                    disabled={busy || reviewBlocked}
                    type="button"
                    onClick={() => onReview?.(proposal)}
                  >
                    {t('source.review')}
                  </button>
                )}

                {(turn.model || turn.timing) && (
                  <div className="ai-stats">
                    {turn.model && <bdi dir="ltr">{turn.model}</bdi>}
                    {turn.timing && (
                      <Durations locale={locale} timing={turn.timing} />
                    )}
                  </div>
                )}
                {profile.showUsage && (
                  <Usage turn={turn} locale={locale} capacity={turn.capacity} />
                )}
              </div>
            </div>
          );
        })}
        {error && errorTiming && errorPreview && (
          <div className="ai-turn">
            <p className="ai-reply" dir="auto">
              {errorPreview}
            </p>
            <p className="source-feedback">{t('ai.incomplete')}</p>
          </div>
        )}
        {pending && (
          <div className="ai-turn">
            <ChatPrompt text={pending.text} sentFiles={pending.sentFiles} />
            {pending.preview && (
              <p className="ai-reply ai-preview" dir="auto" aria-live="off">
                {pending.preview}
              </p>
            )}
            {pending.saving ? (
              <p role="status">
                {translate(locale, 'ai.savingBatch', pending.saving)}
              </p>
            ) : (
              <Progress
                locale={locale}
                started={pending.started}
                preview={pending.preview}
              />
            )}
          </div>
        )}
      </div>
      <div className="ai-footer">
        {stopped && <p role="status">{t('ai.stopped')}</p>}
        {error && (
          <p role="alert" className="source-feedback">
            {feedbackText(locale, error)}
            {errorTiming && (
              <span className="ai-stats">
                <Durations locale={locale} timing={errorTiming} />
              </span>
            )}
          </p>
        )}
        {(errorKey === 'ai.unsupportedTool' || errorKey === 'ai.sharePage') &&
          !access &&
          !contextOpen &&
          navigation?.assistant?.current && (
            <button
              type="button"
              className="button"
              aria-controls={contextId}
              disabled={busy}
              onClick={() => setContextOpen(true)}
            >
              {t('ai.access')}
            </button>
          )}
        {failed && (
          <p role="alert" className="source-feedback">
            {t('ai.accessChanged')}
          </p>
        )}
        {scope === false && (
          <p role="alert" className="source-feedback">
            {t('ai.large')}
          </p>
        )}
        <div hidden={!contextOpen} className="ai-context" id={contextId}>
          <div className="ai-context-header">
            <strong>{t('ai.context')}</strong>
            <button
              type="button"
              className="office-tool-button"
              aria-label={t('office.close')}
              onClick={() => {
                setContextOpen(false);
                field.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          </div>
          <p>{t('ai.scope')}</p>
          {!steps && (
            <div className="ai-step-start">
              <button
                type="button"
                className="button"
                disabled={busy || !prompt.trim() || byteSize(prompt) > 8192}
                onClick={() => void plan()}
              >
                {t('ai.planSteps')}
              </button>
              <p>{t('ai.planHelp')}</p>
            </div>
          )}
          {!steps && turns.length > 0 && (
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={withHistory}
                disabled={busy}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setGrantHistory(checked);
                  update((old) => ({ ...old, withoutHistory: !checked }));
                }}
              />
              {t('ai.history')}
            </label>
          )}
          {!steps && !!turns.length && (
            <details className="ai-memory-preview">
              <summary>
                {t('ai.preview')} ·{' '}
                {translate(locale, 'ai.historyCount', {
                  count: String(recent.length),
                  total: String(turns.length),
                })}
              </summary>
              {recent.map(({ id, prompt, answer }) => (
                <div key={id}>
                  <bdi>{prompt}</bdi>
                  <pre dir="auto">{answer}</pre>
                </div>
              ))}
            </details>
          )}
          {!steps && !!turns.length && !recent.length && (
            <p role="status">
              {t(
                profile.autoHistory &&
                  files.some((file) => file.mime !== 'text/plain')
                  ? 'ai.filesNoHistory'
                  : profile.autoHistory && !capacity
                    ? 'ai.noWindow'
                    : 'ai.noHistoryRoom',
              )}
            </p>
          )}
          {source.text && (
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={attached}
                disabled={busy}
                onChange={(event) =>
                  setAttach(event.target.checked ? source : null)
                }
              />
              {t('ai.attach')}
            </label>
          )}
          {attached && <pre dir="ltr">{source.text}</pre>}
          {access ? (
            <p>
              {t(
                access.mode === 'all'
                  ? 'ai.fullAccessHint'
                  : access.mode === 'current'
                    ? 'ai.currentAccessHint'
                    : 'ai.accessHint',
              )}
            </p>
          ) : (
            <>
              <AccessPicker
                locale={locale}
                busy={busy}
                destination={profile.model + ' · ' + server}
                onGrant={(grant) => {
                  setSelection([]);
                  setGeneration((n) => n + 1);
                  setContextOpen(false);
                  update((old) => ({ ...old, access: grant, error: null }));
                  field.current?.focus();
                }}
              />
              <AiWorkspace
                key={generation}
                locale={locale}
                selection={selection}
                onChange={setSelection}
                busy={busy}
              />
            </>
          )}
          {scope && (
            <details className="ai-share">
              <summary>
                {translate(locale, 'ai.selection', {
                  count: String(scope.targets.size),
                })}
              </summary>
              <pre dir="ltr">{scope.payload}</pre>
            </details>
          )}
        </div>
        {access && (
          <button
            type="button"
            className="ai-revoke"
            aria-label={t('ai.revokeAccess')}
            title={
              t('ai.revokeAccess') + ' · ' + profile.model + ' · ' + server
            }
            onClick={() => {
              pending?.stop();
              update((old) => ({ ...old, access: undefined }));
              field.current?.focus();
            }}
          >
            {t(
              access.mode === 'current'
                ? 'ai.projectAccess'
                : access.mode === 'selected'
                  ? 'ai.selectedAccess'
                  : 'ai.allAccess',
            )}
            {access.mode !== 'current' && ' (' + access.ids.length + ')'}
            <Icon name="close" />
          </button>
        )}
        {sequence && !contextOpen && (
          <div className="ai-steps">
            <details open={!!steps && !busy}>
              <summary>
                <span role="status">
                  {t('ai.steps')} · {sequence.index} / {sequence.prompts.length}
                </span>
              </summary>
              <ol>
                {sequence.prompts.map((text, i) => (
                  <li
                    key={i}
                    aria-current={i === sequence.index ? 'step' : undefined}
                  >
                    {sequence.manual?.includes(i)
                      ? t('ai.manualStep') + ' · '
                      : i < sequence.index
                        ? '✓ '
                        : ''}
                    <bdi>
                      {i === sequence.index && !steps?.review ? prompt : text}
                    </bdi>
                  </li>
                ))}
              </ol>
            </details>
            {!busy && (
              <div className="ai-step-buttons">
                {steps && !steps.review && (
                  <StepEditor
                    locale={locale}
                    plan={steps}
                    draft={prompt}
                    onApply={(next) => {
                      setSequence(next);
                      update((old) => ({
                        ...old,
                        draft: next.prompts[next.index],
                        error: errorKey === 'ai.badPlan' ? null : old.error,
                      }));
                    }}
                  />
                )}
                {canRun && (
                  <button
                    type="button"
                    className="button primary"
                    disabled={!prompt.trim() || !!blocked}
                    onClick={() => void send(true)}
                  >
                    {t('ai.runSteps')}
                  </button>
                )}
                {steps?.review && (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      const next = afterStep(
                        steps,
                        steps.prompts[steps.index],
                        'manual',
                        false,
                      );
                      setSequence(next);
                      update((old) => ({
                        ...old,
                        draft: next.prompts[next.index] ?? '',
                      }));
                    }}
                  >
                    {t('ai.nextStep')}
                  </button>
                )}
                <button
                  type="button"
                  className="button"
                  onClick={() => setSequence(undefined)}
                >
                  {t('office.close')}
                </button>
              </div>
            )}
            {canRun && !busy && <p>{t('ai.stepCost')}</p>}
            {steps?.review && !busy && <p>{t('ai.reviewHelp')}</p>}
          </div>
        )}
        {reading && <p role="status">{t('ai.filesReading')}</p>}
        <AiFileList
          files={files}
          busy={busy}
          locale={locale}
          target={name + ' · ' + server}
          onRemove={(file) => {
            setFiles(files.filter((item) => item !== file));
            setError(null);
            field.current?.focus();
          }}
        />
        <div className="ai-composer">
          <textarea
            ref={field}
            aria-label={t('ai.prompt')}
            placeholder={t('ai.prompt')}
            title={t('ai.keys')}
            rows={2}
            dir="auto"
            value={pending ? '' : prompt}
            readOnly={busy || steps?.review}
            maxLength={8192}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && contextOpen) {
                event.preventDefault();
                event.stopPropagation();
                setContextOpen(false);
                return;
              }
              if (
                event.key === 'Enter' &&
                !event.nativeEvent.isComposing &&
                event.keyCode !== 229 &&
                !event.shiftKey &&
                !event.altKey &&
                !event.metaKey &&
                !event.ctrlKey
              ) {
                event.preventDefault();
                if (!event.repeat) void send();
              }
            }}
            onChange={(event) => {
              const draft = event.currentTarget.value;
              if (steps?.auto) setSequence({ ...steps, auto: false });
              update((old) => ({ ...old, draft, stopped: false }));
            }}
          />
          <div className="ai-controls">
            <button
              className="office-tool-button ai-add"
              type="button"
              aria-expanded={contextOpen}
              aria-controls={contextId}
              aria-label={t('ai.context')}
              title={t('ai.context')}
              disabled={busy}
              onClick={() => setContextOpen(!contextOpen)}
            >
              <Icon name={contextOpen ? 'close' : 'plus'} />
              {attachments > 0 && <b>{attachments}</b>}
            </button>
            <input
              ref={picker}
              type="file"
              hidden
              className="ai-file-picker"
              multiple
              accept={acceptedFiles(profile.provider)}
              disabled={busy}
              aria-label={t('ai.filesAdd')}
              onChange={(event) => {
                const chosen = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = '';
                void addFiles(chosen);
              }}
            />
            <button
              type="button"
              className="office-tool-button ai-clip"
              aria-label={t('ai.filesAdd')}
              aria-description={
                files.length
                  ? files.map((item) => item.name).join(', ')
                  : t('ai.filesHint')
              }
              title={[
                t('ai.filesAdd'),
                t('ai.filesHint'),
                t('ai.filesLimit'),
              ].join('\n')}
              disabled={busy || files.length >= 4}
              onClick={() => picker.current?.click()}
            >
              <Icon name="paperclip" />
              {files.length > 0 && <b aria-hidden="true">{files.length}</b>}
            </button>
            {navigation?.assistant && (
              <button
                className="office-tool-button"
                aria-label={t('office.settings')}
                title={t('office.settings')}
                disabled={busy}
                onClick={navigation.assistant.settings}
              >
                <Icon name="settings" />
              </button>
            )}
            <button
              type="button"
              className="office-tool-button"
              aria-label={t('ai.clear')}
              title={t('ai.clear')}
              disabled={
                busy ||
                (!prompt &&
                  !turns.length &&
                  !selection.length &&
                  !files.length &&
                  !attached &&
                  !error)
              }
              onClick={() => {
                update((old) => ({
                  ...old,
                  draft: '',
                  access: undefined,
                  stopped: false,
                  turns: [],
                  error: null,
                  withoutHistory: false,
                }));
                setSequence(undefined);
                setSelection([]);
                setFiles([]);
                setAttach(null);
                setGeneration((n) => n + 1);
                setContextOpen(false);
                setGrantHistory(false);
                field.current?.focus();
              }}
            >
              <Icon name="trash" />
            </button>
            <div className="ai-submit">
              {options.length > 1 && (
                <select
                  className="ai-chat-model"
                  aria-label={t('ai.switchModel')}
                  title={name + ' · ' + profile.model + ' · ' + server}
                  value={profile.provider + ':' + profile.model}
                  disabled={busy}
                  onChange={(event) =>
                    void selectModel(event.currentTarget.value)
                  }
                >
                  {options.map((item) => (
                    <option value={item.id} key={item.id} dir="ltr">
                      {settings.profiles.length > 1
                        ? providerName(locale, item.profile.provider) +
                          ' · ' +
                          item.model
                        : item.model}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="button primary ai-send"
                aria-label={pending ? t('ai.stop') : sendLabel}
                aria-description={profile.model + ' · ' + server}
                title={
                  pending
                    ? t('ai.stop')
                    : sendLabel + ' · ' + profile.model + ' · ' + server
                }
                disabled={
                  !pending &&
                  (busy || !prompt.trim() || !!blocked || steps?.review)
                }
                onKeyDown={preventRepeatedRequest}
                onClick={(event) => {
                  if (event.detail > 1) return;
                  field.current?.focus();
                  if (pending) pending.stop();
                  else void send();
                }}
              >
                {pending ? (
                  <span className="ai-stop" aria-hidden="true" />
                ) : (
                  <Icon name="arrow" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>,
    host,
  );
}
