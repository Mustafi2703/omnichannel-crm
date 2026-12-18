/** Customer-facing widget header. Internal names such as "Staging" are not shown. */
export function publicChatTitle(name?: string | null, explicit?: string | null) {
  const chosen = (explicit || name || "")
    .replace(/\bstaging\b/gi, " ")
    .replace(/[-–—|/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (chosen || "EA Global Water").slice(0, 80);
}
