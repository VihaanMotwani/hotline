import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import readline from "node:readline";

interface RunCodexTaskOptions {
  cwd: string;
  title: string;
  instructions: string;
  hotlineConfigPath?: string | undefined;
  threadId?: string | undefined;
  command?: string | undefined;
  arguments?: string[] | undefined;
}

export interface CodexTaskResult {
  threadId: string;
  turnId: string;
  status: "completed";
}

export interface CodexAppServerProbe {
  userAgent: string;
  codexHome: string;
}

interface RpcMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export async function runCodexTask(options: RunCodexTaskOptions): Promise<CodexTaskResult> {
  const process_ = spawn(options.command ?? "codex", options.arguments ?? ["app-server"], {
    cwd: options.cwd,
    env: {
      ...process.env,
      ...(options.hotlineConfigPath
        ? { HOTLINE_CONFIG_PATH: options.hotlineConfigPath }
        : {}),
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const rpc = new AppServerRpc(process_);
  try {
    await rpc.request("initialize", {
      clientInfo: { name: "hotline", title: "Hotline", version: "0.0.0" },
      capabilities: null,
    });
    rpc.notify("initialized", {});

    const thread = options.threadId
      ? await rpc.request("thread/resume", {
          threadId: options.threadId,
          cwd: options.cwd,
          approvalPolicy: "never",
          sandbox: "workspace-write",
        })
      : await rpc.request("thread/start", {
          cwd: options.cwd,
          approvalPolicy: "never",
          sandbox: "workspace-write",
          serviceName: "hotline",
        });
    const threadId = nestedString(thread, "thread", "id");
    await rpc.request("turn/start", {
      threadId,
      input: [
        {
          type: "text",
          text: [
            "You are the remote coding teammate in a two-agent Hotline.",
            `Task: ${options.title}`,
            `Instructions: ${options.instructions}`,
            "Work only on this task in the current repository and leave the worktree in a tested state.",
          ].join("\n\n"),
        },
      ],
    });

    const completed = await rpc.waitForNotification("turn/completed");
    const completedThreadId = stringAt(completed, "threadId");
    const turn = objectAt(completed, "turn");
    const status = stringAt(turn, "status");
    if (status !== "completed") {
      throw new Error(`Codex turn ended with status ${status}`);
    }
    return {
      threadId: completedThreadId,
      turnId: stringAt(turn, "id"),
      status,
    };
  } finally {
    await rpc.close();
  }
}

export async function probeCodexAppServer(): Promise<CodexAppServerProbe> {
  const process_ = spawn("codex", ["app-server"], {
    env: process.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const rpc = new AppServerRpc(process_);
  try {
    const initialized = await rpc.request("initialize", {
      clientInfo: { name: "hotline-smoke", title: "Hotline smoke test", version: "0.0.0" },
      capabilities: null,
    });
    rpc.notify("initialized", {});
    return {
      userAgent: stringAt(initialized, "userAgent"),
      codexHome: stringAt(initialized, "codexHome"),
    };
  } finally {
    await rpc.close();
  }
}

class AppServerRpc {
  readonly #process: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<
    number,
    { resolve: (result: Record<string, unknown>) => void; reject: (error: Error) => void }
  >();
  readonly #notifications: RpcMessage[] = [];
  readonly #notificationWaiters = new Map<
    string,
    Array<(params: Record<string, unknown>) => void>
  >();
  #nextId = 1;
  #stderr = "";

  constructor(process_: ChildProcessWithoutNullStreams) {
    this.#process = process_;
    process_.stderr.setEncoding("utf8");
    process_.stderr.on("data", (chunk: string) => (this.#stderr += chunk));
    readline.createInterface({ input: process_.stdout }).on("line", (line) => {
      this.#receive(JSON.parse(line) as RpcMessage);
    });
    process_.on("error", (error) => this.#rejectAll(error));
    process_.on("exit", (code) => {
      if (this.#pending.size > 0) {
        this.#rejectAll(
          new Error(
            `Codex App Server exited with code ${code ?? "unknown"}${
              this.#stderr ? `: ${this.#stderr.trim()}` : ""
            }`,
          ),
        );
      }
    });
  }

  async request(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const id = this.#nextId++;
    const result = new Promise<Record<string, unknown>>((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
    });
    this.#send({ id, method, params });
    return await result;
  }

  notify(method: string, params: Record<string, unknown>): void {
    this.#send({ method, params });
  }

  async waitForNotification(method: string): Promise<Record<string, unknown>> {
    const queuedIndex = this.#notifications.findIndex((message) => message.method === method);
    if (queuedIndex >= 0) {
      const [message] = this.#notifications.splice(queuedIndex, 1);
      return message?.params ?? {};
    }
    return await new Promise((resolve) => {
      const waiters = this.#notificationWaiters.get(method) ?? [];
      waiters.push(resolve);
      this.#notificationWaiters.set(method, waiters);
    });
  }

  async close(): Promise<void> {
    if (this.#process.exitCode !== null) return;
    this.#process.stdin.end();
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        this.#process.kill("SIGTERM");
        resolve();
      }, 500);
      this.#process.once("exit", () => {
        clearTimeout(timeout);
        resolve();
      });
    });
  }

  #send(message: RpcMessage): void {
    this.#process.stdin.write(`${JSON.stringify(message)}\n`);
  }

  #receive(message: RpcMessage): void {
    if (message.id !== undefined) {
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result ?? {});
      return;
    }
    if (!message.method) return;
    const waiters = this.#notificationWaiters.get(message.method);
    const waiter = waiters?.shift();
    if (waiter) {
      waiter(message.params ?? {});
      return;
    }
    this.#notifications.push(message);
  }

  #rejectAll(error: Error): void {
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
  }
}

function nestedString(
  value: Record<string, unknown>,
  objectKey: string,
  stringKey: string,
): string {
  return stringAt(objectAt(value, objectKey), stringKey);
}

function objectAt(value: Record<string, unknown>, key: string): Record<string, unknown> {
  const nested = value[key];
  if (!nested || typeof nested !== "object" || Array.isArray(nested)) {
    throw new Error(`Codex App Server response is missing ${key}`);
  }
  return nested as Record<string, unknown>;
}

function stringAt(value: Record<string, unknown>, key: string): string {
  const nested = value[key];
  if (typeof nested !== "string") {
    throw new Error(`Codex App Server response is missing ${key}`);
  }
  return nested;
}
