import {
  resolveThreadWorkingStartedAt,
  type EnvironmentProject,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  resolveThreadListStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { Link } from "@tanstack/react-router";
import { FolderCodeIcon } from "lucide-react";
import { T, useGT, useLocale, useMessages, part, plural } from "gt-react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import {
  resolveThreadLastVisitedAt,
  resolveThreadStatusPill,
  type ThreadStatusPill,
} from "~/components/Sidebar.logic";
import { useUiStateStore } from "~/uiStateStore";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { SidebarInset } from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { formatRelativeTimeLabel } from "~/timestampFormat";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useVisibleThreadShells } from "~/state/entities";

/**
 * A thread not marked done, with its sidebar status pill. The pill is null when nothing runs and
 * nothing new is unread.
 */
interface StatusThread {
  readonly thread: EnvironmentThreadShell;
  readonly pill: ThreadStatusPill | null;
  readonly snoozed: boolean;
}

interface ProjectCardData {
  readonly project: EnvironmentProject;
  readonly threadCount: number;
  readonly latestThread: EnvironmentThreadShell | null;
  readonly statusThreads: ReadonlyArray<StatusThread>;
}

const projectKey = (environmentId: string, projectId: string) => `${environmentId}:${projectId}`;

/** Statuses that need the user before the agent can go on. */
const NEEDS_YOU: ReadonlySet<ThreadListStatus> = new Set(["approval", "input", "request"]);
/** Statuses where the agent is still at work. */
const IN_PROGRESS: ReadonlySet<ThreadListStatus> = new Set([
  "connecting",
  "reconnecting",
  "offline",
  "preparing",
  "working",
  "waiting",
]);

/**
 * Needs you first, then news to read (completed, failed, plan ready), then work under way, then
 * quiet threads, with snoozed ones last.
 */
function statusRank(item: StatusThread): number {
  if (item.pill === null) return item.snoozed ? 4 : 3;
  const status = resolveThreadListStatus(item.thread);
  if (NEEDS_YOU.has(status)) return 0;
  return IN_PROGRESS.has(status) ? 2 : 1;
}

function statusThreadOrder(a: StatusThread, b: StatusThread): number {
  return statusRank(a) - statusRank(b) || b.thread.updatedAt.localeCompare(a.thread.updatedAt);
}

/** Active projects with every thread not marked done, most recently active first. */
function toProjectCards(
  projects: ReadonlyArray<EnvironmentProject>,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  localLastVisitedAt: Readonly<Record<string, string>>,
  nowMs: number,
): ReadonlyArray<ProjectCardData> {
  const now = new Date(nowMs).toISOString();
  const byProject = new Map<
    string,
    { count: number; latest: EnvironmentThreadShell | null; withStatus: StatusThread[] }
  >();
  for (const thread of threads) {
    if (thread.archivedAt !== null) continue;
    const key = projectKey(thread.environmentId, thread.projectId);
    const entry = byProject.get(key) ?? { count: 0, latest: null, withStatus: [] };
    entry.count += 1;
    if (entry.latest === null || thread.updatedAt > entry.latest.updatedAt) entry.latest = thread;
    const lastVisitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      localLastVisitedAt[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
    );
    // Done (settled) is the user's own "handled" mark; every other thread stays listed.
    if (thread.settledOverride !== "settled") {
      entry.withStatus.push({
        thread,
        pill: resolveThreadStatusPill({ thread: { ...thread, lastVisitedAt } }),
        snoozed: effectiveSnoozed(thread, { now }),
      });
    }
    byProject.set(key, entry);
  }
  return projects
    .filter((project) => !project.archivedAt && !project.isScratch)
    .map((project) => {
      const entry = byProject.get(projectKey(project.environmentId, project.id));
      return {
        project,
        threadCount: entry?.count ?? 0,
        latestThread: entry?.latest ?? null,
        statusThreads: (entry?.withStatus ?? []).toSorted(statusThreadOrder),
      };
    })
    .toSorted((a, b) => {
      // Projects with something to show come first.
      const byStatus = Number(b.statusThreads.length > 0) - Number(a.statusThreads.length > 0);
      if (byStatus !== 0) return byStatus;
      const aAt = a.latestThread?.updatedAt ?? a.project.updatedAt;
      const bAt = b.latestThread?.updatedAt ?? b.project.updatedAt;
      return bAt.localeCompare(aAt);
    });
}

