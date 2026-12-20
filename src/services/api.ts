// The one place the UI imports data functions from.
// It hands back the demo implementation or the real backend one, depending on config.

import { isDemoMode } from "./config";
import { demoApi } from "./demoApi";
import { httpApi, type ApiService } from "./httpApi";

export const api: ApiService = isDemoMode ? demoApi : httpApi;

export { isDemoMode };
export type { MessageInput, TicketUpdate, UserInput } from "./httpApi";
