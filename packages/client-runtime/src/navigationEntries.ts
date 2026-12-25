import { msg } from "gt-i18n";

export const OPTIONAL_NAVIGATION_ENTRIES = [
  "dashboard",
  "pullRequests",
  "issues",
  "usage",
] as const;

export const NAVIGATION_ENTRY_LABELS = {
  dashboard: msg({ context: "sidebar link to cards for each project" })`Dashboard`,
  pullRequests: msg("Pull requests"),
  issues: msg({ context: "sidebar link to the list of issues" })`Issues`,
  usage: msg("Usage"),
};
