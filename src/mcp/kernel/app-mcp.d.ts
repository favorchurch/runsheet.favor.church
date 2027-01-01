/* favor-app-mcp 0.5.9 sha256:68e488da99f6e280d2ff6af052880f74a38e08e6160c6318dddca520de237a2d. Generated: do not edit. */
export declare const CONFIRM_PATH: string;
declare const confirmAddress: (origin: string, id: string) => string;
declare const statusToolName: (app: string) => string;
declare const canAsk: (tool: {
    class: string;
}) => boolean;
export type AskingTool<Session> = McpTool<Session> & ChangeTool<Session>;
export type AskDeps<Session> = {
    ports: AppPorts<Session>;
    store: ChangeStore;
    now(): number;
};
export type NewChange<Session> = {
    tool: AskingTool<Session>;
    args: unknown;
    own: Record<string, unknown>;
    grant: Grant;
    session: Session;
    shown: StoredChange['shown'];
    timeoutMs: number;
    working?(work: Promise<unknown>): void;
};
declare function previewOf<Session>(ports: AppPorts<Session>, call: Pick<NewChange<Session>, 'tool' | 'args' | 'session' | 'timeoutMs' | 'working'> & {
    personId: number;
}): Promise<Preview>;
declare function newChange<Session>(deps: AskDeps<Session>, call: NewChange<Session>): Promise<StoredChange>;
declare function pageQuestion(change: StoredChange, own: Record<string, unknown>, grant: Grant, signed: string, address: string): {
    resultType: string;
    inputRequests: {
        review: {
            method: string;
            params: {
                mode: string;
                message: string;
                url: string;
            };
        };
    };
    requestState: string;
};
declare function questionedChange(requestState: unknown, signed: string, grant: Grant, tool: string, own: Record<string, unknown>): string | null;
export type Answered = {
    loaded: LoadedChange;
    cancelled: boolean;
};
declare function answeredQuestion<Session>(deps: AskDeps<Session>, loaded: LoadedChange, responses: unknown, waitMs: number): Promise<Answered>;
declare function changeStatusTool<Session>(deps: AskDeps<Session>, place: (id: string) => ChangePlace, 
stillOpen: (tool: string) => Promise<boolean>): McpTool<Session>;

export type ConfirmPageOptions<Session> = {
    ports: AppPorts<Session>;
    tools: McpTool<Session>[];
    connections(): Promise<ConnectionList>;
    draw?: (view: ConfirmView) => string;
    signInPath?: string;
    env?: McpEnv;
    now?: () => number;
    log?: LogSink;
    timeoutMs?: number;
    redisTimeoutMs?: number;
    waitMs?: number;
};
export declare function createConfirmPage<Session>(options: ConfirmPageOptions<Session>): (request: Request, id: string) => Promise<Response>;

export declare const MAX_RECORDS = 40;
declare const CLAIM_KEY_ENV = "APP_MCP_CLAIM_KEY";
declare const MIN_CLAIM_KEY_LENGTH = 32;
declare const CLAIM_TTL_SECONDS: number;
declare const CLAIM_WAIT_MS = 3000;
export type Stop = 'differs' | 'unread' | 'not shown' | 'too many';
declare const SENTENCE: {
    reading: string;
    lost: string;
    differs: string;
    unread: string;
    'not shown': string;
    'too many': string;
    twice: string;
    unanswered: string;
    late: string;
    held: string;
    heldThisRun: string;
    someHeld: string;
    unclaimed: string;
    unclaimedThisRun: string;
    someUnclaimed: string;
    stillOn: string;
    notClean: string;
};
export type Claimer = (changeId: string, people: Recipient[]) => Promise<'claimed' | 'unavailable' | 'unanswered' | {
    state: 'already';
    people: Recipient[];
}>;
declare function createClaimer(redis: RedisPort, redisPrefix: string, env?: McpEnv, redisTimeoutMs?: number): Claimer;
type Shown = {
    seen: Seen[];
    creates: string[];
    reread?: AppPorts<unknown>['reread'];
};
export type Hold = {
    kind: 'read' | 'direct' | 'change' | 'approval';
    heldLocks: string[];
    recipients: Recipient[];
    shown?: Shown;
    changeId?: string;
    claim?: Claimer;
    claimTimeoutMs?: number;
    over?: 'ended' | 'abandoned';
    returning?: true;
    closed?: true;
    stop?: Stop;
    tried?: true;
    twice?: true;
    heldChange?: true;
    unclaimed?: true;
    asked: number;
    landed: number;
    written: Set<string>;
    made: Set<string>;
    posted: number;
    done: Set<string>;
    reads: Map<string, Promise<Stop | undefined>>;
    notSent?: Recipient[];
    heldUnshown?: true;
    turnedAway?: Recipient[];
    sent?: Set<string>;
    delivered: Set<string>;
    alreadyClaimed: Set<string>;
    claiming: Set<Promise<void>>;
    unanswered?: Set<Recipient[]>;
};
declare const holdOf: (kind: Hold["kind"], heldLocks?: string[], recipients?: Recipient[], shown?: Shown, approved?: {
    changeId: string;
    claim: Claimer;
}) => Hold;
declare const changeHold: (change: ApprovedChange, reread: AppPorts<unknown>["reread"] | undefined, claim: Claimer) => Hold;
declare const behind: <T>(hold: Hold, work: () => Promise<T>) => Promise<T>;
declare const reading: <T>(work: () => Promise<T>) => Promise<T>;
export declare function heldLocks(): string[];
export declare function assertCallerMayWrite(write: Write): Promise<(made?: string) => void>;
declare const unansweredOf: (hold: Hold) => Set<string>;
declare const untoldOf: (hold: Hold) => Recipient[];
declare const deliveredOf: (hold: Hold) => Recipient[];
declare function waitForClaims(hold: Hold, timeoutMs?: number): Promise<boolean>;
declare const arrivalUnknown: (hold: Hold) => boolean;
declare const toCheck: (hold: Hold) => string;
declare const heldSentence: (hold: Hold) => string;
export declare function assertCallerMaySend(people: Recipient[], send?: string): Promise<string[]>;
declare function runWithApproval<T>(approval: Approval, work: () => Promise<T>, claim: Claimer): Promise<ApprovedRun<T>>;