/** One thread: its title, then status, agent and when that status began. */
function StatusThreadRow({ item, nowMs }: { readonly item: StatusThread; readonly nowMs: number }) {
  const messages = useMessages();
  const gt = useGT();
  const { thread, pill, snoozed } = item;
  const since =
    resolveThreadWorkingStartedAt(thread) ?? thread.latestRun?.completedAt ?? thread.updatedAt;
  const label = pill
    ? messages(pill.label)
    : snoozed
      ? gt({ context: "thread status: hidden until a set time" })`Snoozed`
      : gt({ context: "thread status: nothing running, not marked done yet" })`Open`;
  const details = [
    label,
    thread.runtime?.providerName ?? null,
    formatRelativeTimeLabel(since, nowMs, messages) || null,
  ].filter((part) => part !== null);

  return (
    <li>
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: thread.environmentId, threadId: thread.id }}
        className="flex min-w-0 items-start gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span
          aria-hidden
          className={cn(
            "mt-1.5 size-2 shrink-0 rounded-full",
            pill?.dotClass ?? "bg-muted-foreground/50",
            pill?.pulse && "motion-safe:animate-pulse",
          )}
        />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm text-foreground">{thread.title}</span>
          <span className={cn("truncate text-xs", pill?.colorClass ?? "text-muted-foreground")}>
            {details.join(" · ")}
          </span>
        </span>
      </Link>
    </li>
  );
}

function ProjectCard({ data, nowMs }: { readonly data: ProjectCardData; readonly nowMs: number }) {
  const gt = useGT();
  const locale = useLocale();
  const handleNewThread = useNewThreadHandler();
  const { project, threadCount, latestThread, statusThreads } = data;
  const lastActive = new Date(latestThread?.updatedAt ?? project.updatedAt).toLocaleDateString(
    locale,
    { year: "numeric", month: "short", day: "numeric" },
  );

  const header = (
    <div className="flex min-w-0 items-center gap-3">
      <ProjectFavicon project={project} className="size-8 shrink-0" />
      <div className="min-w-0">
        <h2 className="truncate font-medium text-foreground">{project.title}</h2>
        <p className="truncate text-xs text-muted-foreground">{project.workspaceRoot}</p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-36 flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <button
        type="button"
        aria-label={gt`New thread in ${{ project: project.title }}`}
        className="-m-1 rounded-lg p-1 text-start transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => {
          void handleNewThread(scopeProjectRef(project.environmentId, project.id));
        }}
      >
        {header}
      </button>

      {statusThreads.length > 0 ? (
        <ul className="-mx-2 flex flex-col">
          {statusThreads.map((item) => (
            <StatusThreadRow key={item.thread.id} item={item} nowMs={nowMs} />
          ))}
        </ul>
      ) : threadCount === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No threads yet</T>
        </p>
      ) : null}

      <div className="mt-auto flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {gt`${plural(
            { count: threadCount },
            {
              one: part`${{ count: threadCount }} thread`,
              other: part`${{ count: threadCount }} threads`,
            },
          )}`}
        </span>
        <span>{lastActive}</span>
      </div>
    </div>
  );
}

export function ProjectsDashboardPage() {
  const gt = useGT();
  // The tick is a UTC "YYYY-MM-DDTHH:mm" with no zone; mark it UTC so it is not read as local.
  const nowMs = Date.parse(`${useNowMinute()}:00Z`);
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const cards = toProjectCards(useProjects(), useVisibleThreadShells(), localLastVisitedAt, nowMs);

  return (
    <SidebarInset
      {...workspaceAreaProps("dashboard", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt`Dashboard breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T context="page title, cards for each project">Dashboard</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>

        <div className="topbar-scroll-fade scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
          <WorkspacePageContainer width="expanded" className="min-h-full gap-4">
            {cards.length === 0 ? (
              <Empty>
                <EmptyMedia variant="icon">
                  <FolderCodeIcon />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>
                    <T>No projects yet</T>
                  </EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {cards.map((data) => (
                  <ProjectCard
                    key={projectKey(data.project.environmentId, data.project.id)}
                    data={data}
                    nowMs={nowMs}
                  />
                ))}
              </div>
            )}
          </WorkspacePageContainer>
        </div>
      </div>
    </SidebarInset>
  );
}
