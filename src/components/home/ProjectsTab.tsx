import { useState, type ReactNode } from 'react';
import { ChevronRight, Copy, Crown, FolderOpen, LayoutGrid, Lightbulb, Pencil, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import type { ProjectMeta } from '../../lib/projects';
import { pathOf } from '../../lib/path';
import { useHeldPlans } from '../../lib/keepPlan';
import { KEEP_PLAN_WORDS } from '../../lib/keepPlanWords';
import ProTag from '../ProTag';
import { HeldProTag, KeepPlanNote } from '../KeepPlanBar';
import { PathLine } from './Path';
import ProjectPic from './ProjectPic';
import { timeAgo } from './dates';

export interface StartWay {
  key: string;
  title: string;
  sub: string;
  icon: ReactNode;
  /** Opens the Pro wall now: shows the PRO tag. */
  paid: boolean;
  recommended?: boolean;
  onClick: () => void;
}

/**
 * Projects: your own plans, and every way to start a new one. With no project
 * yet the ways to start are the page; with one, it leads and they follow.
 */
export default function ProjectsTab({
  list, ways, gated, isPro, onOpen, onNew, onTemplates, onOpenFile, onRename, onDuplicate, onDelete, onHelp, onWay,
}: {
  list: ProjectMeta[];
  ways: StartWay[];
  /** Drawing another project of your own needs Pro. */
  gated: boolean;
  isPro: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onTemplates: () => void;
  onOpenFile: () => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (p: ProjectMeta) => void;
  onHelp: () => void;
  onWay: (way: StartWay) => void;
}) {
  const t = useI18n();
  const [renaming, setRenaming] = useState<string | null>(null);
  const empty = list.length === 0;
  const anyHeld = useHeldPlans((s) => list.some((p) => p.id in s.held)); // lib/keepPlan.ts

  const wayButtons = (
    <div className={empty ? 'hs-ways' : 'hs-ways is-grid'}>
      {ways.map((w) => (
        <button key={w.key} className={`tpl-card hs-way ${w.recommended && empty ? 'is-rec' : ''}`} onClick={() => onWay(w)}>
          <span className="hs-way-ico">{w.icon}</span>
          <span className="hs-way-text">
            {w.recommended && empty && <span className="hs-chip">{t('Recommended')}</span>}
            <b className="tpl-title">{w.title}</b>
            <span className="hs-cap tpl-sub">{w.sub}</span>
          </span>
          <ChevronRight className="icon hs-way-go" />
          {w.paid && <ProTag />}
        </button>
      ))}
      <button className="hs-way is-link" onClick={onTemplates}>
        <span className="hs-way-ico"><LayoutGrid className="icon" /></span>
        <span className="hs-way-text">
          <b>{t('Start from a template')}</b>
          <span className="hs-cap">{t('Finished homes, always open')}</span>
        </span>
        <ChevronRight className="icon hs-way-go" />
      </button>
    </div>
  );

  return (
    <div className="hs-page hs-projects">
      <div className="hs-proj-top">
        <p className="hs-lead">
          {empty ? t('No project yet. Pick one way to start; you can change everything later.') : anyHeld ? t(KEEP_PLAN_WORDS.yourHomes) : t('Your homes, saved on this device.')}
        </p>
        <button className="hs-btn is-primary is-sm ps-hero-new" onClick={onNew}>
          <Plus className="icon" /> {t('New project')}
          {gated && <ProTag />}
        </button>
      </div>

      {empty ? (
        <>
          <div className="hs-pe-art" aria-hidden="true">
            <svg viewBox="0 0 350 104" preserveAspectRatio="xMidYMid meet">
              <path className="ln" d="M64 44H284" /><path className="lnp" d="M284 44H318" />
              <rect className="lit" x="30" y="27" width="34" height="34" rx="10" />
              <text x="47" y="49" textAnchor="middle">1</text>
              <rect className="todo" x="86" y="30" width="28" height="28" rx="8" /><rect className="todo" x="136" y="30" width="28" height="28" rx="8" />
              <rect className="todo" x="186" y="30" width="28" height="28" rx="8" /><rect className="todo" x="236" y="30" width="28" height="28" rx="8" />
              <rect className="pro" x="296" y="30" width="28" height="28" rx="8" />
              <text className="lb" x="30" y="88">{t('Get a plan')}</text>
              <text className="lb" x="324" y="88" textAnchor="end">{t('then 3D, photo, share')}</text>
            </svg>
          </div>
          <div className="hs-sec-h"><h2>{t('Start a project')}</h2></div>
          {wayButtons}
        </>
      ) : (
        <>
          <div className="hs-proj-grid">
            {list.map((p) => (
              <div key={p.id} className="hs-card hs-proj ps-card">
                <button className="hs-proj-pic" onClick={() => onOpen(p.id)} aria-label={`${t('Open')} ${p.name}`}>
                  <ProjectPic project={p} />
                </button>
                <div className="hs-proj-body">
                  <div className="hs-proj-row">
                    {renaming === p.id ? (
                      <input
                        className="hs-rename"
                        defaultValue={p.name}
                        autoFocus
                        aria-label={t('Rename')}
                        onBlur={(e) => {
                          onRename(p.id, e.target.value.trim() || p.name);
                          setRenaming(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          if (e.key === 'Escape') setRenaming(null);
                        }}
                      />
                    ) : (
                      <b title={p.name}>{p.name}</b>
                    )}
                    <span className="hs-cap">{timeAgo(p.updatedAt, t)}</span>
                  </div>
                  <KeepPlanNote id={p.id} />
                  <PathLine done={pathOf(p.id)} label />
                  <button className="hs-btn is-primary" onClick={() => onOpen(p.id)}>{t('Continue')}<HeldProTag id={p.id} /></button>
                  <div className="hs-proj-actions ps-card-actions">
                    <button aria-label={`${t('Rename')} ${p.name}`} onClick={() => setRenaming(p.id)}>
                      <Pencil className="icon" /> <span>{t('Rename')}</span>
                    </button>
                    <button aria-label={`${t('Duplicate')} ${p.name}`} onClick={() => onDuplicate(p.id)}>
                      <Copy className="icon" /> <span>{t('Duplicate')}</span>
                      {!isPro && <ProTag />}
                    </button>
                    <button className="danger" aria-label={`${t('Delete')} ${p.name}`} onClick={() => onDelete(p)}>
                      <Trash2 className="icon" /> <span>{t('Delete')}</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="hs-newh">
            <h2>{t('Start a new project')}</h2>
            {gated && <span className="hs-chip is-pro"><Crown className="icon" />Pro</span>}
          </div>
          {/* An imported plan isn't kept without Pro on the web, so beside one the line says so. */}
          {gated && <p className="hs-small hs-newnote">{anyHeld ? t(KEEP_PLAN_WORDS.newProject) : t('Without Pro you keep one home of your own. Templates are always open.')}</p>}
          {wayButtons}
        </>
      )}

      <div className="hs-center">
        <button className="hs-link" onClick={onOpenFile}><FolderOpen className="icon" />{t('Open project file')}</button>
      </div>

      <button className="ps-inspire hs-inspire" onClick={onHelp}>
        <span className="hs-way-ico"><Lightbulb className="icon" /></span>
        <span className="hs-way-text">
          <b>{t('Need inspiration?')}</b>
          <span className="hs-cap">{t('Explore tips to bring your dream home to life.')}</span>
        </span>
        <span className="hs-inspire-cta">{t('Explore ideas')} <ChevronRight className="icon" /></span>
      </button>
    </div>
  );
}
