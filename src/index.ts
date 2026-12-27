import { createApp } from "./app.js";
import { warmupLiveSources } from "./live/runtime.js";

const port = Number(process.env.PORT) || 3000;
const app = createApp();

void warmupLiveSources();

app.listen(port, "0.0.0.0", () => {
  console.log(`credentialing-os listening on ${port}`);
});