export type ShownChange = {
    clientName?: string;
    askedAt: number;
    preview: Preview;
    previous?: Preview;
    outcome?: ChangeOutcome;
};
export type ConfirmFields = {
    version: string;
    token: string;
};
export type ConfirmBody = 
{
    state: 'ready' | 'changed' | 'locked';
    change: ShownChange;
    action: string;
    fields: ConfirmFields;
    answerBy: number;
} | {
    state: 'running' | 'done' | 'partly' | 'unsure';
    change: ShownChange;
}
 | {
    state: 'outage';
    action?: string;
    fields?: ConfirmFields;
    unchanged?: true;
} | {
    state: 'refused';
    message?: string;
    unchanged?: true;
}
 | {
    state: 'other' | 'expired' | 'gone' | 'cancelled' | 'loading';
};
export type ConfirmView = {
    app: AppId;
    appAddress: string;
    nonce: string;
} & ConfirmBody;
declare const toldOf: (preview: Preview, notSent: Recipient[]) => Preview;
export declare function drawPlainConfirm(view: ConfirmView): string;

declare const ANSWER_MS: number;
declare const CHANGE_MS: number;
declare const RUN_MS = 90000;
export type ChangeState = 'waiting' | 'changed' | 'running' | 'done' | 'partly' | 'unsure' | 'cancelled' | 'refused';
export type ShownState = ChangeState | 'expired';
export type StoredChange = {
    id: string;
    rev: number;
    app: AppId;
    environment: string;
    origin: string;
    personId: number;
    personIds: number[];
    sub: string;
    grantId: string;
    grantCreatedAt: number;
    clientId: string;
    clientName: string;
    checked?: boolean;
    tool: string;
    args: Record<string, unknown>;
    preview: Preview;
    version: string;
    previous?: Preview;
    state: ChangeState;
    shown: 'card' | 'question' | 'link';
    createdAt: number;
    shownAt?: number;
    runStartedAt?: number;
    yes?: {
        personId: number;
        at: number;
        version: string;
        press: string;
    };
    outcome?: ChangeOutcome;
};
declare const newChangeId: () => string;
declare const isChangeId: (id: unknown) => id is string;
declare function normalPreview(preview: Preview): Preview;
declare const versionOf: (tool: string, args: Record<string, unknown>, preview: Preview) => string;
declare const answerBy: (change: StoredChange) => number;
declare const isWaiting: (state: ShownState) => boolean;
declare function stateOf(change: StoredChange, now: number): ShownState;
export type LoadedChange = {
    raw: string;
    change: StoredChange;
};
export type ConfirmForm = {
    change: string;
    version: string;
    personId: number;
    sub: string;
    browser: string;
    may: 'confirm' | 'cancel';
};
declare function changeStore(ports: Pick<AppPorts<unknown>, 'app' | 'environment' | 'origin' | 'redis' | 'redisPrefix'>, now: () => number): {
    add(change: StoredChange): Promise<void>;
    load(id: string): Promise<LoadedChange | null>;
    save(from: LoadedChange, next: StoredChange, used?: string): Promise<LoadedChange | null>;
    putForm(token: string, form: ConfirmForm, until: number): Promise<void>;
    readForm(token: string): Promise<ConfirmForm | null>;
};
export type ChangeStore = ReturnType<typeof changeStore>;
declare function waitForChange(store: ChangeStore, from: LoadedChange, now: () => number, through: (state: ShownState) => boolean, ms: number): Promise<LoadedChange>;
declare function changeLine(change: StoredChange, tool: {
    step: number;
    class: ToolClass;
} | undefined, outcome: RecordOutcome, now: number, requestId: string): RecordLine;

export type PreviewItem = {
    title: string;
    detail?: string;
};
export type PreviewList = {
    kind: 'do' | 'archive' | 'delete' | 'remove';
    items: PreviewItem[];
    heading?: {
        ahead: string;
        done: string;
        asked: string;
    };
};
export type PreviewEdit = {
    what: string;
    field: string;
    before: string;
    after: string;
};
export type Preview = {
    summary: string;
    lines: string[];
    recipients: Recipient[];
    count: number;
    seen: Seen[];
    creates: string[];
    edits?: PreviewEdit[];
    lists?: PreviewList[];
    unreachable?: {
        name: string;
        why: string;
    }[];
    recap?: string;
    warning?: string;
    targets?: Record<string, number>;
};
export type ChangeTool<Session, Args = any, Result = any> = {
    preview(args: Args, context: ToolContext<Session>): Promise<Preview>;
    locks(args: Args, seen: Seen[]): string[];
    ownCheck?: boolean;
    apply(args: Args, context: ToolContext<Session>, change: ApprovedChange): Promise<Result>;
    readBack(args: Args, result: Result): Promise<'as asked' | 'different' | 'unknown'>;
};
export type ChangeOutcome = {
    done?: PreviewItem[];
    notDone?: PreviewItem[];
    notSent?: Recipient[];
    sent?: Recipient[];
    someSent?: true;
    maybeSent?: true;
    held?: boolean;
    rest?: string;
    message?: string;
};

