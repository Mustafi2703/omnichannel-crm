"use client";

import { useEffect, useState } from "react";
import { CalendarClock, CalendarDays, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { useLocale } from "@/components/ClientProviders";
import { EmptyState, PageHeader } from "@/components/PageHeader";
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  EVENT_STATUSES,
  EVENT_STATUS_LABELS,
  type EventCategory,
  type EventStatus,
} from "@/lib/event-options";
import { formatDate, cn, toDateTimeInput } from "@/lib/utils";

type EventRow = {
  id: string;
  title: string;
  startsAt: string;
  description?: string | null;
  status: EventStatus;
  category: EventCategory;
  comments?: string | null;
  contact?: { displayName: string } | null;
  owner?: { name: string } | null;
};

export default function EventsPage() {
  const { locale } = useLocale();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [category, setCategory] = useState<EventCategory>("other");
  const [tab, setTab] = useState<EventStatus | "all">("all");
  const [editing, setEditing] = useState<{ id: string; title: string; startsAt: string; category: EventCategory } | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draftComments, setDraftComments] = useState<Record<string, string>>({});

  const load = async () => {
    const r = await fetch("/api/events");
    const data = await r.json();
    setEvents(data.events || []);
    const next: Record<string, string> = {};
    for (const event of data.events || []) next[event.id] = event.comments || "";
    setDraftComments(next);
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async (url: string, method: "POST" | "PATCH" | "DELETE", body?: object) => {
    setError("");
    const response = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    if (!response?.ok) setError(locale === "tr" ? "İşlem kaydedilemedi. Lütfen tekrar deneyin." : "That could not be saved. Please try again.");
    return Boolean(response?.ok);
  };

  const create = async () => {
    if (!title.trim() || !startsAt) return;
    if (!(await save("/api/events", "POST", { title, category, startsAt: new Date(startsAt).toISOString() }))) return;
    setTitle("");
    setStartsAt("");
    setCategory("other");
    void load();
  };

  const update = async (id: string, patch: { status?: string; comments?: string; title?: string; startsAt?: string; category?: EventCategory }) => {
    setBusyId(id);
    const ok = await save(`/api/events/${id}`, "PATCH", patch);
    setBusyId(null);
    void load();
    return ok;
  };

  const remove = async (event: EventRow) => {
    if (!window.confirm(locale === "tr" ? `"${event.title}" silinsin mi? Bu işlem geri alınamaz.` : `Delete "${event.title}"? This cannot be undone.`)) return;
    setBusyId(event.id);
    await save(`/api/events/${event.id}`, "DELETE");
    setBusyId(null);
    void load();
  };

  const saveEdit = async () => {
    if (!editing || !editing.title.trim() || !editing.startsAt) return;
    const { id, title, category } = editing;
    if (await update(id, { title, category, startsAt: new Date(editing.startsAt).toISOString() })) setEditing(null);
  };

  const lang = locale === "tr" ? "tr" : "en";
  const visible = tab === "all" ? events : events.filter((event) => event.status === tab);
  const categorySelect = (value: EventCategory, onChange: (next: EventCategory) => void) => (
    <select
      aria-label={locale === "tr" ? "Kategori" : "Category"}
      value={value}
      onChange={(e) => onChange(e.target.value as EventCategory)}
      className="ea-input"
    >
      {EVENT_CATEGORIES.map((key) => (
        <option key={key} value={key}>
          {EVENT_CATEGORY_LABELS[key][lang]}
        </option>
      ))}
    </select>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CalendarDays}
        title={locale === "tr" ? "Takvim ve görüşmeler" : "Calendar and meetings"}
        description={
          locale === "tr"
            ? "Oluşturduktan sonra durum ve yorum ekleyebilirsiniz."
            : "Add status and comments after creating an entry."
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <div className="ea-card-pad space-y-3 border-t-4 border-t-ea-600 lg:sticky lg:top-24">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={locale === "tr" ? "Görüşme başlığı" : "Meeting title"}
            className="ea-input"
          />
          {categorySelect(category, setCategory)}
          <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="ea-input sm:flex-1 lg:flex-none"
            />
            <button onClick={create} className="ea-btn-primary">
              <Plus className="h-4 w-4" />
              {locale === "tr" ? "Ekle" : "Add"}
            </button>
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          <div className="overflow-x-auto pb-1">
            <div className="ea-seg">
              {(["all", ...EVENT_STATUSES] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tab === key}
                  onClick={() => setTab(key)}
                  className={cn("ea-seg-item whitespace-nowrap", tab === key && "ea-seg-item-active")}
                >
                  {key === "all" ? (locale === "tr" ? "Tümü" : "All") : EVENT_STATUS_LABELS[key][lang]}
                  <span className="opacity-70">{key === "all" ? events.length : events.filter((event) => event.status === key).length}</span>
                </button>
              ))}
            </div>
          </div>
          {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p> : null}
          {visible.map((event) => (
            <div key={event.id} className="ea-card p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-ea-50 to-aqua-50 text-ea-600 ring-1 ring-inset ring-ea-600/10">
                    <CalendarClock className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="break-words font-bold text-ea-950">{event.title}</div>
                    <span className="ea-chip mt-1">{EVENT_CATEGORY_LABELS[event.category][lang]}</span>
                    <div className="mt-0.5 text-sm text-slate-500">
                      {formatDate(event.startsAt, locale === "tr" ? "tr-TR" : "en-US")} ·{" "}
                      {event.contact?.displayName || event.owner?.name || "—"}
                    </div>
                  </div>
                </div>
                <select
                  disabled={busyId === event.id}
                  value={event.status || "scheduled"}
                  onChange={(e) => update(event.id, { status: e.target.value })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-wide disabled:opacity-60",
                    {
                      "border-ea-200 bg-ea-50 text-ea-700": !event.status || event.status === "scheduled",
                      "border-emerald-200 bg-emerald-50 text-emerald-700": event.status === "completed",
                      "border-amber-200 bg-amber-50 text-amber-700": event.status === "confirmed",
                      "border-red-200 bg-red-50 text-red-700": event.status === "cancelled" || event.status === "no_show",
                    },
                  )}
                >
                  {EVENT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {EVENT_STATUS_LABELS[status][lang]}
                    </option>
                  ))}
                </select>
              </div>
              {editing?.id === event.id ? (
                <div className="mt-4 grid gap-3 rounded-xl border border-ea-900/[0.08] bg-ea-50/40 p-3 sm:grid-cols-2">
                  <input
                    aria-label={locale === "tr" ? "Başlık" : "Title"}
                    value={editing.title}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    className="ea-input sm:col-span-2"
                  />
                  <input
                    aria-label={locale === "tr" ? "Tarih ve saat" : "Date and time"}
                    type="datetime-local"
                    value={editing.startsAt}
                    onChange={(e) => setEditing({ ...editing, startsAt: e.target.value })}
                    className="ea-input"
                  />
                  {categorySelect(editing.category, (next) => setEditing({ ...editing, category: next }))}
                  <div className="flex justify-end gap-2 sm:col-span-2">
                    <button type="button" onClick={() => setEditing(null)} className="ea-btn-sm">
                      {locale === "tr" ? "Vazgeç" : "Cancel"}
                    </button>
                    <button type="button" disabled={busyId === event.id} onClick={saveEdit} className="ea-btn-primary rounded-lg px-2.5 py-1.5 text-xs">
                      <Save className="h-3.5 w-3.5" />
                      {locale === "tr" ? "Kaydet" : "Save"}
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                <label className="ea-label">{locale === "tr" ? "Yorumlar" : "Comments"}</label>
                <textarea
                  value={draftComments[event.id] || ""}
                  onChange={(e) => setDraftComments((prev) => ({ ...prev, [event.id]: e.target.value }))}
                  rows={2}
                  className="ea-input resize-y"
                  placeholder={locale === "tr" ? "Görüşme sonrası not…" : "Post-meeting note…"}
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    disabled={busyId === event.id}
                    onClick={() => setEditing({ id: event.id, title: event.title, startsAt: toDateTimeInput(event.startsAt), category: event.category })}
                    className="ea-btn-sm"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {locale === "tr" ? "Düzenle" : "Edit"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === event.id}
                    onClick={() => remove(event)}
                    className="ea-btn-danger rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {locale === "tr" ? "Sil" : "Delete"}
                  </button>
                  <button
                    disabled={busyId === event.id}
                    onClick={() => update(event.id, { comments: draftComments[event.id] || "" })}
                    className="ea-btn-sm"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {locale === "tr" ? "Yorumu kaydet" : "Save comment"}
                  </button>
                </div>
              </div>
            </div>
          ))}
          {!visible.length ? (
            <div className="ea-card border-dashed">
              <EmptyState icon={CalendarDays} title={locale === "tr" ? "Bu sekmede etkinlik yok." : "No events in this tab."} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
