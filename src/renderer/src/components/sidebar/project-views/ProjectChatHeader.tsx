import { ChevronDown, ChevronRight, Folder, SquarePen, Settings2 } from 'lucide-react'
import { RepoMark } from '@/components/repo/RepoMark'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { Project } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { ProjectActions } from './ProjectActions'
import { ProjectHistory } from './ProjectHistory'
import type { ProjectWorkspace } from './project-workspace'

export function ProjectChatHeader({
  label,
  repo,
  project,
  current,
  entries,
  history,
  openHistory,
  onCloseHistory,
  target,
  collapsed,
  toggle,
  resume,
  create,
  settings
}: {
  label: string
  repo?: Repo
  project?: Project
  current?: ProjectWorkspace
  entries: ProjectWorkspace[]
  history?: () => void
  openHistory: boolean
  onCloseHistory: () => void
  target?: ProjectWorkspace
  collapsed: boolean
  toggle: () => void
  resume: () => void
  create: () => void
  settings: () => void
}) {
  const t = useTranslate()
  const compose = t('sidebar.projectView.start', 'New chat')
  const configure = t('sidebar.projectView.settings', 'Project settings')
  const disclosure = collapsed
    ? t('sidebar.projectsSection.expand', 'Expand {{title}}', { title: label })
    : t('sidebar.projectsSection.collapse', 'Collapse {{title}}', { title: label })
  const Chevron = collapsed ? ChevronRight : ChevronDown
  return (
    <div
      data-current-project={!!current || undefined}
      className={cn(
        'group flex h-8 items-center gap-0.5 rounded-md pr-1 hover:bg-worktree-sidebar-accent',
        current && 'bg-worktree-sidebar-accent'
      )}
    >
      <Button
        type="button"
        variant="ghost-muted"
        size="icon-xs"
        aria-label={disclosure}
        aria-expanded={!collapsed}
        onClick={toggle}
      >
        <Chevron className="size-3.5" />
      </Button>
      <button
        type="button"
        title={label}
        aria-current={current ? 'true' : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md text-left text-xs font-semibold focus-visible:ring-2 focus-visible:ring-ring"
        onClick={resume}
      >
        {repo && !project ? (
          <RepoMark repo={repo} size="md" />
        ) : (
          <Folder className="size-4 shrink-0" />
        )}
        <span className="truncate">{label}</span>
      </button>
      {(target || repo) && (
        <Button
          variant="ghost-muted"
          size="icon-xs"
          title={compose}
          aria-label={compose}
          onClick={create}
        >
          <SquarePen className="size-3.5" />
        </Button>
      )}
      <ProjectHistory
        label={label}
        entries={entries}
        current={target}
        prepare={history}
        requested={openHistory}
        onClose={onCloseHistory}
      />
      {repo && project ? (
        <ProjectActions project={project} repo={repo} settings={settings} onOpenFiles={resume} />
      ) : (
        repo && (
          <Button
            variant="ghost-muted"
            size="icon-xs"
            title={configure}
            aria-label={configure}
            onClick={settings}
          >
            <Settings2 className="size-3.5" />
          </Button>
        )
      )}
    </div>
  )
}
