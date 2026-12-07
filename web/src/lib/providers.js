// Single source of truth for the AI providers the UI knows about.
export const PROVIDER_KEYS = ["nvidia", "openrouter", "freemodel"];

export const PROVIDERS = {
  nvidia: { label: "NVIDIA", mark: "N", envKey: "NVIDIA_API_KEY" },
  openrouter: { label: "OpenRouter", mark: "OR", envKey: "OPENROUTER_API_KEY" },
  freemodel: { label: "FreeModel", mark: "FM", envKey: "FREEMODEL_API_KEY", dashboard: "https://freemodel.in/dashboard" },
};

export const isProvider = (value) => PROVIDER_KEYS.includes(value);
export const normalizeProvider = (value) => (isProvider(value) ? value : "openrouter");