export type ChangePlace = {
    app: string;
    address: string;
    statusTool: string;
};
declare function previewAnswer(change: StoredChange, place: ChangePlace): ToolAnswer;
declare function stateAnswer(change: StoredChange, state: ShownState, place: ChangePlace): ToolAnswer;

declare const BUSY = "Someone is changing this right now. Nothing was changed. Try again in a moment.";
declare const NO_LOCKS = "This cannot be changed through an assistant just now. Nothing was changed. Try again in a moment.";
export type WriteRun<Session> = {
    ports: AppPorts<Session>;
    session: Session;
    tool: McpTool<Session>;
    args: unknown;
    change?: ApprovedChange;
    hold?: Hold;
    deadline?: number;
};
declare function lockKeys(tool: object, args: unknown, seen: Seen[]): string[];
export type Locked<T> = {
    state: 'ran';
    value: T;
} | {
    state: 'busy';
} | {
    state: 'down';
};
declare function underLocks<T>(ports: Pick<AppPorts<unknown>, 'lock'>, keys: string[], work: () => Promise<T>): Promise<Locked<T>>;
declare function runWrite<Session, T>(write: WriteRun<Session>, work: () => Promise<T>): Promise<T>;

export type AppId = 'connect' | 'runsheet';
export type Grant = {
    id: string;
    personId: number;
    personIds: number[];
    sub: string;
    clientId: string;
    clientName: string;
    checked?: boolean;
    scopes: ('read' | 'write')[];
    caps?: {
        ui?: boolean;
        url?: boolean;
    };
    createdAt: number;
    lastUsedAt: number;
};
export type RedisReply = number | string | null | RedisReply[];
export type RedisPort = {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, options: {
        ttlSeconds: number;
        onlyIfAbsent?: boolean;
    }): Promise<boolean>;
    del(key: string): Promise<number>;
    eval(script: string, keys: string[], args: string[]): Promise<RedisReply>;
};
export type Seen = {
    record: string;
    fields: Record<string, unknown>;
    title?: string;
};
export type Recipient = {
    id: string;
    name: string;
    how: 'email' | 'sms' | 'invite';
    when: 'now' | 'later' | 'if it fails';
    why?: string;
    send?: string;
};
export type ApprovedChange = {
    id: string;
    seen: Seen[];
    creates: string[];
    recipients: Recipient[];
    heldLocks: string[];
};
export type Write = {
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    record: string;
};
export type Approval = {
    changeId: string;
    recipients: Recipient[];
    version: string;
    versionNow(): Promise<string>;
};
export type ApprovedRun<T> = {
    done: true;
    value: T;
} | {
    done: false;
    why: string;
};
export type Authentication = {
    ok: true;
    grant: Grant;
} | {
    ok: false;
    why: 'no-pass' | 'outage';
};
export type SignIn = {
    authenticate(request: Request): Promise<Authentication>;
    saveCaps(grantId: string, caps: NonNullable<Grant['caps']>): Promise<void>;
};
export type AppPorts<Session> = {
    app: AppId;
    origin: string;
    redis: RedisPort;
    environment: 'production' | 'preview' | 'development';
    redisPrefix: string;
    browserPerson(): Promise<{
        personId: number;
        personIds: number[];
        sub: string;
        name: string;
        email?: string;
        campus?: string;
    } | null>;
    resolve(grant: Grant, fresh: boolean): Promise<{
        ok: true;
        session: Session;
    } | {
        ok: false;
        why: 'no-access' | 'outage';
    }>;
    run<T>(session: Session, work: () => Promise<T>, opts?: {
        fresh?: boolean;
        writes?: boolean;
        change?: ApprovedChange;
    }): Promise<T>;
    lock<T>(keys: string[], work: () => Promise<T>): Promise<{
        held: true;
        value: T;
    } | {
        held: false;
    }>;
    reread(record: string, fields: string[]): Promise<Record<string, unknown> | null>;
};

export type FrontMatter = {
    ok: true;
    fields: Record<string, string>;
} | {
    ok: false;
    why: string;
};
declare function readFrontMatter(text: string): FrontMatter;
declare function toolsIn(value: string): string[];


declare function serverInstructions(app: string, text: string, withGuides: boolean): string;

export type GuideSource = {
    path: string;
    text: string;
};
export type Guide = {
    name: string;
    uri: string;
    description: string;
    tools: readonly string[];
    frontmatter: Record<string, string>;
    text: string;
    digest: string;
    size: number;
};
declare const SKILLS_EXTENSION = "io.modelcontextprotocol/skills";
declare const skillUri: (app: string, name: string) => string;
export declare function checkGuides(guides: readonly GuideSource[], tools: readonly string[]): Guide[];
declare const guideResource: (guide: Guide) => Record<string, unknown>;
declare function skillEntry(guide: Guide): Record<string, unknown>;

