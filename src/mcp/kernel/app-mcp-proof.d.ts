/* favor-app-mcp 0.5.5 sha256:7907b3fb455cdb28913ef62c517557b1103b8770683c1e5db88a0a316c4d677e. Generated: do not edit. */
export type ChangeRig = ProofApp & {
    rock: MadeUpRock;
    advance(ms: number): void;
    runJob?(): Promise<unknown>;
    websiteSave?(record: string, fields: Fields): Promise<void>;
};
export type ChangeCase = {
    tool: string;
    args: Fields;
    person: string;
    other: string;
    rig(): ChangeRig | Promise<ChangeRig>;
    writes: string[];
    edits: {
        record: string;
        fields: Fields;
    }[];
};
export type ReadCase = {
    tool: string;
    args: Fields;
    person: string;
    rig(): ChangeRig | Promise<ChangeRig>;
};
export declare function proveReads(cases: ReadCase[]): Promise<void>;
export declare function proveChanges(cases: ChangeCase[], options?: {
    stopEarly?: boolean;
}): Promise<{
    scenarios: number;
}>;

declare const MODERN = "2026-07-28";
declare const CONFIRM_PATH = "/connect-ai/confirm/";
declare const isRecord: (value: unknown) => value is Fields;
export type Form = {
    action: string;
    fields: Record<string, string>;
};
export declare function formOf(html: string): Form | null;
export declare function passFor(app: ProofApp, person: string): Promise<string | null>;
export type Rpc = {
    status: number;
    body: {
        result?: Fields;
        error?: {
            code: number;
            message: string;
        };
    } & Fields;
};
export declare function rpc(app: ProofApp, pass: string, method: string, params?: Fields, modern?: boolean): Promise<Rpc>;
export declare const callTool: (app: ProofApp, pass: string, name: string, args: Fields) => Promise<Rpc>;
export type Page = {
    status: number;
    html: string;
    form: Form | null;
    cookie: string;
};
export type Visit = {
    cookie?: string;
    headers?: Record<string, string>;
};
export declare function openPage(app: ProofApp, person: string | null, id: string, visit?: Visit): Promise<Page>;
export type Press = Visit & {
    decision?: string;
    origin?: string | null;
    fields?: Record<string, string>;
};
export declare function pressPage(app: ProofApp, person: string | null, id: string, page: Page, press?: Press): Promise<Page>;

export declare const exampleRig: (kernel: Kernel, redis: ProofRedis) => ChangeRig;
export declare function exampleMatrix(kernel: Kernel, redis: ProofRedis): Matrix;
export declare function exampleCases(kernel: Kernel, redis: ProofRedis): ChangeCase[];
export declare function exampleReads(kernel: Kernel, redis: ProofRedis): ReadCase[];
export declare function proveExample(kernel: Kernel, redis: ProofRedis, options?: {
    stopEarly?: boolean;
}): Promise<void>;


export declare const SPECIAL_PEOPLE: readonly ["no-role", "inactive", "no-rock-record", "other-campus", "role-taken-away"];
export type Outcome = {
    ids: string[];
} | {
    refused: 'hidden' | 'not-found' | 'no-access' | 'rule';
    message?: string;
};
export type MatrixCase = {
    name: string;
    tool: string;
    args: Fields;
    website(role: string): Outcome | Promise<Outcome>;
    ids(data: Fields): string[];
};
export type Matrix = {
    app: ProofApp;
    roles: string[];
    cases: MatrixCase[];
    expected: Record<string, Record<string, Outcome>>;
    notFound?: string;
};
declare function fail(problems: string[]): void;
declare function beyond(a: readonly string[], b: readonly string[]): string[];
export declare function mcpRoleMatrix(matrix: Matrix): Promise<{
    cells: number;
}>;

export type RockEvent = {
    kind: 'read' | 'reread';
    record: string;
    fields: Fields | null;
} | {
    kind: 'write';
    method: string;
    record: string;
    before: Fields | null;
    by: 'change' | 'website';
}
 | {
    kind: 'people';
    people: Recipient[];
} | {
    kind: 'send';
    ids: string[];
}
 | {
    kind: 'other';
    record?: string;
} | {
    kind: 'mark';
    name: string;
} | {
    kind: 'lock' | 'unlock';
    keys: string[];
};
export type MadeUpRock = ReturnType<typeof madeUpRock>;
export declare function madeUpRock(records: Record<string, Fields>, people?: Recipient[]): {
    log: RockEvent[];
    calls: () => number;
    mark: (name: string) => void;
    before(n: number, work: () => unknown): void;
    peek: (record: string) => Fields | null;
    names: () => string[];
    people: () => Recipient[];
    read(record: string): Fields | null;
    reread(record: string, names: string[]): Fields | null;
    write(method: "POST" | "PUT" | "PATCH" | "DELETE", record: string, fields?: Fields): string;
    audience(): Recipient[];
    send(ids: string[]): void;
    other(record: string, fields: Fields): void;
    otherPeople(next: Recipient[]): void;
    lock<T>(keys: string[], work: () => Promise<T>): Promise<{
        held: true;
        value: T;
    } | {
        held: false;
    }>;
    websiteSave(keys: string[], record: string, fields: Fields): Promise<void>;
};

export type Fields = Record<string, unknown>;
export type Recipient = {
    id: string;
    name: string;
    how: 'email' | 'sms' | 'invite';
    when: 'now' | 'later' | 'if it fails';
    why?: string;
    send?: string;
};
export type Kernel = {
    APP: 'connect' | 'runsheet';
    createAppMcp(options: never): unknown;
    assertCallerMayWrite(write: {
        method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
        record: string;
    }): Promise<(made?: string) => void>;
    assertCallerMaySend(people: Recipient[], send?: string): Promise<string[]>;
    ToolInputError: new (message?: string) => Error;
    ToolNotFound: new (message?: string) => Error;
    ToolRefusal: new (message?: string) => Error;
};
export type ProofRedis = {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, options: {
        ttlSeconds: number;
        onlyIfAbsent?: boolean;
    }): Promise<boolean>;
    del(key: string): Promise<number>;
    eval(script: string, keys: string[], args: string[]): Promise<unknown>;
};
export type ProofApp = {
    origin: string;
    mcp(request: Request): Promise<Response>;
    confirm(request: Request, id: string): Promise<Response>;
    signIn: {
        register(request: Request): Promise<Response>;
        authorize(request: Request): Promise<Response>;
        consent(request: Request): Promise<Response>;
        token(request: Request): Promise<Response>;
    };
    signedIn<T>(person: string | null, work: () => Promise<T>): Promise<T>;
    takeRoleAway(person: string): void | Promise<void>;
};
export {};
