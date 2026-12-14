import { createFileRoute } from "@tanstack/react-router";
import { ModelRosterSettings } from "../components/settings/ModelRosterSettings";

export const Route = createFileRoute("/_chat/settings/model-roster")({
  component: ModelRosterSettings,
});