declare const guideToolName: (app: string) => string;
declare function visibleGuides(guides: readonly Guide[], sees: (name: string) => boolean): Guide[];
declare function guideTool<Session>(app: string, title: string, guides: readonly Guide[]): McpTool<Session>;

export type AppMcpOptions<Session> = Omit<McpHandlerOptions<Session>, 'signIn'> & {
    draw?: SignInOptions['draw'];
    drawConfirm?: (view: ConfirmView) => string;
    signInPath?: string;
    signOutPath?: string;
    testPerson?: SignInOptions['testPerson'];
    deadlineMs?: number;
    store?: SignInStore;
    documents?: DocumentNetwork;
};
export type AppMcp = {
    mcp(request: Request): Promise<Response>;
    confirm(request: Request, id: string): Promise<Response>;
    signIn: SignInServer;
    runWithApproval<T>(approval: Approval, work: () => Promise<T>): Promise<ApprovedRun<T>>;
};
export declare function createAppMcp<Session>(options: AppMcpOptions<Session>): AppMcp;

export declare const MODERN_VERSION = "2026-07-28";
export declare const LEGACY_VERSIONS: readonly string[];
export declare const SERVED_VERSIONS: readonly string[];
export type McpHandlerOptions<Session> = {
    ports: AppPorts<Session>;
    signIn: SignIn;
    tools: McpTool<Session>[];
    instructions: string;
    version: string;
    notFound?: string;
    env?: McpEnv;
    now?: () => number;
    log?: LogSink;
    timeoutMs?: number;
    redisTimeoutMs?: number;
    screens?: Screen[];
    guides?: GuideSource[];
    waitMs?: number;
};
export declare const unauthorizedChallenge: (origin: string) => string;
export declare function createMcpHandler<Session>(options: McpHandlerOptions<Session>): (request: Request) => Promise<Response>;


declare class TimedOut extends Error {
}
declare function within<T>(work: Promise<T>, ms: number): Promise<T>;
declare function timed(redis: RedisPort, ms: number): RedisPort;
export type RateLimit = {
    bucket: string;
    max: number;
    seconds: number;
};
declare const personLimit: (personId: number) => RateLimit;
declare const changeLimits: (personId: number) => RateLimit[];
export declare const previewLimit: (personId: number) => RateLimit;
export declare function takeLimits(redis: RedisPort, redisPrefix: string, limits: RateLimit[]): Promise<{
    ok: true;
} | {
    ok: false;
    retryAfter: number;
}>;
declare const PERSON_RUNS = 4;
declare function takePlace(redis: RedisPort, redisPrefix: string, personId: number, run: string, seconds: number, until: number): Promise<boolean>;
declare function keepPlace(redis: RedisPort, redisPrefix: string, personId: number, run: string, seconds: number): Promise<void>;
declare function leavePlace(redis: RedisPort, redisPrefix: string, personId: number, run: string): Promise<void>;
declare const digest: (value: unknown) => string;
export type Edit = {
    claim: string;
    digest: string;
};
export type Claim = {
    state: 'mine';
} | {
    state: 'running';
    claim: string;
} | {
    state: 'done';
    value: string;
} | {
    state: 'ended';
};
declare function claimOnce(redis: RedisPort, at: string, edit: Edit, seconds: number, waitingFor?: string): Promise<Claim>;
declare function endOnce(redis: RedisPort, at: string, edit: Edit, state: 'saved' | 'refused' | 'released', value: string, seconds: number): Promise<void>;
declare function takeEdit(redis: RedisPort, at: string, edit: Edit, seconds: number, until: number): Promise<{
    mine: true;
} | {
    mine: false;
    value: string | null;
}>;
declare function signer(redis: RedisPort, redisPrefix: string): Promise<string>;
export type CursorOwner = {
    personId: number;
    tool: string;
    args: string;
};
declare function sealCursor(signed: string, owner: CursorOwner, position: string): string;
declare function openCursor(signed: string, owner: CursorOwner, cursor: string): string | null;

export type RecordOutcome = 'done' | 'refused' | 'unsure' | 'failed' | 'waiting' | 'changed' | 'partly' | 'cancelled';
export type RecordLine = {
    tag: 'app-mcp';
    kind: 'message' | 'change';
    at: string;
    app: AppId;
    env: string;
    requestId: string;
    method?: string;
    tool?: string;
    step?: number;
    class?: ToolClass;
    outcome: RecordOutcome;
    status?: number;
    personId?: number;
    grantId?: string;
    client?: string;
    changeId?: string;
    repeat?: boolean;
    targets?: Record<string, number>;
    rockCalls?: number;
    shown?: 'card' | 'question' | 'link';
    version?: string;
    told?: {
        approved: number;
        sent?: number;
    };
    ms?: number;
};
declare function keepChange(redis: RedisPort, redisPrefix: string, line: RecordLine): Promise<void>;
export type LogSink = (line: string) => void | Promise<unknown>;
declare function writeLine(log: LogSink, line: RecordLine): void;
declare function endChange(redis: RedisPort, redisPrefix: string, log: LogSink, line: RecordLine): Promise<void>;
export declare function readChanges(redis: RedisPort, redisPrefix: string, month: string): Promise<RecordLine[]>;
declare const clientLabel: (name: string, checked?: boolean) => string;
declare function countsOnly(targets: unknown): Record<string, number> | undefined;

