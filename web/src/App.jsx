import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Ghost, Globe, MoreVertical, Menu, Monitor, Moon, PanelLeftOpen, Plus, Sun, X } from "lucide-react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import Composer from "./components/Composer.jsx";
import { PROVIDERS, PROVIDER_KEYS, isProvider } from "./lib/providers.js";
import Message from "./components/Message.jsx";
import MemoryPage from "./pages/MemoryPage.jsx";
import CodePage from "./pages/CodePage.jsx";
import DevicesPage from "./pages/DevicesPage.jsx";
import UsagePage from "./pages/UsagePage.jsx";
import Skeleton from "./components/Skeleton.jsx";
import { deferDelete } from "./lib/toast.js";
import Splash from "./components/Splash.jsx";
import { cacheList, cacheMessages, getCachedList, getCachedMessages } from "./lib/offlineCache.js";
import BentoWelcome from "./components/BentoWelcome.jsx";
import ModelPicker from "./components/ModelPicker.jsx";
import Sidebar from "./components/Sidebar.jsx";
import {
  chatToMarkdown, createId, deriveTitle, downloadText, loadHistory, readActiveId,
  safeFilename, titleFromText, writeActiveId,
} from "./lib/history.js";
import { prepareImage } from "./lib/image.js";
import SidePanel from "./components/SidePanel.jsx";
import { MAX_UPLOAD_BYTES, dataUrlToBlob, uploadFile } from "./lib/upload.js";
import { readDelta, readEvents } from "./lib/stream.js";
import { splitThink } from "./lib/think.js";
import { useAuth } from "./auth/AuthContext.jsx";
import { ACCOUNT_API, apiFetch, apiRequest, CHAT_API, CONVERSATIONS_API, IS_NATIVE, MODELS_API } from "./auth/api.js";
import { runBackHandler, showToast, useBackHandler } from "./lib/backStack.js";
import {
  ForgotPasswordPage, LoginPage, ProfilePage, RegisterPage, ResetPasswordPage,
  SettingsPage, VerifyEmailPage,
} from "./pages/AccountPages.jsx";

const MEMORY_API = "/.netlify/functions/memory";
const MODEL_KEY = "nemotron-workbench-model";
const THEME_KEY = "nemotron-workbench-theme";
const SIDEBAR_KEY = "nemotron-workbench-sidebar-collapsed";
const REFRESH_MS = 5 * 60 * 1000;
const DEFAULT_MODELS = {
  nvidia: "nvidia/nemotron-3.5-lightning-30b-a3b",
  openrouter: "nvidia/nemotron-3.5-lightning:free",
  freemodel: "deepseek-v4.1-flash-1017",
};
const EMPTY_PROVIDERS = Object.fromEntries(
  PROVIDER_KEYS.map((key) => [key, { models: [], configured: null, error: "" }]),
);
const NO_MESSAGES = [];
const SERVICE_MISSING = "The API wasn't found. Start the backend (`npm run dev` in /backend) or set VITE_API_BASE_URL to your deployed API.";

const readStore = (key) => { try { return window.localStorage.getItem(key); } catch { return null; } };
const writeStore = (key, value) => { try { window.localStorage.setItem(key, value); } catch { /* storage unavailable */ } };

function timestamp(value) {
  const parsed = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

// Joins the newest page from the server onto the messages already on screen (older pages stay).
function mergeLatest(existing, incoming) {
  if (!existing.length || !incoming.length) return incoming;
  const start = existing.findIndex((m) => m.id === incoming[0].id);
  return start > 0 ? [...existing.slice(0, start), ...incoming] : incoming;
}

function sameMessages(a, b) {
  return a.length === b.length && a.every((m, i) => (
    m.id === b[i].id && m.content === b[i].content && m.error === b[i].error && m.reasoning === b[i].reasoning
  ));
}

const LIST_PAGE_SIZE = 4; // conversations fetched per page; "Load more" fetches the next 4

function mapConversation(raw) {
  return {
    ...raw,
    id: raw.id,
    createdAt: timestamp(raw.createdAt),
    updatedAt: timestamp(raw.updatedAt),
    loaded: false,
    messages: [],
  };
}

function mapMessage(raw) {
  const metadata = raw.metadata || {};
  return {
    id: raw.id,
    role: raw.role,
    content: raw.content || "",
    createdAt: timestamp(raw.createdAt),
    ...(metadata.modelName ? { modelName: metadata.modelName } : {}),
    ...(metadata.reasoning ? { reasoning: metadata.reasoning } : {}),
    ...(metadata.error ? { error: metadata.error } : {}),
    ...(metadata.partial ? { partial: true } : {}),
    ...(metadata.truncated ? { truncated: true } : {}),
    ...(metadata.hadImage ? { hadImage: true, imageName: metadata.imageName } : {}),
    ...(metadata.attachment ? { attachment: metadata.attachment } : {}),
  };
}

function readSavedSelection() {
  try {
    const saved = JSON.parse(readStore(MODEL_KEY) || "null");
    if (saved && isProvider(saved.provider) && typeof saved.modelId === "string") return saved;
  } catch { /* ignore */ }
  return null;
}

function pickDefault(providers, selection) {
  const has = (key) => providers[key].models.length > 0;
  let provider = selection.provider;
  if (!selection.modelId) {
    // Prefer a provider whose key is set on the server, then fall back to whichever has models.
    provider = PROVIDER_KEYS.find((key) => providers[key].configured && has(key))
      || ["openrouter", "nvidia", "freemodel"].find(has)
      || provider;
  }
  const list = providers[provider].models;
  if (!list.length) return null;
  const model = list.find((m) => m.id === DEFAULT_MODELS[provider])
    || (provider === "openrouter" && list.find((m) => m.id === "openrouter/free"))
    || list[0];
  return { provider, modelId: model.id };
}

// Turns the stored conversation into what the server accepts: no failed turns, think-tags removed,
// images only for vision models (newest three), and sizes within the server limits.
function buildPayload(messages, model) {
  const recent = messages.slice(-20);
  let imagesLeft = 3;
  const out = [];
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const m = recent[i];
    if (m.streaming || m.error) continue;
    let text = m.role === "assistant" ? splitThink(m.content).answer : (m.content || "").trim();
    text = text.slice(0, 15_900);
    let image = "";
    const file = m.role === "user" ? m.attachment : null;
    if (m.role === "user" && m.imageDataUrl) {
      if (model.vision && imagesLeft > 0) { image = m.imageDataUrl; imagesLeft -= 1; }
      else text = `${text ? `${text}\n\n` : ""}[An image was attached here, but it is not available to this model.]`;
    } else if (file?.kind === "image") {
      // Saved image: the server loads it back from Cloudinary (vision models, newest three only).
      if (model.vision && imagesLeft > 0) imagesLeft -= 1;
      else text = `${text ? `${text}\n\n` : ""}[An image was attached here, but it is not available to this model.]`;
    } else if (m.role === "user" && m.hadImage && !file) {
      text = `${text ? `${text}\n\n` : ""}[An image was attached here, but it is no longer available.]`;
    }
    if (!text && !image && !file) continue;
    out.push({
      role: m.role, content: text,
      ...(image ? { imageDataUrl: image, imageName: m.imageName } : {}),
      ...(file ? { attachment: { publicId: file.publicId } } : {}),
    });
  }
  out.reverse();
  while (out.length && out[0].role !== "user") out.shift();
  const merged = [];
  for (const m of out) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === m.role && !prev.imageDataUrl && !m.imageDataUrl && !prev.attachment && !m.attachment) prev.content = `${prev.content}\n\n${m.content}`.slice(0, 15_900);
    else merged.push({ ...m });
  }
  return merged;
}

