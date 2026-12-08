"use client";

import React from "react";
import { Download, AlertTriangle, X } from "lucide-react";

export function PageHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-blue-400/15">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">{title}</h1>
        {subtitle && <p className="text-sm text-slate-300/75 mt-1">{subtitle}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2 shrink-0">{right}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  subtitle,
  right,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl bg-[#0d1533] border border-blue-400/15 shadow-lg ${className}`}>
      {(title || right) && (
        <div className="px-5 py-4 border-b border-blue-400/10 flex flex-wrap items-center justify-between gap-2">
          <div>
            {title && <h2 className="text-base font-semibold text-white">{title}</h2>}
            {subtitle && <p className="text-xs text-slate-300/70 mt-0.5">{subtitle}</p>}
          </div>
          {right && <div className="flex items-center gap-2">{right}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </div>
  );
}

type Tone = "blue" | "green" | "red" | "amber" | "slate";

const TONE_MAP: Record<Tone, { border: string; iconBg: string; value: string }> = {
  blue: {
    border: "border-blue-500/25 bg-[#0e183b]",
    iconBg: "bg-blue-500/15 text-blue-400",
    value: "text-white",
  },
  green: {
    border: "border-emerald-500/25 bg-[#0c1d30]",
    iconBg: "bg-emerald-500/15 text-emerald-400",
    value: "text-emerald-400",
  },
  red: {
    border: "border-rose-500/25 bg-[#1b122b]",
    iconBg: "bg-rose-500/15 text-rose-400",
    value: "text-rose-400",
  },
  amber: {
    border: "border-amber-500/25 bg-[#1b1929]",
    iconBg: "bg-amber-500/15 text-amber-400",
    value: "text-amber-300",
  },
  slate: {
    border: "border-slate-500/20 bg-[#0d1533]",
    iconBg: "bg-slate-500/15 text-slate-300",
    value: "text-white",
  },
};

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "blue",
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ReactNode;
  tone?: Tone;
  onClick?: () => void;
}) {
  const t = TONE_MAP[tone];
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      onClick={onClick}
      className={`text-left rounded-2xl border p-4 sm:p-5 transition ${t.border} ${
        onClick ? "hover:brightness-110 cursor-pointer active:scale-[0.99]" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-300/70">{label}</div>
          <div className={`text-xl sm:text-2xl font-bold mt-1.5 tabular-nums truncate ${t.value}`}>{value}</div>
          {hint && <div className="text-xs text-slate-300/65 mt-1 leading-snug">{hint}</div>}
        </div>
        {icon && <div className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${t.iconBg}`}>{icon}</div>}
      </div>
    </Comp>
  );
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: "green" | "red" | "amber" | "blue" | "gray";
  children: React.ReactNode;
}) {
  const cls =
    tone === "green"
      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
      : tone === "red"
      ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
      : tone === "amber"
      ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
      : tone === "blue"
      ? "bg-blue-500/15 text-blue-300 border-blue-500/30"
      : "bg-slate-500/15 text-slate-300 border-slate-500/30";
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${cls}`}>
      {children}
    </span>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm grid place-items-center p-4" onClick={onCancel}>
      <div
        className="w-full max-w-md rounded-2xl bg-[#0d1533] border border-blue-400/20 p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${danger ? "bg-rose-500/15 text-rose-400" : "bg-amber-500/15 text-amber-400"}`}>
              <AlertTriangle size={20} />
            </div>
            <h3 className="text-lg font-bold text-white">{title}</h3>
          </div>
          <button onClick={onCancel} className="text-slate-400 hover:text-white p-1 rounded-lg">
            <X size={18} />
          </button>
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2 rounded-xl text-sm font-semibold text-white transition ${
              danger ? "bg-rose-600 hover:bg-rose-500" : "bg-blue-600 hover:bg-blue-500"
            } disabled:opacity-50`}
          >
            {busy ? "Processing…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function exportRowsToCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function CsvButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-500/15 hover:bg-blue-500/25 text-blue-200 border border-blue-400/25 disabled:opacity-40 transition"
    >
      <Download size={14} /> Export CSV
    </button>
  );
}