export type Screen = {
    uri: string;
    name: string;
    html: string;
    shows(tool: {
        name: string;
        class: ToolClass;
        paged?: boolean;
    }): boolean;
};

export type McpEnv = Record<string, string | undefined>;
export type ClosedSwitch = {
    all?: boolean;
    steps?: number[];
    tools?: string[];
};
export type OpenState = {
    mode: 'off' | 'testers' | 'on';
    testers: Set<number>;
    steps: Set<number>;
    closedTools: Set<string>;
};
export type OpenScopes = {
    ok: true;
    scopes: Grant['scopes'];
} | {
    ok: false;
    off?: true;
};
type Who = Pick<Grant, 'personId' | 'personIds'>;
export declare function readSwitch(redis: RedisPort, redisPrefix: string): Promise<{
    ok: true;
    closed: ClosedSwitch;
} | {
    ok: false;
}>;
export declare function writeSwitch(redis: RedisPort, redisPrefix: string, closed: ClosedSwitch): Promise<void>;
declare function openState(env: McpEnv, closed: ClosedSwitch): OpenState;
declare const isOpen: (tool: {
    name: string;
    step: number;
}, state: OpenState) => boolean;
declare function admits(state: OpenState, person: Who): boolean;
export declare function createOpenScopes(ports: {
    redis: RedisPort;
    redisPrefix: string;
}, env?: McpEnv): (person?: Who) => Promise<OpenScopes>;

export type ToolClass = 'read' | 'edit' | 'bulk' | 'access' | 'setting' | 'delete' | 'email';
export type JsonSchema = Record<string, unknown>;
export type ToolContext<Session> = {
    session: Session;
    personId: number;
    page?: {
        limit: number;
        after: string | null;
    };
    sees?: (name: string) => boolean;
};
export type ToolAnswer = {
    text: string;
    data: Record<string, unknown>;
    screen: Record<string, unknown>;
    next?: string;
    record?: {
        targets?: Record<string, number>;
        rockCalls?: number;
    };
};
type ToolShape<Session, Args> = {
    name: string;
    title: string;
    description: string;
    step: number;
    inputSchema: JsonSchema;
    outputSchema?: JsonSchema;
    paged?: boolean;
    visibleTo(session: Session): boolean;
    parse(raw: Record<string, unknown>): Args;
};
type RunsAtOnce<Session, Args> = {
    run(args: Args, context: ToolContext<Session>): Promise<ToolAnswer>;
};
export type McpTool<Session, Args = any> = ToolShape<Session, Args> & (({
    class: 'read';
} & RunsAtOnce<Session, Args>)
 | ({
    class: 'edit';
    locks?(args: Args, seen: []): string[];
} & RunsAtOnce<Session, Args>)
 | ({
    class: 'bulk';
    count(args: Args): number;
} & RunsAtOnce<Session, Args> & ChangeTool<Session, Args>)
 | ({
    class: 'access' | 'setting' | 'delete' | 'email';
} & ChangeTool<Session, Args>));
export type DirectTool<Session> = McpTool<Session> & RunsAtOnce<Session, unknown>;
export declare class ToolInputError extends Error {
}
export declare class ToolRefusal extends Error {
}
export declare class ToolNotFound extends Error {
}
declare const MAX_TEXT = 20000;
export declare const PAGE_DEFAULT = 25;
export declare const PAGE_MAX = 100;
declare const isRecord: (value: unknown) => value is Record<string, unknown>;
export declare function dateRange(from: string, to: string): {
    from: string;
    to: string;
};
declare function inputSchemaOf(tool: {
    inputSchema: JsonSchema;
    paged?: boolean;
}): JsonSchema;
declare function unknownField(schema: unknown, value: unknown, path?: string): string | undefined;
declare function checkTools<Session>(app: string, tools: McpTool<Session>[]): McpTool<Session>[];
declare function listing<Session>(tool: McpTool<Session>, screens?: Screen[]): Record<string, unknown>;
declare function capText(text: string, tail: string, note: string, max?: number): string;

declare function drawConfirmScreen(look: Look, view: ConfirmView): string;

type Ask = Extract<ConsentView, {
    state: 'ask';
}>;
export type ConsentScreen = (Ask & {
    busy?: boolean;
}) | Exclude<ConsentView, Ask> | {
    state: 'allowed' | 'cancelled';
    clientName?: string;
    checked?: boolean;
};
declare function drawConsentScreen(look: Look, view: ConsentScreen, nonce: string): string;

