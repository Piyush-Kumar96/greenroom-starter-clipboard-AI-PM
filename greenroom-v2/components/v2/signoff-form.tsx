"use client";

import { useState, useTransition } from "react";
import { Mail, Loader2, Check, Copy, ExternalLink } from "lucide-react";
import { sendForSignoff } from "@/lib/v2Actions";

export function SignoffForm({
  showId,
  kind,
  defaultRecipients,
  defaultSubject,
  defaultBody,
  artistName,
}: {
  showId: string;
  kind: "deal_annex" | "settlement";
  defaultRecipients: { email: string; label: string; defaultChecked: boolean }[];
  defaultSubject: string;
  defaultBody: string;
  artistName: string;
}) {
  const [pending, startTransition] = useTransition();
  const [token, setToken] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [recipients, setRecipients] = useState(
    defaultRecipients.map((r) => ({ ...r, checked: r.defaultChecked })),
  );
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState(defaultBody);
  const [copied, setCopied] = useState(false);

  const liveLink =
    token != null && typeof window !== "undefined"
      ? `${window.location.origin}/sign/${token}`
      : null;

  if (!open && !token) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-[13px] font-medium bg-brand-700 text-white hover:bg-brand-800 transition-colors"
      >
        <Mail className="h-3.5 w-3.5" />
        Send {kind === "deal_annex" ? "deal annex" : "settlement"} for sign-off
      </button>
    );
  }

  if (token) {
    return (
      <div className="rounded-lg border border-brand-200/60 bg-brand-50/40 p-5">
        <div className="flex items-start gap-2 mb-3">
          <Check className="h-4 w-4 text-brand-700 mt-0.5" />
          <div>
            <div className="text-[13px] font-semibold text-brand-900">
              Sent — recipients now have a live link to the same artifact you
              see.
            </div>
            <div className="text-[11.5px] text-ink-500 mt-0.5">
              Sent to: {recipients.filter((r) => r.checked).map((r) => r.email).join(", ")}
            </div>
          </div>
        </div>
        {liveLink && (
          <div className="mt-3 flex items-center gap-2 bg-white rounded-md px-3 py-2 ring-1 ring-ink-200/60 font-mono text-[11.5px] text-ink-700 break-all">
            <span className="flex-1">{liveLink}</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(liveLink);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-ink-50 hover:bg-ink-100 text-ink-700"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
            <a
              href={liveLink}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-ink-50 hover:bg-ink-100 text-ink-700"
            >
              <ExternalLink className="h-3 w-3" /> Open
            </a>
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            setToken(null);
            setOpen(false);
          }}
          className="mt-3 text-[12px] text-ink-500 hover:text-ink-900"
        >
          Send again →
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-ink-200/80 bg-white p-5">
      <div className="text-[13px] font-semibold text-ink-900 mb-3">
        Send {kind === "deal_annex" ? "deal annex" : "settlement"} for sign-off — {artistName}
      </div>

      <div className="mb-4">
        <div className="eyebrow text-[10px] text-ink-500 mb-2">Recipients</div>
        <div className="space-y-1.5">
          {recipients.map((r, i) => (
            <label key={i} className="flex items-center gap-2 text-[12.5px]">
              <input
                type="checkbox"
                checked={r.checked}
                onChange={(e) => {
                  const next = [...recipients];
                  next[i].checked = e.target.checked;
                  setRecipients(next);
                }}
                className="h-3.5 w-3.5 rounded text-brand-700 focus:ring-brand-500"
              />
              <span className="font-medium text-ink-900">{r.label}</span>
              <span className="text-ink-500 font-mono text-[11.5px]">{r.email}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="mb-4">
        <div className="eyebrow text-[10px] text-ink-500 mb-1">Subject</div>
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="w-full rounded-md border border-ink-200/80 bg-white px-3 py-1.5 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
      </div>

      <div className="mb-4">
        <div className="eyebrow text-[10px] text-ink-500 mb-1">Message</div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={6}
          className="w-full rounded-md border border-ink-200/80 bg-white px-3 py-2 text-[12.5px] font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
        <p className="text-[11px] text-ink-500 mt-1.5">
          A live link to the {kind === "deal_annex" ? "deal annex" : "settlement"} will be appended automatically when sent.
        </p>
      </div>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="px-3 py-1.5 text-[12.5px] text-ink-600 hover:text-ink-900"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={pending || recipients.filter((r) => r.checked).length === 0}
          onClick={() =>
            startTransition(async () => {
              const t = await sendForSignoff({
                showId,
                kind,
                recipients: recipients.filter((r) => r.checked).map((r) => r.email),
                subject,
                body,
              });
              setToken(t);
            })
          }
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-[12.5px] font-medium bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-50 transition-colors"
        >
          {pending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Mail className="h-3.5 w-3.5" />
          )}
          Send live link
        </button>
      </div>
    </div>
  );
}
