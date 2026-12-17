// Timestamps are stored in UTC and shown in Malaysia time.
const TZ = "Asia/Kuala_Lumpur";
const dateTime = new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeStyle: "short", timeZone: TZ });
const date = new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeZone: TZ });

export const formatDateTime = (iso: string | Date) => dateTime.format(new Date(iso));
export const formatDate = (iso: string | Date) => date.format(new Date(iso));

// Money is integer sen everywhere internally; only the display converts to RM.
export const formatMoney = (sen: number) =>
  new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(sen / 100);
