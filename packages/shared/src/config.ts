import { z } from "zod";

// Shape of settings/config, per docs/CONFIG.md. Everything personal lives here,
// never hard-coded: see docs/CONFIG.md "Rules for contributors".

export const accountSchema = z.object({
  key: z.string(),
  label: z.string(),
  provider: z.enum(["gmail", "outlook"]),
  email: z.string(),
  composio: z.object({
    mail: z.string(),
    calendar: z.string(),
  }),
  calendarId: z.string().optional(),
  webMailUrl: z.string().optional(),
});

export type Account = z.infer<typeof accountSchema>;

export const freeAgentClientSchema = z.object({
  workLogCompanyId: z.union([z.string(), z.number()]),
  contactName: z.string().optional(),
  contactUrl: z.string().optional(),
});

export const freeAgentSchema = z.object({
  subdomain: z.string(),
  composio: z.string(),
  clients: z.array(freeAgentClientSchema).default([]),
  invoiceDefaults: z.object({
    paymentTermsDays: z.number().default(14),
    comments: z.string().default(""),
    itemDescription: z.string().default("Week commencing {d}/{m}/{yyyy}"),
  }),
});

export const configSchema = z.object({
  owner: z.object({
    name: z.string(),
    aliases: z.array(z.string()).default([]),
    timezone: z.string().default("Europe/London"),
  }),
  accounts: z.array(accountSchema).default([]),
  freeagent: freeAgentSchema.optional(),
  briefing: z
    .object({
      opsGroups: z.array(z.string()).default([]),
      chatSpaces: z.array(z.string()).default([]),
    })
    .default({ opsGroups: [], chatSpaces: [] }),
  notes: z
    .object({ meetingLookaheadMinutes: z.number().default(10) })
    .default({ meetingLookaheadMinutes: 10 }),
  timer: z.object({ idleMinutes: z.number().default(10) }).default({ idleMinutes: 10 }),
  chrome: z.object({ reuseTab: z.boolean().default(true) }).default({ reuseTab: true }),
});

export type Config = z.infer<typeof configSchema>;

export function parseConfig(data: unknown): Config {
  return configSchema.parse(data);
}
