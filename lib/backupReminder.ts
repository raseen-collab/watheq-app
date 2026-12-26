/** متى يظهر تذكير النسخة الشهرية — نقيّ ليُختبر (components/BackupReminder) */
export const BACKUP_EVERY_DAYS = 30;
export const FIRST_BACKUP_AFTER_DAYS = 14;

export function backupDue(o: { lastBackup?: string | null; since?: string | null; snoozeUntil?: string | null; now: Date }): null | { days: number | null } {
  const now = o.now.getTime();
  const snooze = o.snoozeUntil ? Date.parse(o.snoozeUntil) : NaN;
  if (Number.isFinite(snooze) && snooze > now) return null;
  const last = o.lastBackup ? Date.parse(o.lastBackup) : NaN;
  if (Number.isFinite(last)) {
    const days = Math.floor((now - last) / 86400000);
    return days >= BACKUP_EVERY_DAYS ? { days } : null;
  }
  const since = o.since ? Date.parse(o.since) : NaN;
  if (!Number.isFinite(since)) return null;
  return (now - since) / 86400000 >= FIRST_BACKUP_AFTER_DAYS ? { days: null } : null;
}

/** (26 ديسمبر 2026) النسخة الشهرية التي تصل تليجرام نسخة كاملة أيضًا — كان المكتب المربوط يُقال له «لم تحفظ نسخة بعد» */
export function latestCopy(a?: string | null, b?: string | null): string | null {
  const ta = a ? Date.parse(a) : NaN, tb = b ? Date.parse(b) : NaN;
  if (!Number.isFinite(ta)) return Number.isFinite(tb) ? b! : null;
  return Number.isFinite(tb) && tb > ta ? b! : a!;
}
