import { z } from "zod";

export const departments = {
  sales: "Sales",
  finance: "Finance",
  recovery: "Recovery",
  service: "Customer Service and Complaints",
  marketing: "Marketing and Leads",
  transfers: "File Transfer and Possession",
} as const;
export type Department = keyof typeof departments;

export const recordTypes = {
  booking: { title: "Plot booking", department: "sales", required: ["plot", "customer", "phone", "pricePkr"], optional: ["area", "tokenPkr", "paymentMethod", "installmentPlan", "dealer"] },
  payment: { title: "Payment received", department: "finance", required: ["plot", "amountPkr", "date"], optional: ["reference", "paymentMethod", "customer"] },
  feeDispute: { title: "Fee dispute", department: "finance", required: ["plot", "issue"], optional: ["date", "reference"] },
  promise: { title: "Payment promise", department: "recovery", required: ["plot", "amountPkr", "date"], optional: ["customer", "reportedDues", "remainingPlan"] },
  complaint: { title: "Service complaint", department: "service", required: ["location", "issue"], optional: ["duration", "phone"] },
  lead: { title: "Sales lead", department: "marketing", required: ["area", "budgetPkr"], optional: ["phone", "customer", "block"] },
  transfer: { title: "File transfer", department: "transfers", required: ["plot", "customer", "request"], optional: ["phone", "date"] },
  possession: { title: "Possession request", department: "transfers", required: ["plot", "request"], optional: ["customer", "phone", "date"] },
} as const;

export const sourceSchema = z.string().trim().min(1).max(8000);
export const recordSchema = z.object({
  type: z.enum(Object.keys(recordTypes) as [keyof typeof recordTypes, ...(keyof typeof recordTypes)[]]),
  fields: z.record(z.string().max(32), z.string().trim().min(1).max(500)),
  evidence: z.string().trim().min(1).max(800),
  question: z.string().trim().min(1).max(500).nullable(),
}).strict().superRefine((record, context) => {
  const type = recordTypes[record.type];
  const fields: readonly string[] = [...type.required, ...type.optional];
  for (const key of Object.keys(record.fields)) {
    if (!fields.includes(key)) context.addIssue({ code: "custom", path: ["fields", key], message: "Unexpected field" });
    if (key.endsWith("Pkr") && !(key === "budgetPkr" ? /^\d{1,12}(?:-\d{1,12})?$/ : /^\d{1,12}$/).test(record.fields[key])) {
      context.addIssue({ code: "custom", path: ["fields", key], message: "Use rupees as digits. A budget range may use a hyphen." });
    }
  }
});
export type InboxRecord = z.infer<typeof recordSchema>;

export type LookupResult = { tool: string; query: string; matches: Record<string, unknown>[] };

export function missingFields(record: InboxRecord) {
  return recordTypes[record.type].required.filter((field) => !record.fields[field]);
}
