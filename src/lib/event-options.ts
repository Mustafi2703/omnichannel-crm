export const EVENT_STATUSES = ["scheduled", "confirmed", "completed", "cancelled", "no_show"] as const;
export const EVENT_CATEGORIES = ["incoming_call", "outgoing_call", "info", "other"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_STATUS_LABELS: Record<EventStatus, { tr: string; en: string }> = {
  scheduled: { tr: "Planlandı", en: "Scheduled" },
  confirmed: { tr: "Onaylandı", en: "Confirmed" },
  completed: { tr: "Tamamlandı", en: "Completed" },
  cancelled: { tr: "İptal Edildi", en: "Cancelled" },
  no_show: { tr: "Gelmedi", en: "No show" },
};

export const EVENT_CATEGORY_LABELS: Record<EventCategory, { tr: string; en: string }> = {
  incoming_call: { tr: "Gelen Arama", en: "Incoming call" },
  outgoing_call: { tr: "Giden Arama", en: "Outgoing call" },
  info: { tr: "Bilgi", en: "Information" },
  other: { tr: "Diğer", en: "Other" },
};