function useTheme() {
  const [theme, setTheme] = useState(() => {
    const saved = readStore(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  });
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", theme);
    writeStore(THEME_KEY, theme);
    const dark = theme === "dark" || (theme === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0b0e13" : "#e9edf2");
  }, [theme]);
  const cycle = () => setTheme((t) => (t === "system" ? "light" : t === "light" ? "dark" : "system"));
  return [theme, cycle, setTheme];
}

function Workbench() {
  const { user, logout, refresh, offline, setOffline } = useAuth();
  const offlineRef = useRef(false);
  useEffect(() => { offlineRef.current = offline; }, [offline]);

  // The offline notice is shown briefly (4 s), not permanently; the message box stays locked while offline.
  const [offlineNotice, setOfflineNotice] = useState(false);
  useEffect(() => {
    if (!offline) { setOfflineNotice(false); return undefined; }
    setOfflineNotice(true);
    const timer = setTimeout(() => setOfflineNotice(false), 4000);
    return () => clearTimeout(timer);
  }, [offline]);
  const navigate = useNavigate();
  const [initial] = useState(() => {
    const saved = readSavedSelection();
    return {
      selection: saved || { provider: "openrouter", modelId: "" },
      activeId: readActiveId(),
    };
  });

  const [chats, setChats] = useState([]);
  const [conversationList, setConversationList] = useState([]);
  const [activeId, setActiveId] = useState(initial.activeId);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(true);
  const [messagePage, setMessagePage] = useState({ hasMore: false, nextCursor: null });
  const [chatLoading, setChatLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [localChats, setLocalChats] = useState(() => loadHistory().chats);
  const [selection, setSelection] = useState(initial.selection);
  const [providers, setProviders] = useState(EMPTY_PROVIDERS);
  const [catalogReady, setCatalogReady] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [input, setInput] = useState("");
  const [pendingImage, setPendingImage] = useState(null);
  const [busyChatId, setBusyChatId] = useState(null);
  const [banner, setBanner] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  useBackHandler(drawerOpen, () => setDrawerOpen(false));
  useBackHandler(confirmLogout, () => setConfirmLogout(false));
  const [collapsed, setCollapsed] = useState(() => readStore(SIDEBAR_KEY) === "1");
  const [dragActive, setDragActive] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [theme, cycleTheme, setTheme] = useTheme();

  const [suggestions, setSuggestions] = useState([]);
  const [webSearch, setWebSearch] = useState(false);
  const webRef = useRef(false);
  webRef.current = webSearch;
  const [temporary, setTemporary] = useState(false);
  const tempIds = useRef(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  useBackHandler(menuOpen, () => setMenuOpen(false));
  const busyRef = useRef(null);
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const stickRef = useRef(true);
  const dragDepth = useRef(0);
  const firstListLoadRef = useRef(true);
  const listRequestRef = useRef(0);
  const lastQueryRef = useRef("");
  const lastRefreshAtRef = useRef(0);
  const listLengthRef = useRef(0);
  const conversationListRef = useRef([]);
  const [hasMoreChats, setHasMoreChats] = useState(false);
  const [loadingMoreChats, setLoadingMoreChats] = useState(false);
  const conversationRequestRef = useRef(0);

  const activeChat = useMemo(() => chats.find((c) => c.id === activeId) || null, [chats, activeId]);
  const messages = activeChat?.messages || NO_MESSAGES;
  const activeProvider = providers[selection.provider] || EMPTY_PROVIDERS.nvidia;
  const selectedModel = activeProvider.models.find((m) => m.id === selection.modelId) || null;
  const keyMissing = activeProvider.configured === false;
  const busy = busyChatId !== null;

  const flash = useCallback((text, kind = "error") => setBanner({ text, kind, id: Date.now() }), []);

  const loadConversation = useCallback(async (id, { before = "", append = false, silent = false } = {}) => {
    if (tempIds.current.has(id)) return;
    const requestId = ++conversationRequestRef.current;
    if (append) setLoadingOlder(true);
    else if (!silent) setChatLoading(true);
    try {
      const params = new URLSearchParams({ id, limit: "50" });
      if (before) params.set("before", before);
      const data = await apiRequest(`${CONVERSATIONS_API}?${params.toString()}`);
      if (requestId !== conversationRequestRef.current) return;
      const conversation = mapConversation(data.conversation);
      conversation.loaded = true;
      const incoming = data.messages.map(mapMessage);
      setChats((current) => {
        const previous = current.find((chat) => chat.id === id);
        const existingMessages = previous?.messages || [];
        if (silent && previous?.loaded) {
          // Background refresh: keep what is on screen and only add what is new or changed.
          const merged = mergeLatest(existingMessages, incoming);
          if (sameMessages(existingMessages, merged) && previous.title === conversation.title) return current;
          conversation.messages = merged;
          return current.map((chat) => (chat.id === id ? conversation : chat));
        }
        conversation.messages = append
          ? [...incoming, ...existingMessages]
          : incoming;
        return [conversation, ...current.filter((chat) => chat.id !== id)];
      });
      setConversationList((current) => current.map((chat) => (
        chat.id === id ? { ...conversation, messages: [] } : chat
      )));
      if (!silent) setMessagePage({ hasMore: data.hasMore, nextCursor: data.nextCursor });
      setHistoryError("");
      setOffline(false);
    } catch (error) {
      // A quiet refresh never replaces the chat or shows an error: the current screen stays as it is.
      if (silent && error.status !== 401) return;
      const cached = !append && (!error.status || error.status >= 500) ? getCachedMessages(id) : null;
      if (error.status === 401) {
        navigate("/login", { replace: true });
      } else if (cached) {
        // Offline (or the server is asleep): show the copy saved on this device.
        setChats((current) => {
          const previous = current.find((chat) => chat.id === id) || { id, title: "Saved chat", createdAt: Date.now(), updatedAt: Date.now() };
          return [{ ...previous, loaded: true, messages: cached }, ...current.filter((chat) => chat.id !== id)];
        });
        setMessagePage({ hasMore: false, nextCursor: null });
        setOffline(true);
        setHistoryError("");
      } else {
        setHistoryError(error.message || "Could not load this conversation.");
      }
    } finally {
      if (requestId === conversationRequestRef.current) {
        setChatLoading(false);
        setLoadingOlder(false);
      }
    }
  }, [navigate, setOffline]);

  const loadConversationList = useCallback(async (query = "", { append = false, silent = false } = {}) => {
    const requestId = ++listRequestRef.current;
    if (append) setLoadingMoreChats(true);
    else { if (!silent) setHistoryLoading(true); lastQueryRef.current = query; }
    try {
      const skip = append ? listLengthRef.current : 0;
      const data = await apiRequest(`${CONVERSATIONS_API}?q=${encodeURIComponent(query)}&limit=${LIST_PAGE_SIZE}&skip=${skip}`);
      if (requestId !== listRequestRef.current) return;
      const list = (data.conversations || []).map(mapConversation);
      setHasMoreChats(Boolean(data.hasMore));
      if (append) {
        setConversationList((current) => [...current, ...list.filter((item) => !current.some((chat) => chat.id === item.id))]);
        setChats((current) => [...current, ...list.filter((item) => !current.some((chat) => chat.id === item.id))]);
        setHistoryError("");
        return;
      }
      lastRefreshAtRef.current = Date.now();
      setOffline(false);
      if (!query) cacheList(list);
      const shown = conversationListRef.current;
      const unchanged = silent && list.length <= shown.length && list.every((item, i) => (
        item.id === shown[i].id && item.title === shown[i].title && item.pinned === shown[i].pinned
        && timestamp(item.updatedAt) === timestamp(shown[i].updatedAt)
      ));
      if (unchanged) { setHistoryError(""); return; } // nothing changed: leave the sidebar alone
      setConversationList(list);
      setChats((current) => {
        const details = new Map(current.filter((chat) => chat.loaded).map((chat) => [chat.id, chat]));
        const listed = new Set(list.map((chat) => chat.id));
        return [
          ...list.map((summary) => (details.has(summary.id) ? { ...details.get(summary.id), title: summary.title } : summary)),
          ...[...details.values()].filter((chat) => !listed.has(chat.id)),
        ];
      });
      setHistoryError("");
      if (firstListLoadRef.current) {
        firstListLoadRef.current = false;
        // Reopen the most recently used conversation (also one started on another device), newest messages only.
        const newest = [...list].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];
        if (newest) {
          setActiveId(newest.id);
          loadConversation(newest.id);
        } else {
          setActiveId(null);
        }
      }
    } catch (error) {
      if (silent && error.status !== 401) return;
      const unreachable = !error.status || error.status >= 500;
      const saved = unreachable && !append && !query ? getCachedList() : [];
      if (error.status === 401) navigate("/login", { replace: true });
      else if (saved.length) {
        // Offline: keep showing what is saved on this device (the list was already shown from the cache).
        setOffline(true);
        setHistoryError("");
        if (firstListLoadRef.current) {
          firstListLoadRef.current = false;
          const newest = [...saved].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];
          setActiveId(newest.id);
          loadConversation(newest.id);
        }
      } else setHistoryError(error.message || "Could not load your conversations.");
    } finally {
      if (requestId === listRequestRef.current) { setHistoryLoading(false); setLoadingMoreChats(false); }
    }
  }, [loadConversation, navigate, setOffline]);

  const loadMoreChats = useCallback(() => loadConversationList(lastQueryRef.current, { append: true }), [loadConversationList]);

  // Show the saved list immediately (works offline and hides server wake-up time), then refresh from the server.
  useEffect(() => {
    const saved = getCachedList();
    if (saved.length) {
      setConversationList(saved);
      setChats(saved);
      const newest = [...saved].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];
      const messages = newest ? getCachedMessages(newest.id) : null;
      if (newest && messages) {
        setActiveId(newest.id);
        setChats(saved.map((chat) => (chat.id === newest.id ? { ...chat, loaded: true, messages } : chat)));
      }
    }
    loadConversationList("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the newest messages of the open chat saved for offline use (not while a reply is streaming).
  useEffect(() => {
    if (activeChat?.loaded && !activeChat.temporary && !busy) cacheMessages(activeChat.id, activeChat.messages);
  }, [activeChat, busy]);

  const reconnect = useCallback(() => {
    refresh().catch(() => {});
    loadConversationList(lastQueryRef.current);
    if (activeIdRef.current) loadConversation(activeIdRef.current);
  }, [refresh, loadConversationList, loadConversation]);

  // Connection restored while the app is open.
  useEffect(() => {
    const onOnline = () => { if (offlineRef.current) reconnect(); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [reconnect]);

  // ---------- model catalog ----------
  const loadModels = useCallback(async (refresh = false) => {
    setModelsLoading(true);
    try {
      const response = await apiFetch(`${MODELS_API}${refresh ? "?refresh=1" : ""}`, { headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 404 && !data.error) throw new Error(SERVICE_MISSING);
        throw new Error([data.error, data.detail].filter(Boolean).join(" — ") || `Request failed (${response.status}).`);
      }
      const catalog = data.providers || {};
      const list = (value) => (Array.isArray(value) ? value : []);
      setProviders({
        nvidia: { models: list(catalog.nvidia?.models), configured: Boolean(catalog.nvidia?.configured), error: "" },
        openrouter: {
          models: list(catalog.openrouter?.models).filter((m) => !/gemini/i.test(`${m.id} ${m.name}`)),
          configured: Boolean(catalog.openrouter?.configured),
          error: catalog.openrouter?.error || "",
        },
        freemodel: { models: list(catalog.freemodel?.models), configured: Boolean(catalog.freemodel?.configured), error: catalog.freemodel?.error || "" },
      });
      setCatalogReady(true);
    } catch (error) {
      const message = error?.message || "Could not load models.";
      setProviders((cur) => Object.fromEntries(PROVIDER_KEYS.map((key) => [key, { ...cur[key], error: message }])));
    } finally {
      setModelsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadModels(false);
    const timer = window.setInterval(() => loadModels(false), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [loadModels]);

  // Keep the selection valid as the catalog changes.
  useEffect(() => {
    if (!catalogReady) return;
    const list = providers[selection.provider].models;
    if (selection.modelId && list.some((m) => m.id === selection.modelId)) return;
    if (selection.modelId && !list.length) return; // provider list unavailable: keep the preference
    const next = pickDefault(providers, selection);
    if (!next) return;
    if (selection.modelId) {
      const name = list.find((m) => m.id === next.modelId)?.name || next.modelId;
      flash(`The previous model is no longer available. Switched to ${name}.`, "info");
    }
    setSelection(next);
  }, [catalogReady, providers, selection, flash]);

  useEffect(() => {
    if (selection.modelId) writeStore(MODEL_KEY, JSON.stringify(selection));
  }, [selection]);

  useEffect(() => { if (!tempIds.current.has(activeId)) writeActiveId(activeId); }, [activeId]);
  useEffect(() => { listLengthRef.current = conversationList.length; }, [conversationList.length]);
  useEffect(() => { conversationListRef.current = conversationList; }, [conversationList]);

  // Coming back to the app/tab: pull in chats made on other devices (at most every 30 s, never mid-reply).
  const activeIdRef = useRef(activeId);
  const replyingRef = useRef(false);
  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);
  useEffect(() => { replyingRef.current = busy; }, [busy]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || replyingRef.current) return;
      if (Date.now() - lastRefreshAtRef.current < 30_000) return;
      // Quiet check: the chat stays on screen and only changes if something really changed on the server.
      loadConversationList(lastQueryRef.current, { silent: true });
      if (activeIdRef.current) loadConversation(activeIdRef.current, { silent: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [loadConversationList, loadConversation]);
  useEffect(() => {
    if (user?.preferences?.theme) setTheme(user.preferences.theme);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const applyTheme = (event) => setTheme(event.detail);
    window.addEventListener("workbench-theme", applyTheme);
    return () => window.removeEventListener("workbench-theme", applyTheme);
  }, [setTheme]);

  useEffect(() => {
    document.title = activeChat ? `${activeChat.title} · Nemotron Workbench` : "Nemotron Workbench";
  }, [activeChat?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!banner || banner.kind === "error") return undefined;
    const timer = window.setTimeout(() => setBanner(null), 6000);
    return () => window.clearTimeout(timer);
  }, [banner]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // ---------- scrolling ----------
  const scrollToBottom = (smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    if (typeof el.scrollTo === "function") el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    else el.scrollTop = el.scrollHeight;
  };
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickRef.current = distance < 120;
    setShowJump(distance > 360);
  };
  useLayoutEffect(() => { if (stickRef.current) scrollToBottom(false); }, [messages, banner]);
  useLayoutEffect(() => { stickRef.current = true; scrollToBottom(false); }, [activeId]);
  // The thread cannot scroll while hidden behind Memory or Code, so catch up on return.
  const { pathname } = useLocation();
  useLayoutEffect(() => { if (stickRef.current) scrollToBottom(false); }, [pathname]);

  // ---------- chat state helpers ----------
  const patchChat = useCallback((chatId, fn) => {
    setChats((cur) => cur.map((c) => (c.id === chatId ? fn(c) : c)));
    setConversationList((cur) => cur.map((c) => {
      if (c.id !== chatId) return c;
      // List entries are summaries without messages, so give fn an empty array to work with.
      const { messages: _messages, ...summary } = fn({ ...c, messages: c.messages || [] });
      return summary;
    }));
  }, []);

  const patchMessage = useCallback((chatId, messageId, patch) => {
    patchChat(chatId, (chat) => ({
      ...chat,
      messages: (chat.messages || []).map((m) => (m.id === messageId ? { ...m, ...patch } : m)),
    }));
  }, [patchChat]);

  const runCompletion = useCallback(async (chatId, history, model, provider, saveOptions = {}) => {
    if (offlineRef.current) { flash("You're offline. Reconnect to send messages."); return; }
    const controller = new AbortController();
    abortRef.current = controller;
    busyRef.current = chatId;
    setBusyChatId(chatId);
    setBanner(null);

    const assistantId = createId();
    patchChat(chatId, (chat) => ({
      ...chat,
      provider,
      modelId: model.id,
      modelName: model.name,
      updatedAt: Date.now(),
      preview: [...history].reverse().find((message) => message.role === "user")?.content?.slice(0, 240) || chat.preview,
      messages: [...history, { id: assistantId, role: "assistant", content: "", modelName: model.name, streaming: true }],
    }));

    let answer = "";
    let reasoning = "";
    let finish = "";
    let timer = 0;
    const flush = () => {
      timer = 0;
      patchMessage(chatId, assistantId, { content: answer, reasoning });
    };
    const schedule = () => { if (!timer) timer = window.setTimeout(flush, 40); };
    const stopTimer = () => { if (timer) { window.clearTimeout(timer); timer = 0; } };

    try {
      const response = await apiFetch(CHAT_API, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream, application/json" },
        body: JSON.stringify({
          provider,
          model: model.id,
          messages: buildPayload(history, model),
          conversationId: chatId,
          temporary: tempIds.current.has(chatId),
          webSearch: webRef.current,
          // What the user really typed: buildPayload may merge turns or add notes for the model.
          userContent: [...history].reverse().find((message) => message.role === "user")?.content || "",
          userMessageId: saveOptions.userMessageId || [...history].reverse().find((message) => message.role === "user")?.id,
          assistantMessageId: assistantId,
          persistUser: saveOptions.persistUser !== false,
          replaceMessageId: saveOptions.replaceMessageId || "",
          discardMessageIds: saveOptions.discardMessageIds || [],
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        if (response.status === 404 && !data.error) throw new Error(SERVICE_MISSING);
        throw new Error([data.error, data.detail].filter(Boolean).join(" — ") || `Request failed (${response.status}).`);
      }
      const type = response.headers.get("content-type") || "";
      if (!type.includes("text/event-stream")) {
        const data = await response.json().catch(() => ({}));
        if (typeof data.answer !== "string") throw new Error("The provider returned an unsupported response.");
        answer = data.answer;
      } else {
        if (!response.body) throw new Error("Streaming is unavailable in this browser.");
        for await (const event of readEvents(response)) {
          const delta = readDelta(event);
          if (delta.content) answer += delta.content;
          if (delta.reasoning) reasoning += delta.reasoning;
          if (delta.finish) finish = delta.finish;
          if (delta.content || delta.reasoning) schedule();
        }
      }
      stopTimer();
      const split = splitThink(answer);
      const finalReasoning = [reasoning, split.think].filter(Boolean).join("\n\n");
      if (!split.answer.trim()) {
        patchMessage(chatId, assistantId, {
          content: "", reasoning: finalReasoning, streaming: false,
          error: finalReasoning
            ? "The model used its whole token budget thinking and never wrote an answer. Try again, or choose a faster model."
            : "The model returned an empty response. Please try again.",
        });
      } else {
        patchMessage(chatId, assistantId, {
          content: split.answer, reasoning: finalReasoning, streaming: false, truncated: finish === "length",
        });
        const said = [...history].reverse().find((message) => message.role === "user")?.content || "";
        // Only first-person messages are checked, to avoid an extra model call on every turn.
        if (!tempIds.current.has(chatId) && saveOptions.persistUser !== false && /\b(i|i'm|my|me|remember|main|mera|meri)\b/i.test(said)) {
          apiRequest(MEMORY_API, { method: "POST", body: { action: "suggest", text: said, provider, model: model.id } })
            // Ignore a late answer if the user has moved to another chat.
            .then((data) => { if (activeIdRef.current === chatId) setSuggestions(data.suggestions || []); })
            .catch(() => {});
        }
      }
    } catch (error) {
      stopTimer();
      const aborted = controller.signal.aborted || error?.name === "AbortError";
      if (aborted) {
        if (answer.trim() || reasoning.trim()) {
          patchMessage(chatId, assistantId, { content: splitThink(answer).answer, reasoning, streaming: false, partial: true });
        } else {
          patchChat(chatId, (chat) => ({ ...chat, messages: chat.messages.filter((m) => m.id !== assistantId) }));
        }
      } else {
        patchMessage(chatId, assistantId, {
          content: splitThink(answer).answer, reasoning, streaming: false,
          error: error?.message || "Something went wrong. Please try again.",
        });
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      busyRef.current = null;
      setBusyChatId(null);
      patchChat(chatId, (chat) => ({ ...chat, updatedAt: Date.now() }));
      loadConversationList("").catch(() => {});
      if (window.matchMedia?.("(pointer: fine)").matches) document.querySelector(".composer textarea")?.focus();
    }
  }, [loadConversationList, patchChat, patchMessage]);

  // ---------- actions ----------
  const send = (override) => {
    const text = (typeof override === "string" ? override : input).trim();
    if ((!text && !pendingImage) || busyRef.current) return;
    if (pendingImage?.uploading) { flash("Wait for the file to finish uploading.", "info"); return; }
    if (offline) { flash("You're offline. Reconnect to send messages."); return; }
    if (!selectedModel) { flash("Choose a model first."); return; }
    if (keyMissing) { flash(`Add ${PROVIDERS[selection.provider].envKey} to use this provider.`); return; }

    const userMessage = {
      id: createId(), role: "user", content: text,
      ...(pendingImage?.isImage ? { imageDataUrl: pendingImage.dataUrl, imageName: pendingImage.name } : {}),
      ...(pendingImage?.attachment ? { attachment: pendingImage.attachment } : {}),
    };
    let chatId = activeId;
    let history;
    if (!chatId || !activeChat) {
      chatId = createId();
      history = [userMessage];
      const now = Date.now();
      const chat = {
        id: chatId, title: deriveTitle(history), pinned: false, createdAt: now, updatedAt: now,
        provider: selection.provider, modelId: selectedModel.id, modelName: selectedModel.name,
        preview: text.slice(0, 240) || (pendingImage ? (pendingImage.isImage ? "Image attachment" : "File attachment") : ""), loaded: true, messages: history, temporary,
      };
      if (temporary) tempIds.current.add(chatId);
      setChats((cur) => [chat, ...cur.filter((item) => item.id !== chatId)]);
      if (!temporary) setConversationList((cur) => [chat, ...cur.filter((item) => item.id !== chatId)]);
      setActiveId(chatId);
      setMessagePage({ hasMore: false, nextCursor: null });
    } else {
      history = [...activeChat.messages, userMessage];
    }
    // A button prompt must not wipe what the user is typing.
    if (typeof override !== "string") setInput("");
    setPendingImage(null);
    stickRef.current = true;
    runCompletion(chatId, history, selectedModel, selection.provider, { userMessageId: userMessage.id });
  };

  // Buttons under a code block ask a follow-up in this chat.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    const onCodeAction = (event) => {
      if (busyRef.current) flash("Wait for the current reply to finish.", "info");
      else sendRef.current(event.detail);
    };
    window.addEventListener("code-action", onCodeAction);
    return () => window.removeEventListener("code-action", onCodeAction);
  }, [flash]);

  const stop = () => abortRef.current?.abort();

  const regenerate = (messageId) => {
    if (busyRef.current || !activeChat || !selectedModel) return;
    const index = activeChat.messages.findIndex((m) => m.id === messageId);
    const history = activeChat.messages.slice(0, index);
    if (index < 0 || !history.length || history[history.length - 1].role !== "user") {
      flash("This reply can't be regenerated because its prompt is missing.");
      return;
    }
    stickRef.current = true;
    runCompletion(activeChat.id, history, selectedModel, selection.provider, {
      persistUser: false,
      replaceMessageId: messageId,
      discardMessageIds: [messageId],
    });
  };

  const editMessage = (messageId, text) => {
    if (busyRef.current || !activeChat || !selectedModel) return;
    const index = activeChat.messages.findIndex((m) => m.id === messageId);
    if (index < 0) return;
    const original = activeChat.messages[index];
    const history = [...activeChat.messages.slice(0, index), { ...original, content: text }];
    const discardMessageIds = activeChat.messages.slice(index + 1).map((message) => message.id);
    if (index === 0 && activeChat.title === titleFromText(original.content)) {
      patchChat(activeChat.id, (chat) => ({ ...chat, title: deriveTitle(history) }));
    }
    stickRef.current = true;
    runCompletion(activeChat.id, history, selectedModel, selection.provider, {
      userMessageId: original.id,
      discardMessageIds,
    });
  };

  const saveSuggestion = async () => {
    try {
      await apiRequest(MEMORY_API, { method: "POST", body: { text: suggestions[0] } });
      setSuggestions((list) => list.slice(1));
    } catch (error) {
      flash(error.message || "Could not save that memory.");
    }
  };

  const newChat = () => {
    setSuggestions([]);
    if (tempIds.current.has(busyRef.current)) abortRef.current?.abort();
    setChatLoading(false);
    setLoadingOlder(false);
    setTemporary(false);
    setChats((cur) => cur.filter((c) => !c.temporary));
    setActiveId(null);
    setInput("");
    setPendingImage(null);
    setBanner(null);
    setDrawerOpen(false);
    setMessagePage({ hasMore: false, nextCursor: null });
    conversationRequestRef.current += 1;
    if (window.matchMedia?.("(pointer: fine)").matches) window.setTimeout(() => document.querySelector(".composer textarea")?.focus(), 0);
  };

  const openChat = (id) => {
    setDrawerOpen(false);
    if (id === activeId) return;
    setSuggestions([]);
    if (tempIds.current.has(busyRef.current)) abortRef.current?.abort();
    setTemporary(false);
    setChats((cur) => cur.filter((c) => !c.temporary));
    const chat = conversationList.find((c) => c.id === id);
    if (!chat) return;
    setActiveId(id);
    setBanner(null);
    const list = (providers[chat.provider] || EMPTY_PROVIDERS.openrouter).models;
    if (chat.modelId && list.some((m) => m.id === chat.modelId)) {
      setSelection({ provider: chat.provider, modelId: chat.modelId });
    } else if (chat.modelName && catalogReady) {
      flash(`This conversation used ${chat.modelName}, which isn't available right now. Your next message will use ${selectedModel?.name || "the selected model"}.`, "info");
    }
    setMessagePage({ hasMore: false, nextCursor: null });
    loadConversation(id);
  };

  const deleteChat = (id) => {
    if (busyRef.current === id) abortRef.current?.abort();
    const chat = chats.find((c) => c.id === id);
    const listed = conversationList.find((c) => c.id === id);
    const wasActive = id === activeId;
    const drop = (cur) => cur.filter((c) => c.id !== id);
    const restore = (item) => (cur) => (item && !cur.some((c) => c.id === id) ? [item, ...cur] : cur);
    const bringBack = () => { setChats(restore(chat)); setConversationList(restore(listed)); if (wasActive) setActiveId(id); };
    setChats(drop);
    setConversationList(drop);
    if (wasActive) { setActiveId(null); setMessagePage({ hasMore: false, nextCursor: null }); }
    deferDelete("Chat deleted", async () => {
      try {
        await apiRequest(`${CONVERSATIONS_API}?id=${encodeURIComponent(id)}`, { method: "DELETE", body: {} });
        setChats(drop);
        setConversationList(drop);
      } catch (error) {
        bringBack();
        flash(error.message || "Could not delete this conversation.");
      }
    }, bringBack);
  };

  const renameChat = async (id, title) => {
    const next = title.trim().slice(0, 120);
    if (!next) return;
    try {
      await apiRequest(`${CONVERSATIONS_API}?id=${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: { title: next },
      });
      patchChat(id, (chat) => ({ ...chat, title: next }));
    } catch (error) {
      flash(error.message || "Could not rename this conversation.");
    }
  };

  const pinChat = async (id) => {
    const chat = conversationList.find((item) => item.id === id);
    if (!chat) return;
    try {
      await apiRequest(`${CONVERSATIONS_API}?id=${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: { pinned: !chat.pinned },
      });
      patchChat(id, (item) => ({ ...item, pinned: !item.pinned }));
    } catch (error) {
      flash(error.message || "Could not update this conversation.");
    }
  };

  const exportChat = async (id) => {
    try {
      const allMessages = [];
      let before = "";
      let hasMore = true;
      let conversation;
      while (hasMore) {
        const params = new URLSearchParams({ id, limit: "100" });
        if (before) params.set("before", before);
        const data = await apiRequest(`${CONVERSATIONS_API}?${params.toString()}`);
        conversation = data.conversation;
        allMessages.unshift(...data.messages.map(mapMessage));
        hasMore = data.hasMore;
        before = data.nextCursor;
      }
      if (conversation) {
        const chat = { ...mapConversation(conversation), messages: allMessages };
        downloadText(`${safeFilename(chat.title)}.md`, chatToMarkdown(chat));
      }
    } catch (error) {
      flash(error.message || "Could not export this conversation.");
    }
  };

  const clearAll = async () => {
    abortRef.current?.abort();
    try {
      await apiRequest(`${CONVERSATIONS_API}?all=1`, { method: "DELETE", body: {} });
      setChats([]);
      setConversationList([]);
      setActiveId(null);
      setMessagePage({ hasMore: false, nextCursor: null });
    } catch (error) {
      flash(error.message || "Could not delete your conversations.");
    }
  };

  const importLocalChats = async () => {
    if (!localChats.length || !window.confirm(`Import ${localChats.length} local conversation${localChats.length === 1 ? "" : "s"} into this account?`)) return;
    let imported = 0;
    for (const chat of localChats) {
      try {
        await apiRequest(CONVERSATIONS_API, { method: "POST", body: { action: "import", chat } });
        imported += 1;
      } catch (error) {
        setHistoryError(error.message || `Could not import “${chat.title}”.`);
        return;
      }
    }
    setLocalChats([]);
    flash(`${imported} local conversation${imported === 1 ? "" : "s"} imported.`, "info");
    loadConversationList("");
  };

  const logoutUser = async () => {
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      flash(error.message || "Could not sign out.");
    }
  };

  const loadOlder = () => {
    if (!activeId || !messagePage.hasMore || !messagePage.nextCursor || loadingOlder) return;
    loadConversation(activeId, { before: messagePage.nextCursor, append: true });
  };

  const selectModel = (provider, model) => {
    setSelection({ provider, modelId: model.id });
    setBanner(null);
    if (pendingImage?.isImage && !model.vision) {
      setPendingImage(null);
      flash(`${model.name} can't read images, so the attached image was removed.`, "info");
    }
  };

  const pickFile = async (file) => {
    if (!file) return;
    if (temporary) { flash("Attachments are off in temporary chat.", "info"); return; }
    const isImage = String(file.type).startsWith("image/");
    if (isImage && !selectedModel?.vision) {
      flash("The selected model can't read images. Pick a model with the Vision badge first.", "info");
      return;
    }
    if (!isImage && file.size > MAX_UPLOAD_BYTES) {
      flash(`"${file.name}" is larger than ${MAX_UPLOAD_BYTES / 1048576} MB.`);
      return;
    }
    const token = createId();
    try {
      // Images are shrunk in the browser first; every other file type is uploaded as it is.
      const draft = isImage
        ? { ...(await prepareImage(file)), isImage: true }
        : { name: file.name || "file", size: file.size, isImage: false };
      const blob = isImage ? dataUrlToBlob(draft.dataUrl) : file;
      setPendingImage({ ...draft, token, uploading: true });
      setBanner(null);
      const attachment = await uploadFile(blob, draft.name);
      setPendingImage((cur) => (cur?.token === token ? { ...cur, uploading: false, attachment } : cur));
    } catch (error) {
      setPendingImage((cur) => (cur?.token === token ? null : cur));
      flash(error.message || "Could not upload that file.");
    }
  };

  const shortcutRef = useRef(null);
  shortcutRef.current = (event) => {
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    if (mod && !event.shiftKey && key === "k") {
      event.preventDefault();
      collapseSidebar(false);
      if (window.innerWidth < 900) setDrawerOpen(true);
      setTimeout(() => document.querySelector(".sidebar input")?.focus(), 300);
    } else if (mod && event.shiftKey && key === "o") {
      event.preventDefault();
      newChat();
    } else if (key === "escape") {
      setDrawerOpen(false);
      setMenuOpen(false);
      document.querySelector('.side-panel [aria-label^="Close"]')?.click();
    }
  };
  useEffect(() => {
    const onKey = (event) => shortcutRef.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const collapseSidebar = (value) => { setCollapsed(value); writeStore(SIDEBAR_KEY, value ? "1" : "0"); };

  // ---------- drag and drop ----------
  const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
  const onDragEnter = (event) => { if (!hasFiles(event)) return; event.preventDefault(); dragDepth.current += 1; setDragActive(true); };
  const onDragOver = (event) => { if (hasFiles(event)) event.preventDefault(); };
  const onDragLeave = (event) => { if (!hasFiles(event)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragActive(false); };
  const onDrop = (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    pickFile(event.dataTransfer.files[0]);
  };

  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const lastId = messages[messages.length - 1]?.id;
  const keyName = PROVIDERS[selection.provider].envKey;
  const providerError = activeProvider.error;
  const changeTheme = async () => {
    const next = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
    cycleTheme();
    try {
      await apiRequest(ACCOUNT_API, { method: "PATCH", body: { preferences: { theme: next } } });
      await refresh();
    } catch (error) {
      flash(error.message || "Could not save your theme preference.");
    }
  };

  return (
    <div className={`app ${collapsed ? "sb-collapsed" : ""}`}>
      <Sidebar
        chats={conversationList}
        activeId={activeId}
        busyChatId={busyChatId}
        historyError={historyError}
        open={drawerOpen}
        collapsed={collapsed}
        onClose={() => setDrawerOpen(false)}
        onCollapse={() => collapseSidebar(true)}
        onNew={newChat}
        onOpen={openChat}
        onRename={renameChat}
        onPin={pinChat}
        onDelete={deleteChat}
        onExport={exportChat}
        onClearAll={clearAll}
        user={user}
        onLogout={() => setConfirmLogout(true)}
        onSearch={loadConversationList}
        onImport={importLocalChats}
        localImportCount={localChats.length}
        historyLoading={historyLoading}
        hasMore={hasMoreChats}
        loadingMore={loadingMoreChats}
        onLoadMore={loadMoreChats}
      />

      <SidePanel />
      <main className="main" onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
        <header className="topbar">
          <button type="button" className="icon-btn hide-desktop" onClick={() => setDrawerOpen(true)} aria-label="Open conversations"><Menu size={20} /></button>
          {collapsed && (
            <button type="button" className="icon-btn hide-mobile" onClick={() => collapseSidebar(false)} aria-label="Show sidebar" title="Show sidebar"><PanelLeftOpen size={19} /></button>
          )}
          <ModelPicker
            providers={providers}
            selection={selection}
            current={selectedModel}
            onSelect={selectModel}
            onRefresh={() => loadModels(true)}
            loading={modelsLoading}
          />
          <div className="topbar-spacer" />
          <button type="button" className="icon-btn" onClick={newChat} aria-label="New chat" title="New chat"><Plus size={20} /></button>
          <div className="top-menu">
            <button type="button" className="icon-btn" aria-expanded={menuOpen} aria-label="More options" onClick={() => setMenuOpen((on) => !on)}><MoreVertical size={20} /></button>
            {menuOpen && (<>
              <div className="top-scrim" onClick={() => setMenuOpen(false)} />
              <div className="top-panel">
                <button type="button" onClick={() => { setWebSearch((on) => !on); setMenuOpen(false); }}><Globe size={17} /> Web search: {webSearch ? "On" : "Off"}</button>
                <button type="button" onClick={() => { const next = !temporary; newChat(); setTemporary(next); setMenuOpen(false); }}><Ghost size={17} /> Temporary chat: {temporary ? "On" : "Off"}</button>
                <button type="button" onClick={() => { changeTheme(); setMenuOpen(false); }}><ThemeIcon size={17} /> Theme: {theme}</button>
              </div>
            </>)}
          </div>
        </header>
        {temporary && <div className="banner info" role="status"><span>Temporary chat: not saved to history or memory.</span></div>}
        {webSearch && <div className="banner info" role="status"><span>Web search is on: your message is sent to Tavily.</span></div>}
        {offline && offlineNotice && (
          <div className="offline-banner" role="status">
            <span>You&rsquo;re offline. Showing the chats saved on this device.</span>
            <button type="button" onClick={reconnect}>Reconnect</button>
          </div>
        )}

        <div className="thread-wrap">
          <div className="thread-scroll" ref={scrollRef} onScroll={onScroll}>
            {chatLoading && activeId ? (
              <div className="welcome"><Skeleton rows={6} /><p className="sub">Loading your conversation…</p></div>
            ) : messages.length === 0 ? (
              <BentoWelcome
                providerError={providerError}
                onRetry={() => loadModels(true)}
                keyMissing={keyMissing}
                keyName={keyName}
                onPick={send}
                disabled={!selectedModel || keyMissing || busy}
                modelName={selectedModel?.name}
                providerName={PROVIDERS[selection.provider].label}
                vision={Boolean(selectedModel?.vision)}
                modelCount={activeProvider.models.length}
                chatCount={chats.length}
              />
            ) : (
              <div className="thread" role="log" aria-busy={busy}>
                {messagePage.hasMore && (
                  <button type="button" className="load-older" onClick={loadOlder} disabled={loadingOlder}>
                    {loadingOlder ? "Loading older messages…" : "Load older messages"}
                  </button>
                )}
                {messages.map((message) => (
                  <Message
                    key={message.id}
                    message={message}
                    isLast={message.id === lastId}
                    busy={busy}
                    onRegenerate={regenerate}
                    onEdit={editMessage}
                    onError={flash}
                  />
                ))}
              </div>
            )}
          </div>
          {showJump && messages.length > 0 && (
            <button type="button" className="jump" onClick={() => { stickRef.current = true; scrollToBottom(true); }} aria-label="Jump to latest message"><ArrowDown size={18} /></button>
          )}
          {dragActive && <div className="drop-overlay"><span>Drop an image to attach it</span></div>}
        </div>

        {banner && (
          <div className={`banner ${banner.kind}`} role={banner.kind === "error" ? "alert" : "status"}>
            <span>{banner.text}</span>
            <button type="button" className="icon-btn small" onClick={() => setBanner(null)} aria-label="Dismiss"><X size={15} /></button>
          </div>
        )}
        {keyMissing && messages.length > 0 && (
          <div className="banner warn" role="status"><span>Add <code>{keyName}</code> to use this provider.</span></div>
        )}

        {suggestions.length > 0 && !temporary && (
          <div className="banner info" role="status">
            <span>Save this? “{suggestions[0]}”</span>
            <button type="button" className="btn primary" onClick={saveSuggestion}>Save</button>
            <button type="button" className="btn ghost" onClick={() => setSuggestions((list) => list.slice(1))}>No</button>
          </div>
        )}

        <Composer
          value={input}
          onChange={setInput}
          onSend={() => send()}
          onStop={stop}
          busy={busy}
          locked={offline || !selectedModel || keyMissing}
          placeholder={offline ? "You're offline. Reconnect to send messages" : selectedModel ? `Message ${selectedModel.name}` : "Choose a model to start chatting"}
          vision={Boolean(selectedModel?.vision)}
          image={pendingImage}
          onPickFile={pickFile}
          onRemoveImage={() => setPendingImage(null)}
          onNotice={(text) => flash(text, "info")}
        />
      </main>
      {confirmLogout && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm log out"
          onClick={() => setConfirmLogout(false)}
          style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.55)", display: "grid", placeItems: "center", padding: 16 }}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            style={{ width: "min(360px, 100%)", background: "var(--panel)", color: "var(--text)", border: "1px solid var(--line)", borderRadius: 16, padding: 20, boxShadow: "0 20px 60px rgba(0,0,0,.4)" }}
          >
            <h2 style={{ margin: "0 0 6px", fontSize: 18 }}>Log out?</h2>
            <p style={{ margin: "0 0 18px", color: "var(--muted)", fontSize: 14, lineHeight: 1.45 }}>You will need to sign in again to see your chats.</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" onClick={() => setConfirmLogout(false)} autoFocus>Cancel</button>
              <button type="button" className="btn primary" onClick={() => { setConfirmLogout(false); logoutUser(); }}>Log out</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// The chat stays mounted behind Memory and Code, so replies keep streaming and temporary chats survive.
function Shell() {
  const { pathname } = useLocation();
  const page = pathname === "/memory" ? <MemoryPage /> : pathname === "/code" ? <CodePage /> : null;
  return (
    <>
      <div style={{ display: page ? "none" : "contents" }}><Workbench /></div>
      {page}
    </>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading, connectionError, retry } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  if (!user && connectionError) return <Splash error onRetry={retry} />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

// Android back button (packaged app): close overlays, then go to the previous page, and exit only from the main screen.
const ROOT_PATHS = ["/", "/chat", "/dashboard", "/login"];
function useNativeBackButton() {
  const navigate = useNavigate();
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;
  const lastBackRef = useRef(0);

  useEffect(() => {
    const plugin = window.Capacitor?.Plugins?.App;
    if (!IS_NATIVE || typeof plugin?.addListener !== "function") return undefined;
    let handle = null;
    let cancelled = false;
    Promise.resolve(plugin.addListener("backButton", () => {
      if (runBackHandler()) return;
      const path = pathRef.current;
      if (!ROOT_PATHS.includes(path)) {
        if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
        else navigate(["/profile", "/settings", "/memory", "/code"].includes(path) ? "/chat" : "/login", { replace: true });
        return;
      }
      const now = Date.now();
      if (now - lastBackRef.current < 2000) { plugin.exitApp?.(); return; }
      lastBackRef.current = now;
      showToast("Press back again to exit");
    })).then((listener) => {
      if (cancelled) listener?.remove?.(); else handle = listener;
    });
    return () => { cancelled = true; handle?.remove?.(); };
  }, [navigate]);
}

export default function App() {
  useNativeBackButton();
  const { user, loading, connectionError, retry } = useAuth();
  let home;
  if (loading) home = <Splash />;
  else if (!user && connectionError) home = <Splash error onRetry={retry} />;
  else home = <Navigate to={user ? "/chat" : "/login"} replace />;

  return (
    <Routes>
      <Route path="/" element={home} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<ProtectedRoute><Shell /></ProtectedRoute>}>
        {["/dashboard", "/chat", "/memory", "/code"].map((path) => <Route key={path} path={path} element={<></>} />)}
      </Route>
      <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
      <Route path="/devices" element={<ProtectedRoute><DevicesPage /></ProtectedRoute>} />
      <Route path="/usage" element={<ProtectedRoute><UsagePage /></ProtectedRoute>} />
      <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
      <Route path="*" element={home} />
    </Routes>
  );
}
