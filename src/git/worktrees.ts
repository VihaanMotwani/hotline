import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);

interface PrepareTaskWorktreeOptions {
  repositoryRoot: string;
  memberName: string;
  taskId: string;
}

interface IntegrateTaskWorktreeOptions {
  repositoryRoot: string;
  worktree: TaskWorktree;
  taskId: string;
  verificationCommand?: string[] | undefined;
}

export interface IntegrationResult {
  branch: string;
  commit: string;
  integrationBranch: "hotline/integration";
}

export interface TaskWorktree {
  directory: string;
  branch: string;
  baseCommit: string;
}

export async function prepareTaskWorktree(
  options: PrepareTaskWorktreeOptions,
): Promise<TaskWorktree> {
  await git(options.repositoryRoot, ["rev-parse", "--show-toplevel"]);
  const baseCommit = (await gitOutput(options.repositoryRoot, ["rev-parse", "HEAD"])).trim();
  const taskSlug = slug(options.taskId).slice(0, 12);
  const branch = `hotline/${slug(options.memberName)}/${taskSlug}`;
  const directory = path.join(
    options.repositoryRoot,
    ".hotline",
    "worktrees",
    taskSlug,
  );
  await mkdir(path.dirname(directory), { recursive: true });
  await git(options.repositoryRoot, ["worktree", "add", "-b", branch, directory, "HEAD"]);
  return { directory, branch, baseCommit };
}

export async function integrateTaskWorktree(
  options: IntegrateTaskWorktreeOptions,
): Promise<IntegrationResult> {
  const status = await gitOutput(options.worktree.directory, ["status", "--porcelain"]);
  if (status.trim()) {
    await git(options.worktree.directory, ["add", "--all"]);
    await git(options.worktree.directory, [
      "commit",
      "-m",
      `hotline: complete ${options.taskId}`,
    ]);
  }
  const commit = (await gitOutput(options.worktree.directory, ["rev-parse", "HEAD"])).trim();
  const changedFiles = await gitOutput(options.worktree.directory, [
    "diff",
    "--name-only",
    `${options.worktree.baseCommit}..${commit}`,
  ]);
  if (!changedFiles.trim()) {
    throw new Error("Remote task produced no changes");
  }
  await git(options.worktree.directory, [
    "push",
    "--set-upstream",
    "origin",
    options.worktree.branch,
  ]);

  await git(options.repositoryRoot, ["fetch", "origin"]);
  const integrationRemote = "refs/remotes/origin/hotline/integration";
  const base = (await hasRef(options.repositoryRoot, integrationRemote))
    ? integrationRemote
    : "refs/remotes/origin/HEAD";
  const taskSlug = slug(options.taskId).slice(0, 12);
  const integrationWorktree = path.join(
    options.repositoryRoot,
    ".hotline",
    "integrations",
    taskSlug,
  );
  const integrationAttemptBranch = `hotline/integrate/${taskSlug}`;
  await mkdir(path.dirname(integrationWorktree), { recursive: true });
  await git(options.repositoryRoot, [
    "worktree",
    "add",
    "-b",
    integrationAttemptBranch,
    integrationWorktree,
    base,
  ]);
  await git(integrationWorktree, ["merge", "--no-ff", "--no-edit", options.worktree.branch]);
  await git(integrationWorktree, ["diff", "--check", `${base}..HEAD`]);
  if (options.verificationCommand?.length) {
    const [command, ...arguments_] = options.verificationCommand;
    if (!command) throw new Error("Verification command cannot be empty");
    try {
      await execute(command, arguments_, { cwd: integrationWorktree, encoding: "utf8" });
    } catch (error) {
      const stderr = (error as { stderr?: string }).stderr?.trim();
      throw new Error(stderr ? `Verification failed: ${stderr}` : "Verification failed");
    }
  }
  await git(integrationWorktree, [
    "push",
    "origin",
    "HEAD:refs/heads/hotline/integration",
  ]);
  return { branch: options.worktree.branch, commit, integrationBranch: "hotline/integration" };
}

async function git(repositoryRoot: string, arguments_: string[]): Promise<void> {
  try {
    await execute("git", ["-C", repositoryRoot, ...arguments_], { encoding: "utf8" });
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new Error(stderr ? `Git failed: ${stderr}` : "Git command failed");
  }
}

async function gitOutput(repositoryRoot: string, arguments_: string[]): Promise<string> {
  try {
    return (
      await execute("git", ["-C", repositoryRoot, ...arguments_], { encoding: "utf8" })
    ).stdout;
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new Error(stderr ? `Git failed: ${stderr}` : "Git command failed");
  }
}

async function hasRef(repositoryRoot: string, reference: string): Promise<boolean> {
  try {
    await execute("git", ["-C", repositoryRoot, "rev-parse", "--verify", reference], {
      encoding: "utf8",
    });
    return true;
  } catch {
    return false;
  }
}

function slug(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return normalized || "agent";
}
