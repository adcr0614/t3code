import { createFileRoute } from "@tanstack/react-router";

import { ProjectsDashboardPage } from "../components/dashboard/ProjectsDashboardPage";

export const Route = createFileRoute("/_chat/dashboard")({
  component: ProjectsDashboardPage,
});
