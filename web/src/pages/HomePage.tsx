import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowUp, FolderOpen, RefreshCw, Trash, TriangleExclamationPoint } from "lucide-react";
import type { ProjectSummary } from "@protoforge/shared";
import { createProject, deleteProject, listProjects } from "../api";
import { Button, EmptyState, Skeleton, Spinner, StatusPill } from "../components/ui";
import { cn, fmtNum, fmtRelative, fmtUsd } from "../lib/format";
import { useHealth } from "../lib/hooks";
import { scoreColor } from "../lib/metrics";

const EXAMPLES = ["FPV racing drone", "Desktop robot arm", "Smart weather station", "Mechanical keyboard"];

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function PromptBox() {
  const navigate = useNavigate();
  const { health } = useHealth();
  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const submit = useCallback(
    async (text?: string) => {
      const value = (text ?? prompt).trim();
      if (!value || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        const { id } = await createProject(value);
        navigate(`/p/${encodeURIComponent(id)}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setSubmitting(false);
      }
    },
    [prompt, submitting, navigate],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <div>
      <div className="rounded-xl border border-line-strong bg-panel shadow-[0_8px_30px_rgba(0,0,0,0.35)] transition-colors focus-within:border-accent/70">
        <label htmlFor="prompt" className="sr-only">
          Describe the product to build
        </label>
        <textarea
          id="prompt"
          ref={ref}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={onKeyDown}
          rows={3}
          maxLength={4000}
          disabled={submitting}
          placeholder="A compact Bluetooth speaker with a volume knob and an LED ring…"
          className="block w-full resize-none rounded-t-xl bg-transparent px-4 pt-3.5 pb-1 text-[15px] leading-relaxed text-ink placeholder:text-ink-faint outline-none disabled:opacity-60"
        />
        <div className="flex items-center justify-between gap-3 px-3 pt-1 pb-3">
          <span className="hidden pl-1 text-[11.5px] text-ink-faint sm:inline">
            {isMac ? "⌘" : "Ctrl"} + Enter
            {prompt.length > 3500 && <span className="ml-2 text-warn tabular-nums">{fmtNum(prompt.length)}/4000</span>}
          </span>
          <Button variant="primary" size="md" className="ml-auto" onClick={() => void submit()} disabled={!prompt.trim() || submitting}>
            {submitting ? <Spinner className="text-white" /> : <ArrowUp size={15} />}
            {submitting ? "Starting…" : "Generate"}
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-[12.5px] text-bad">
          <TriangleExclamationPoint size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {health && !health.anthropic && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-[12.5px] text-warn">
          <TriangleExclamationPoint size={14} className="mt-0.5 shrink-0" />
          <span>
            The server has no <code className="font-mono">{health.provider === "verda" ? "VERDA_API_KEY" : "ANTHROPIC_API_KEY"}</code>, so runs will fail.
          </span>
        </div>
      )}

      <div className="mt-3 flex flex-wrap justify-center gap-1.5">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            disabled={submitting}
            onClick={() => {
              setPrompt(`Build a ${ex.toLowerCase()}`);
              ref.current?.focus();
            }}
            className="h-7 rounded-full border border-line px-3 text-[12px] text-ink-dim transition-colors outline-none hover:border-line-strong hover:bg-panel-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
          >
            {ex}
          </button>
        ))}
      </div>
    </div>
  );
}

function ProjectRow({ p, onDelete }: { p: ProjectSummary; onDelete: (id: string) => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3500);
    return () => clearTimeout(t);
  }, [confirming]);

  const title = p.name || p.prompt;
  return (
    <li className="group relative border-b border-line last:border-0">
      <Link
        to={`/p/${encodeURIComponent(p.id)}`}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 outline-none transition-colors hover:bg-panel-2 focus-visible:bg-panel-2 sm:grid-cols-[minmax(0,1fr)_96px_72px_88px_52px_96px]"
      >
        <div className="min-w-0">
          <div className="truncate text-[13.5px] font-medium text-ink" title={title}>
            {title}
          </div>
          <div className="truncate text-[12px] text-ink-faint">{p.tagline || (p.name ? p.prompt : "Generating…")}</div>
        </div>
        <span className="justify-self-end sm:justify-self-start">
          <StatusPill status={p.status} />
        </span>
        <span className="hidden text-right text-[12.5px] text-ink-dim tabular-nums sm:block">{p.partCount !== undefined ? fmtNum(p.partCount) : "—"}</span>
        <span className="hidden text-right text-[12.5px] text-ink-dim tabular-nums sm:block">{fmtUsd(p.costUsd, { whole: (p.costUsd ?? 0) >= 1000 })}</span>
        <span className="hidden text-right text-[12.5px] font-medium tabular-nums sm:block" style={{ color: scoreColor(p.score) }}>
          {p.score !== undefined ? Math.round(p.score) : "—"}
        </span>
        <span className="hidden pr-7 text-right text-[12px] text-ink-faint sm:block" title={`Created ${new Date(p.createdAt).toLocaleString()}`}>
          {fmtRelative(p.updatedAt || p.createdAt)}
        </span>
      </Link>
      <button
        type="button"
        disabled={deleting}
        onClick={async () => {
          if (!confirming) {
            setConfirming(true);
            return;
          }
          setDeleting(true);
          try {
            await onDelete(p.id);
          } finally {
            setDeleting(false);
            setConfirming(false);
          }
        }}
        aria-label={confirming ? `Confirm delete ${title}` : `Delete ${title}`}
        title={confirming ? "Click again to delete" : "Delete project"}
        className={cn(
          "absolute top-1/2 right-2 inline-flex h-6 -translate-y-1/2 items-center gap-1 rounded-md border px-1.5 text-[11px] outline-none transition focus-visible:ring-2 focus-visible:ring-accent/60",
          confirming
            ? "border-bad/50 bg-bad/15 text-bad opacity-100"
            : "border-transparent text-ink-faint opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-panel-3 hover:text-bad [@media(hover:none)]:opacity-100",
        )}
      >
        {deleting ? <Spinner size={12} /> : <Trash size={12} />}
        {confirming && !deleting && "Delete?"}
      </button>
    </li>
  );
}

function RecentProjects() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const list = await listProjects();
      setProjects(Array.isArray(list) ? list : []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep running projects fresh
  const anyRunning = projects?.some((p) => p.status === "running" || p.status === "queued") ?? false;
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [anyRunning, load]);

  const onDelete = useCallback(async (id: string) => {
    try {
      await deleteProject(id);
      setProjects((prev) => prev?.filter((p) => p.id !== id) ?? prev);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  return (
    <section aria-labelledby="recent-title">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="recent-title" className="text-[13px] font-medium text-ink">
          Projects
        </h2>
        <Button variant="ghost" onClick={() => void load()} aria-label="Refresh projects">
          <RefreshCw size={12} />
        </Button>
      </div>
      {error && (
        <div role="alert" className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-[12.5px] text-bad">
          <span className="flex items-center gap-2">
            <TriangleExclamationPoint size={14} /> {error}
          </span>
          <Button variant="secondary" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}
      <div className="overflow-hidden rounded-lg border border-line bg-panel">
        <div className="hidden grid-cols-[minmax(0,1fr)_96px_72px_88px_52px_96px] gap-x-4 border-b border-line px-4 py-2 text-[11.5px] text-ink-faint sm:grid">
          <span>Name</span>
          <span>Status</span>
          <span className="text-right">Parts</span>
          <span className="text-right">BOM</span>
          <span className="text-right">Score</span>
          <span className="pr-7 text-right">Updated</span>
        </div>
        {loading && !projects ? (
          <div className="space-y-2 p-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : projects && projects.length > 0 ? (
          <ul>
            {projects.map((p) => (
              <ProjectRow key={p.id} p={p} onDelete={onDelete} />
            ))}
          </ul>
        ) : !error ? (
          <EmptyState icon={<FolderOpen size={24} />} title="No projects yet" className="min-h-[160px]">
            Describe a product above to start one.
          </EmptyState>
        ) : null}
      </div>
    </section>
  );
}

export default function HomePage() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[960px] flex-col gap-14 px-4 pt-[12vh] pb-16 sm:px-8">
        <section className="mx-auto w-full max-w-[680px]">
          <h1 className="text-center text-[28px] leading-tight font-semibold tracking-[-0.02em] text-balance text-ink sm:text-[34px]">What should we build?</h1>
          <p className="mt-2 text-center text-[14px] text-ink-dim">One sentence in. CAD, circuit, firmware and a priced BOM out.</p>
          <div className="mt-7">
            <PromptBox />
          </div>
        </section>
        <RecentProjects />
      </div>
    </div>
  );
}
