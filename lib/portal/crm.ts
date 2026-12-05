export const CRM_STATUSES = [
  "not_contacted",
  "contacted",
  "replied",
  "interested",
  "not_now",
  "not_interested",
  "bounced",
  "opted_out",
] as const;

export type CrmStatus = (typeof CRM_STATUSES)[number];

export const CRM_REPLY_OUTCOMES = [
  "interested",
  "not_now",
  "not_interested",
  "wrong_person",
  "opt_out",
  "bounce",
  "out_of_office",
] as const;

export type CrmReplyOutcome = (typeof CRM_REPLY_OUTCOMES)[number];

export function crmStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "not_contacted":
      return "Ej kontaktad";
    case "contacted":
      return "Kontaktad";
    case "replied":
      return "Svarat";
    case "interested":
      return "Intresserad";
    case "not_now":
      return "Inte nu";
    case "not_interested":
      return "Inte intresserad";
    case "bounced":
      return "Studsat";
    case "opted_out":
      return "Avregistrerad";
    default:
      return "Okänd";
  }
}

export function crmStatusTone(status: string | null | undefined): string {
  switch (status) {
    case "interested":
    case "replied":
      return "green";
    case "contacted":
    case "not_now":
      return "amber";
    case "bounced":
    case "opted_out":
    case "not_interested":
      return "red";
    default:
      return "grey";
  }
}

export function crmVerificationLabel(status: string | null | undefined): string {
  switch (status) {
    case "confirmed":
      return "Bekräftad";
    case "probable":
      return "Sannolik";
    case "excluded":
      return "Undantagen";
    default:
      return "Okänd";
  }
}

export function replaceTemplate(
  template: string,
  values: Record<string, string | null | undefined>,
): string {
  return template.replace(/\{\{\{\s*([a-z_]+)\s*\}\}\}|\{\{\s*([a-z_]+)\s*\}\}/gi, (_match, triple, dual) => {
    const key = String(triple ?? dual).toLowerCase();
    return values[key] ?? "";
  });
}
