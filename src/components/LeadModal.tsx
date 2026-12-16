"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Check, Mail, MessageSquare, Phone, Plus, Save, Send, X } from "lucide-react";
import { useLocale } from "@/components/ClientProviders";
import { cn, formatDate, toDateTimeInput } from "@/lib/utils";

type Stage = { id: string; name: string; nameTr: string };
type Lead = {
  id: string;
  title: string;
  score: number;
  source: string;
  stageId: string;
  ownerUserId?: string | null;
  expectedValue?: number | null;
  nextFollowupAt?: string | null;
  notes?: string | null;
  contact: {
    id: string;
    displayName: string;
    phone?: string | null;
    email?: string | null;
    conversations: { id: string; channelType: string; status: string; lastMessageAt: string }[];
  };
  tasks: { id: string; title: string; status: string; dueAt?: string | null }[];
};
type Message = { id: string; direction: string; senderType: string; bodyText: string; createdAt: string; deliveryStatus?: string };

const POLL_MS = 10_000;

export function LeadModal({
  leadId,
  stages,
  pageError,
  onMoveStage,
  onChanged,
  onClose,
}: {
  leadId: string;
  stages: Stage[];
  /** Errors from the page's own stage move, which would otherwise sit behind the popup. */
  pageError?: string;
  onMoveStage: (id: string, stageId: string) => Promise<void>;
  onChanged: () => void;
  onClose: () => void;
}) {
  const { locale } = useLocale();
  const tr = locale === "tr";
  const dateLocale = tr ? "tr-TR" : "en-US";
  const dialog = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const [lead, setLead] = useState<Lead | null>(null);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [details, setDetails] = useState({ expectedValue: "", nextFollowupAt: "", notes: "" });
  const [reply, setReply] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDue, setTaskDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const loadLead = useCallback(async () => {
    const response = await fetch(`/api/leads/${leadId}`);
    // An agent who hands the lead to someone else can no longer open it.
    if (response.status === 404) return onClose();
    if (!response.ok) return setError(tr ? "Lead açılamadı." : "Could not open the lead.");
    const next = (await response.json()).lead as Lead;
    setLead(next);
    setConversationId((current) => current || next.contact.conversations[0]?.id || null);
    return next;
    // onClose is a new function on every page render; the lead only has to load once per id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId, tr]);

  const loadMessages = useCallback(async (id: string) => {
    const response = await fetch(`/api/conversations/${id}`).catch(() => null);
    if (response?.ok) setMessages((await response.json()).conversation.messages);
  }, []);

  useEffect(() => {
    dialog.current?.showModal();
    void loadLead().then((next) => {
      if (next) {
        setDetails({
          expectedValue: next.expectedValue?.toString() ?? "",
          nextFollowupAt: toDateTimeInput(next.nextFollowupAt),
          notes: next.notes ?? "",
        });
      }
    });
    void fetch("/api/conversations/assignees")
      .then((response) => response.json())
      .then((data) => setUsers(data.users || []));
  }, [loadLead]);

  useEffect(() => {
    if (!conversationId) return;
    void loadMessages(conversationId);
    const timer = window.setInterval(() => void loadMessages(conversationId), POLL_MS);
    return () => window.clearInterval(timer);
  }, [conversationId, loadMessages]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [messages.length]);

  async function send(url: string, method: "POST" | "PATCH", body: object) {
    setError("");
    setSaved(false);
    setBusy(true);
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (response.ok) return true;
      const data = await response.json().catch(() => ({}));
      setError(data.error?.message || (tr ? "İşlem kaydedilemedi." : "That could not be saved."));
    } catch {
      setError(tr ? "Bağlantı hatası. Lütfen tekrar deneyin." : "Connection error. Please try again.");
    } finally {
      setBusy(false);
    }
    return false;
  }

  async function assign(ownerUserId: string | null) {
    if (!lead) return;
    if (!(await send(`/api/leads/${lead.id}`, "PATCH", { ownerUserId }))) return;
    // Keep the open chat with the same agent, as assigning from the inbox does.
    const open = lead.contact.conversations.find((conversation) => conversation.status !== "closed");
    if (open) await send(`/api/conversations/${open.id}`, "PATCH", { assigneeId: ownerUserId });
    onChanged();
    await loadLead();
  }

  async function saveDetails(event: FormEvent) {
    event.preventDefault();
    const ok = await send(`/api/leads/${leadId}`, "PATCH", {
      expectedValue: details.expectedValue === "" ? null : Number(details.expectedValue),
      nextFollowupAt: details.nextFollowupAt ? new Date(details.nextFollowupAt).toISOString() : null,
      notes: details.notes.trim() || null,
    });
    if (!ok) return;
    setSaved(true);
    onChanged();
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    if (!conversationId || !reply.trim()) return;
    if (!(await send(`/api/conversations/${conversationId}`, "POST", { text: reply.trim() }))) return;
    setReply("");
    await loadMessages(conversationId);
  }

  async function addTask(event: FormEvent) {
    event.preventDefault();
    if (!lead || !taskTitle.trim()) return;
    const ok = await send("/api/tasks", "POST", {
      title: taskTitle.trim(),
      dueAt: taskDue ? new Date(taskDue).toISOString() : null,
      leadId: lead.id,
      contactId: lead.contact.id,
      assigneeId: lead.ownerUserId ?? null,
    });
    if (!ok) return;
    setTaskTitle("");
    setTaskDue("");
    await loadLead();
  }

  const conversations = lead?.contact.conversations ?? [];

  return (
    <dialog
      ref={dialog}
      aria-labelledby="lead-modal-title"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current?.close()}
      className="m-auto max-h-[92dvh] w-[min(64rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-ea-950/40 backdrop:backdrop-blur-sm"
    >
      <div className="flex max-h-[92dvh] flex-col md:h-[85dvh]">
        <header className="flex items-start justify-between gap-3 border-b border-ea-900/10 px-5 py-4">
          <div className="min-w-0">
            <h2 id="lead-modal-title" className="break-words text-lg font-bold text-ea-950">{lead?.title || (tr ? "Yükleniyor…" : "Loading…")}</h2>
            {lead ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                <span className="font-semibold">{lead.contact.displayName}</span>
                {lead.contact.phone ? <a href={`tel:${lead.contact.phone}`} className="inline-flex items-center gap-1 hover:text-ea-700"><Phone className="h-3.5 w-3.5" />{lead.contact.phone}</a> : null}
                {lead.contact.email ? <a href={`mailto:${lead.contact.email}`} className="inline-flex items-center gap-1 hover:text-ea-700"><Mail className="h-3.5 w-3.5" />{lead.contact.email}</a> : null}
                <span className="capitalize text-slate-500">{lead.source}</span>
                <span className="ea-chip">{lead.score}</span>
              </div>
            ) : null}
          </div>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={tr ? "Kapat" : "Close"} className="rounded-lg p-1 text-slate-500 hover:bg-ea-50 hover:text-ea-800">
            <X className="h-5 w-5" />
          </button>
        </header>

        {error || pageError ? <p role="alert" className="border-b border-rose-100 bg-rose-50 px-5 py-2 text-sm text-rose-700">{error || pageError}</p> : null}

        {lead ? (
          <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
            <section className="flex min-h-72 flex-col border-b border-ea-900/10 md:border-b-0 md:border-r" aria-label={tr ? "Mesajlaşma" : "Conversation"}>
              {conversations.length > 1 ? (
                <select
                  aria-label={tr ? "Sohbet seç" : "Choose conversation"}
                  value={conversationId ?? ""}
                  onChange={(event) => {
                    setMessages([]);
                    setConversationId(event.target.value);
                  }}
                  className="ea-input m-3 mb-0 w-auto"
                >
                  {conversations.map((conversation) => (
                    <option key={conversation.id} value={conversation.id}>
                      {conversation.channelType} · {formatDate(conversation.lastMessageAt, dateLocale)}
                    </option>
                  ))}
                </select>
              ) : null}
              {conversationId ? (
                <>
                  <div ref={log} className="max-h-[50dvh] flex-1 space-y-2 overflow-y-auto p-4 md:max-h-none">
                    {messages.map((message) => (
                      <div key={message.id} className={cn("flex", message.direction === "outbound" && "justify-end")}>
                        <div className={cn("max-w-[85%] rounded-2xl border px-3 py-2 text-sm", message.direction === "outbound" ? "border-aqua-200 bg-aqua-50" : "border-slate-200 bg-white")}>
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{senderLabel(message.senderType, tr)}</div>
                          <div className="whitespace-pre-wrap break-words">{message.bodyText}</div>
                          <div className={cn("mt-1 text-[10px] text-slate-500", message.deliveryStatus === "failed" && "font-semibold text-rose-600")}>
                            {formatDate(message.createdAt, dateLocale)}
                            {message.deliveryStatus === "failed" ? (tr ? " · Gönderilemedi" : " · Failed") : ""}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={sendReply} className="flex gap-2 border-t border-ea-900/10 p-3">
                    <input value={reply} onChange={(event) => setReply(event.target.value)} maxLength={10_000} aria-label={tr ? "Mesaj" : "Message"} placeholder={tr ? "Mesaj yazın…" : "Write a message…"} className="ea-input" />
                    <button disabled={busy || !reply.trim()} className="ea-btn-primary"><Send className="h-4 w-4" />{tr ? "Gönder" : "Send"}</button>
                  </form>
                </>
              ) : (
                <div className="grid flex-1 place-items-center p-6 text-center text-sm text-slate-500">
                  <div><MessageSquare className="mx-auto mb-2 h-6 w-6 text-slate-300" />{tr ? "Bu kişiyle henüz mesajlaşma yok." : "No conversation with this contact yet."}</div>
                </div>
              )}
            </section>

            <div className="space-y-5 p-4 md:overflow-y-auto">
              <label className="ea-label">
                {tr ? "Aşama" : "Stage"}
                <select
                  value={lead.stageId}
                  disabled={busy}
                  onChange={async (event) => {
                    setError("");
                    await onMoveStage(lead.id, event.target.value);
                    await loadLead();
                  }}
                  className="ea-input mt-1.5 font-normal normal-case tracking-normal"
                >
                  {stages.map((stage) => <option key={stage.id} value={stage.id}>{tr ? stage.nameTr : stage.name}</option>)}
                </select>
              </label>
              <label className="ea-label">
                {tr ? "Atanan temsilci" : "Assigned agent"}
                <select
                  value={lead.ownerUserId ?? ""}
                  disabled={busy}
                  onChange={(event) => void assign(event.target.value || null)}
                  className="ea-input mt-1.5 font-normal normal-case tracking-normal"
                >
                  <option value="">{tr ? "Atanmamış" : "Unassigned"}</option>
                  {users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
                </select>
              </label>

              <form onSubmit={saveDetails} className="space-y-3 border-t border-slate-100 pt-4">
                <label className="ea-label">
                  {tr ? "Beklenen değer (TRY)" : "Expected value (TRY)"}
                  <input type="number" min="0" step="any" value={details.expectedValue} onChange={(event) => setDetails({ ...details, expectedValue: event.target.value })} className="ea-input mt-1.5 font-normal normal-case tracking-normal" />
                </label>
                <label className="ea-label">
                  {tr ? "Sonraki takip" : "Next follow-up"}
                  <input type="datetime-local" value={details.nextFollowupAt} onChange={(event) => setDetails({ ...details, nextFollowupAt: event.target.value })} className="ea-input mt-1.5 font-normal normal-case tracking-normal" />
                </label>
                <label className="ea-label">
                  {tr ? "Notlar" : "Notes"}
                  <textarea rows={3} maxLength={10_000} value={details.notes} onChange={(event) => setDetails({ ...details, notes: event.target.value })} className="ea-input mt-1.5 resize-y font-normal normal-case tracking-normal" />
                </label>
                <div className="flex items-center justify-end gap-2">
                  {saved ? <span role="status" className="text-xs font-semibold text-emerald-700">{tr ? "Kaydedildi" : "Saved"}</span> : null}
                  <button disabled={busy} className="ea-btn-sm"><Save className="h-3.5 w-3.5" />{tr ? "Kaydet" : "Save"}</button>
                </div>
              </form>

              <div className="space-y-2 border-t border-slate-100 pt-4">
                <div className="ea-label">{tr ? "Görevler" : "Tasks"}</div>
                {lead.tasks.map((task) => (
                  <div key={task.id} className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className={cn("break-words", task.status !== "open" && "text-slate-500 line-through")}>{task.title}</div>
                      {task.dueAt ? <div className="text-xs text-slate-500">{formatDate(task.dueAt, dateLocale)}</div> : null}
                    </div>
                    {task.status === "open" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          if (await send(`/api/tasks/${task.id}`, "PATCH", { status: "done" })) await loadLead();
                        }}
                        className="ea-btn-sm shrink-0"
                      >
                        <Check className="h-3.5 w-3.5" />{tr ? "Bitti" : "Done"}
                      </button>
                    ) : null}
                  </div>
                ))}
                <form onSubmit={addTask} className="space-y-2">
                  <input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} maxLength={200} aria-label={tr ? "Yeni görev" : "New task"} placeholder={tr ? "Yeni görev" : "New task"} className="ea-input" />
                  <div className="flex gap-2">
                    <input type="datetime-local" value={taskDue} onChange={(event) => setTaskDue(event.target.value)} aria-label={tr ? "Görev tarihi" : "Task due date"} className="ea-input" />
                    <button disabled={busy || !taskTitle.trim()} className="ea-btn-sm"><Plus className="h-3.5 w-3.5" />{tr ? "Ekle" : "Add"}</button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}

function senderLabel(senderType: string, tr: boolean) {
  if (senderType === "contact") return tr ? "Müşteri" : "Customer";
  if (senderType === "agent") return tr ? "Temsilci" : "Agent";
  if (senderType === "bot") return "AI";
  return tr ? "Sistem" : "System";
}