declare const asHtml: (value: string) => string;
declare const typed: (value: string) => string;
declare const ICONS: {
    archive: string[];
    bad: string[];
    calendar: string[];
    chat: string[];
    check: string[];
    clock: string[];
    envelope: string[];
    eye: string[];
    info: string[];
    none: string[];
    open: string[];
    pencil: string[];
    plug: string[];
    right: string[];
    shield: string[];
    spin: string[];
    swap: string[];
    trash: string[];
    warn: string[];
    x: string[];
};
export type IconName = keyof typeof ICONS;
declare const screenIcon: (name: IconName, className?: string) => string;
declare const isWebAddress: (address: string | undefined) => address is string;
declare const link: (href: string, className: string, inner: string) => string;
export type ButtonKind = '' | 'fm-primary' | 'fm-danger';
declare const linkButton: (href: string, label: string, className?: string) => string;
declare function decisionButton(value: 'allow' | 'cancel' | 'confirm', label: string, kind: ButtonKind, busy?: string, sending?: boolean): string;
declare const postForm: (action: string, fields: Record<string, string>, buttons: string, one?: boolean) => string;
declare const pageNote: (tone: "" | "warn" | "bad" | "ok", icon: IconName, inner: string, role?: string) => string;
declare const pageTitle: (text: string) => string;
declare const pageLead: (text: string) => string;
declare const pair: (look: Look, unknown?: boolean) => string;
export type PageParts = {
    title: string;
    nonce: string;
    body: string;
    wide?: boolean;
    result?: boolean;
    policy?: boolean;
    refresh?: number;
};
declare function screenPage(look: Look, parts: PageParts): string;

export type AppScreens = {
    consent(view: ConsentView): string;
    confirm(view: ConfirmView): string;
    views: Screen[];
};
declare function appScreens(app: AppId): AppScreens;

export type Look = {
    app: string;
    pageCss: string;
    pageTop: string;
    pageFoot: string;
    appIcon: string;
    favorLogo: string;
    cardCss: string;
    listCss: string;
    words: {
        sees: string;
        changes: string;
        sends: string;
        where: string;
        noAccess: string;
        noAccessTip: string;
    };
};

declare const PAGE_CSS_BASE = "\n*,*::before,*::after{box-sizing:border-box}\nh1,h2,p,ul{margin:0;padding:0}ul{list-style:none}\n.fm-vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}\n.fm-ic{width:20px;height:20px;flex:none}.fm-ic-s{width:16px;height:16px;flex:none}\n.fm-card[data-wide]{max-width:640px;text-align:left;gap:24px}\n.fm-btn[aria-disabled=true]{opacity:.5;cursor:not-allowed}\n.fm-actions{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-top:8px}\n.fm-actions[data-one]{grid-template-columns:minmax(0,1fr)}\n.fm-busy{display:none;align-items:center;gap:8px}\n[aria-busy=true] .fm-idle{display:none}[aria-busy=true] .fm-busy{display:inline-flex}\n.fm-pair{display:flex;align-items:center;justify-content:center;gap:12px;margin-bottom:8px}\n.fm-tile-asst svg{width:24px;height:24px}\n.fm-pair-link{color:var(--muted);width:20px;height:20px}\n.fm-note>div{min-width:0}\n.fm-who-t{min-width:0;flex:1}\n.fm-who-c{font-weight:400;font-size:13px;color:var(--muted);margin-left:4px;white-space:nowrap}\n.fm-who-m{display:block;font-size:13px;line-height:1.45;color:var(--muted)}\n.fm-can{text-align:left}\n.fm-list{display:grid;gap:12px}\n.fm-list li{display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:start}\n.fm-li-s{display:block;font-size:13px;line-height:1.45;color:var(--muted);text-wrap:pretty}\n.fm-fine{font-size:13px;line-height:1.45;color:var(--muted);text-align:left;text-wrap:pretty}\n.fm-done{display:flex;justify-content:center;color:var(--ok)}.fm-done svg{width:48px;height:48px}\n.fm-meta{display:flex;align-items:center;gap:12px;font-size:13px;line-height:1.45;color:var(--muted)}\n.fm-head{display:grid;gap:8px}\n.fm-sec{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}\n.fm-ba-head,.fm-ba-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 8px}\n.fm-ba-what{grid-column:1/-1;font-size:13px;line-height:1.45;color:var(--muted);margin-bottom:4px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}\n.fm-empty{font-weight:400;color:var(--muted)}\n.fm-items[data-tone=bad] .fm-ic{color:var(--bad)}.fm-items[data-tone=ok] .fm-ic{color:var(--ok)}.fm-items[data-tone=warn] .fm-ic{color:var(--warn)}\n.fm-items small{display:block;font-size:13px;color:var(--muted)}\n.fm-end .fm-actions{margin-top:4px}\n.fm-by{font-size:13px;color:var(--muted);line-height:1.45}\n";

declare const PAGE_SCRIPT: string;

declare const VIEW_SCRIPT: string;

declare function viewHtml(look: Look): string;
declare function viewScreens(look: Look, app: AppId): Screen[];

export declare const isAppPass: (request: Request) => boolean;
export declare function authenticatePass(context: SignInContext, request: Request): Promise<Authentication>;
export declare function saveGrantCaps(context: SignInContext, grantId: string, caps: NonNullable<Grant['caps']>): Promise<void>;
export type Connection = Pick<Grant, 'id' | 'clientName' | 'scopes' | 'createdAt' | 'lastUsedAt'> & {
    checked: boolean;
    sendsTo?: string;
};
export type ConnectionList = {
    ok: true;
    connections: Connection[];
} | {
    ok: false;
    why: 'signed-out' | 'outage';
};
export type Disconnection = {
    ok: true;
} | {
    ok: false;
    why: 'refused' | 'signed-out' | 'not-found' | 'outage';
};
export declare function listConnections(context: SignInContext): Promise<ConnectionList>;
export declare function endOwnConnection(context: SignInContext, grantId: string, headers: Headers): Promise<Disconnection>;

export declare function isPublicAddress(address: string): boolean;
export declare function callerAddressKey(headers: Headers): string;

