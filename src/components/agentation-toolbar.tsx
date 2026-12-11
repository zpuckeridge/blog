import { Agentation } from "agentation";

import { siteName } from "@/lib/site";

const AGENTATION_ENDPOINT = "http://localhost:4747";

const AgentationToolbar = () => (
  <Agentation appName={siteName} endpoint={AGENTATION_ENDPOINT} />
);

export default AgentationToolbar;
