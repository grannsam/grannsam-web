/** The four statuses the app writes, with the Swedish label and badge colour each one gets. */
export const REPORT_STATUS: Record<string, { label: string; tone: "amber" | "green" | "grey" | "red" }> = {
  pending: { label: "Väntar", tone: "amber" },
  ongoing: { label: "Pågår", tone: "green" },
  resolved: { label: "Löst", tone: "grey" },
  put_down: { label: "Avskrivet", tone: "grey" },
};

export function statusOf(status: string | null | undefined) {
  return REPORT_STATUS[status ?? ""] ?? { label: status ?? "Okänt", tone: "grey" as const };
}

export function isOpen(status: string | null | undefined): boolean {
  return status !== "resolved" && status !== "put_down";
}
