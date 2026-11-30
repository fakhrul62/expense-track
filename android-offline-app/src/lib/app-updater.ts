import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export interface UpdateState { currentVersion: string; currentCode: number; latestVersion?: string; latestCode?: number; available: boolean; ready: boolean; canInstall: boolean; channel?: "stable" | "beta"; isBeta?: boolean }
interface Updater {
  getState(): Promise<UpdateState>;
  check(options?: { beta?: boolean }): Promise<UpdateState>;
  download(): Promise<UpdateState>;
  install(): Promise<{ status: "permission" | "installer" }>;
  cancelDownload(): Promise<void>;
  addListener(name: "downloadProgress", listener: (event: {percent: number}) => void): Promise<PluginListenerHandle>;
}
export const appUpdater = registerPlugin<Updater>("AppUpdater");
export const updateAvailable = (state: UpdateState | null) => !!state?.available && Number.isInteger(state.latestCode) && state.latestCode! > state.currentCode;
const BETA_KEY = "exptrack:beta-updates";
export function isBetaPreference(): boolean {
  try { return typeof localStorage !== "undefined" && localStorage.getItem(BETA_KEY) === "1"; } catch { return false; }
}
export function setBetaPreference(enabled: boolean): void {
  try { if (typeof localStorage !== "undefined") localStorage.setItem(BETA_KEY, enabled ? "1" : "0"); } catch { /* Storage can be unavailable. */ }
}