export declare const AUTHORIZE_PATH = "/api/mcp-auth/authorize";
export declare const CONSENT_PATH = "/connect-ai/allow";
export type StoredCode = Pick<Grant, 'personId' | 'personIds' | 'sub' | 'clientId' | 'clientName' | 'checked' | 'scopes'> & Pick<SignInContext, 'app' | 'environment' | 'resource'> & {
    grantId: string;
    redirectUri: string;
    challenge: string;
    expiresAt: number;
};
export declare const codeKey: (code: string) => string;
export declare const codeGrantKey: (code: string) => string;
export declare function consentAnswer(context: SignInContext, status: number, view: ConsentView): Response;
export declare function answerAuthorize(context: SignInContext, request: Request): Promise<Response>;
export declare function answerConsent(context: SignInContext, request: Request): Promise<Response>;

export type AssistantClient = {
    name: string;
    redirectUris: string[];
};
export declare const showsCodeToPerson: (redirectUri: string) => boolean;
export declare const KNOWN_ASSISTANTS: readonly {
    name: string;
    callbacks: readonly string[];
    documents: readonly string[];
    callbacksOnly?: true;
}[];
export declare function knownAssistantName(clientId: string, redirectUri: string): string | null;
export declare function loopbackRedirectKey(uri: string): string | null;
export declare function sendsToWords(redirectUri: string): string;
export declare function isAllowedRedirect(uri: string): boolean;
export declare function redirectMatches(registered: readonly string[], requested: string): boolean;
export declare function cleanClientName(value: unknown): string;
export declare function documentClientUrl(clientId: string): URL | null;
export declare const REGISTRATION_TTL_SECONDS: number;
export declare const UNUSED_REGISTRATION_TTL_SECONDS: number;
export declare const registeredClientKey: (clientId: string) => string;
export declare function findAssistantClient(context: SignInContext, clientId: string): Promise<AssistantClient | null>;

export type BrowserPerson = NonNullable<Awaited<ReturnType<AppPorts<unknown>['browserPerson']>>> & {
    email?: string;
    campus?: string;
};
export type OpenScopesReader = (person?: Pick<Grant, 'personId' | 'personIds'>) => Promise<{
    ok: true;
    scopes: Grant['scopes'];
} | {
    ok: false;
    off?: true;
}>;
export type SignInContext = {
    app: AppPorts<unknown>['app'];
    environment: AppPorts<unknown>['environment'];
    origin: string;
    resource: string;
    store: SignInStore;
    now(): number;
    openScopes: OpenScopesReader;
    browserPerson(): Promise<BrowserPerson | null>;
    access(grant: Grant): Promise<{
        ok: true;
    } | {
        ok: false;
        why: 'no-access' | 'outage';
    }>;
    documents: DocumentNetwork;
    draw(view: ConsentView): string;
    signInPath: string;
    signOutPath?: string;
    env: Record<string, string | undefined>;
    testPerson?: (personId: number) => Promise<TestPerson | null>;
    deadlineMs: number;
};
export declare const grantableScopes: (asked: readonly string[], open: readonly string[]) => Grant["scopes"];
export declare const isThisResource: (context: SignInContext, resource: string) => boolean;
export declare function signInDeadline<T>(milliseconds: number, work: Promise<T>): Promise<T>;

export type DocumentAddress = {
    address: string;
    family: number;
};
export type DocumentResponse = {
    status: number;
    cacheControl?: string;
    body: AsyncIterable<Uint8Array> & {
        destroy?(): void;
    };
};
export type DocumentNetwork = {
    resolve(hostname: string): Promise<DocumentAddress[]>;
    send(url: URL, address: DocumentAddress, signal: AbortSignal): Promise<DocumentResponse>;
};
export declare const nodeDocumentNetwork: DocumentNetwork;
export declare const DOCUMENT_MAX_BYTES: number;
export declare const DOCUMENT_TIMEOUT_MS = 5000;
export declare function fetchClientDocument(url: URL, network: DocumentNetwork): Promise<{
    text: string;
    cacheControl?: string;
} | null>;

export declare const ACCESS_PASS_MS: number;
export declare const REFRESH_IDLE_MS: number;
export declare const GRANT_TOTAL_MS: number;
export declare const REUSE_GRACE_MS: number;
export declare const SIGNED_IN_MS: number;
export type StoredGrant = Omit<Grant, 'caps' | 'lastUsedAt'> & {
    refreshedAt: number;
    sendsTo?: string;
    refreshHash: string;
    recent: [hash: string, replacedAt: number][];
};
export declare const grantKey: (id: string) => string;
export declare const endedKey: (id: string) => string;
export declare const accessKey: (pass: string) => string;
export declare const refreshKey: (pass: string) => string;
export declare const newPass: (context: SignInContext, kind: "at" | "rt") => string;
export declare function hasPassShape(context: SignInContext, kind: 'at' | 'rt', value: string): boolean;
export declare const hasAnyAppPassShape: (value: string) => boolean;
export declare const ownerKeys: ({ personId, sub }: Pick<Grant, "personId" | "sub">) => string[];
export declare const isOwnGrant: (person: Pick<Grant, "personId" | "sub">, grant: Pick<Grant, "personId" | "sub">) => boolean;
export declare const listGrant: (grant: Pick<Grant, "id" | "personId" | "sub">) => StoreWrite[];
export type WebsiteSignIn = Pick<Grant, 'personId' | 'personIds' | 'sub'>;
export declare function keepSignIn(context: SignInContext, { sub, personId, personIds }: WebsiteSignIn): Promise<void>;
export declare const grantEnd: (grant: StoredGrant) => number;
export declare const secondsUntil: (context: SignInContext, time: number) => number;
export declare function readStoredGrant(context: SignInContext, id: string): Promise<{
    raw: string;
    grant: StoredGrant;
} | null>;
export declare function endGrant(context: SignInContext, id: string): Promise<void>;
export declare function issuePasses(context: SignInContext, grant: StoredGrant, refresh: string): {
    writes: StoreWrite[];
    answer(): Response;
};

export declare function signInJson(status: number, body: unknown, headers?: Record<string, string>): Response;
export declare const signInError: (status: number, error: string, description: string, headers?: Record<string, string>) => Response;
export declare const connectAgain: (app: AppId) => string;
export declare const signInUnavailable: (retrySeconds?: number) => Response;
export declare const methodNotAllowed: (allow: string) => Response;
export declare function readLimitedBody(request: Request, limit: number): Promise<string | null>;
export declare function readForm(request: Request): Promise<URLSearchParams | null>;
export declare const repeatsParameter: (params: URLSearchParams) => boolean;
export declare function overLimit(context: SignInContext, request: Request, kind: string, limit: number, windowSeconds: number, retrySeconds?: number): Promise<Response | null>;

export type SignInOptions = {
    openScopes: OpenScopesReader;
    draw?: (view: ConsentView) => string;
    signInPath?: string;
    signOutPath?: string;
    testPerson?: (personId: number) => Promise<TestPerson | null>;
    env?: Record<string, string | undefined>;
    store?: SignInStore;
    now?: () => number;
    documents?: DocumentNetwork;
    deadlineMs?: number;
};
export type SignInServer = SignIn & {
    protectedResourceMetadata(request: Request): Promise<Response>;
    authorizationServerMetadata(request: Request): Promise<Response>;
    authorize(request: Request): Promise<Response>;
    consent(request: Request): Promise<Response>;
    token(request: Request): Promise<Response>;
    register(request: Request): Promise<Response>;
    revoke(request: Request): Promise<Response>;
    testPass(request: Request): Promise<Response>;
    connections(): Promise<ConnectionList>;
    disconnect(grantId: string, headers: Headers): Promise<Disconnection>;
    signedIn(person: WebsiteSignIn): Promise<void>;
    challenge(): string;
};
export declare function createSignIn<Session>(ports: AppPorts<Session>, options: SignInOptions): SignInServer;

export type ConsentPerson = {
    personName?: string;
    personEmail?: string;
    campus?: string;
};
export type ConsentView = (ConsentPerson & {
    state: 'ask';
    app: AppId;
    clientName: string;
    checked: boolean;
    redirectUri: string;
    scopes: Grant['scopes'];
    personName: string;
    action: string;
    fields: {
        request: string;
        token: string;
    };
    switchHref?: string;
})
 | (ConsentPerson & {
    state: 'refused' | 'expired' | 'no-access' | 'unavailable' | 'off';
    clientName?: string;
    checked?: boolean;
    backHref?: string;
    retryHref?: string;
    switchHref?: string;
});
export declare function drawPlainConsent(view: ConsentView): string;

export declare const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource/mcp";
export declare function signInChallenge(origin: string): string;
export declare const answerResourceMetadata: (context: SignInContext, request: Request) => Promise<Response>;
export declare const answerServerMetadata: (context: SignInContext, request: Request) => Promise<Response>;
export declare function answerRegister(context: SignInContext, request: Request): Promise<Response>;

export declare const randomSecret: () => string;
export declare const secretHash: (value: string) => string;
export declare const sameSecret: (a: string, b: string) => boolean;
export declare const pkceS256: (verifier: string) => string;

export type StoreWrite = {
    op: 'put';
    key: string;
    value: string;
    ttlSeconds: number;
} | {
    op: 'del';
    key: string;
} | {
    op: 'add';
    key: string;
    member: string;
    ttlSeconds: number;
} | {
    op: 'remove';
    key: string;
    member: string;
};
export type StoreGuard = {
    key: string;
    equals: string | null;
};
export type SignInStore = {
    get(key: string): Promise<string | null>;
    put(key: string, value: string, ttlSeconds: number): Promise<void>;
    take(key: string): Promise<string | null>;
    count(key: string, windowSeconds: number): Promise<number>;
    members(key: string): Promise<string[]>;
    time(): Promise<number>;
    commit(guard: StoreGuard | null, writes: StoreWrite[], notAfter?: number): Promise<boolean>;
};
export declare function redisStore(redis: RedisPort, prefix: string): SignInStore;
export type MemoryStore = SignInStore & {
    dump(): [string, string | string[]][];
};
export declare function memoryStore(clock?: () => number): MemoryStore;

export type TestPerson = {
    sub: string;
    lastName: string;
};
export declare const testPassNotFound: () => Response;
export declare function answerTestPass(context: SignInContext, request: Request): Promise<Response>;

export declare const TOKEN_RETRY_SECONDS = 5;
export declare function answerToken(context: SignInContext, request: Request): Promise<Response>;
export declare function answerRevoke(context: SignInContext, request: Request): Promise<Response>;

export declare const APP: "runsheet";
export {};
