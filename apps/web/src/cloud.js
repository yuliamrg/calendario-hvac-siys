import { createSupabaseTransport, SupabaseTransportError } from "@siys-sync/platform/supabase/transport.js";

const SESSION_KEY_PREFIX = "siys-sync-supabase-session";
const STABLE_CALENDAR_KEY = "calendario-hvac-siys";
const BETA_CALENDAR_KEY = "calendario-hvac-siys-beta";

function compactMessage(value, fallback = "Ocurrió un error en Supabase.") {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object") {
    for (const key of ["msg", "message", "error_description", "error"]) {
      if (typeof value[key] === "string" && value[key].trim()) return value[key].trim();
    }
  }
  return fallback;
}

function normalizeConfig(config = {}) {
  return {
    enabled: config.enabled === true,
    url: String(config.url ?? "").replace(/\/+$/, ""),
    publishableKey: String(config.publishableKey ?? "")
  };
}

export function isSupabaseConfigEnabled(config) {
  const normalized = normalizeConfig(config);
  return normalized.enabled && Boolean(normalized.url && normalized.publishableKey);
}

export function shouldUseSupabaseCloud(runtimeChannel, config) {
  return ["stable", "beta"].includes(runtimeChannel) && isSupabaseConfigEnabled(config);
}

export function supabaseCalendarKeyForChannel(runtimeChannel) {
  return runtimeChannel === "beta"
    ? "calendario-hvac-siys-beta"
    : "calendario-hvac-siys";
}

export function hasPersistedCalendarData(document) {
  const catalog = document?.catalog ?? {};
  const calendarMeta = document?.calendarMeta ?? {};
  return Boolean(
    (Array.isArray(document?.activities) && document.activities.length) ||
    (Array.isArray(document?.series) && document.series.length) ||
    (Array.isArray(document?.holidayOverrides) && document.holidayOverrides.length) ||
    (Array.isArray(catalog.cities) && catalog.cities.length) ||
    (Array.isArray(catalog.clients) && catalog.clients.length) ||
    (Array.isArray(catalog.sites) && catalog.sites.length) ||
    (Array.isArray(catalog.responsibles) && catalog.responsibles.length) ||
    (Number(calendarMeta.revision) > 0) ||
    Boolean(calendarMeta.coordinator) ||
    (Boolean(calendarMeta.name) && calendarMeta.name !== "Cronograma HVAC") ||
    Boolean(document?.importMetadata?.fileName)
  );
}

export function shouldMigrateLocalDocument(localDocument, remoteDocument) {
  return hasPersistedCalendarData(localDocument) && !hasPersistedCalendarData(remoteDocument);
}

export class SupabaseCloudError extends Error {
  constructor(message, { status = 0, code = "", details = null } = {}) {
    super(message);
    this.name = "SupabaseCloudError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class SupabaseCloudConflictError extends SupabaseCloudError {
  constructor(message = "El cronograma cambió en otro dispositivo.") {
    super(message, { status: 409, code: "cloud_conflict" });
    this.name = "SupabaseCloudConflictError";
  }
}

export class SupabaseCloudAuthRequiredError extends SupabaseCloudError {
  constructor(message = "Se necesita una sesión de Supabase.") {
    super(message, { status: 401, code: "auth_required" });
    this.name = "SupabaseCloudAuthRequiredError";
  }
}

function transportToCloudError(error) {
  if (!(error instanceof SupabaseTransportError)) return error;
  const cause = error.cause ?? error;
  return new SupabaseCloudError(`No fue posible conectar con Supabase: ${cause?.message ?? error.message}`, {
    code: "network_error",
    details: cause
  });
}

function createCloudTransport(normalized, fetchImpl) {
  try {
    return createSupabaseTransport(normalized, { fetchImpl });
  } catch (error) {
    if (error instanceof SupabaseTransportError && error.code === "invalid_config") {
      throw new SupabaseCloudError("La configuración de Supabase está incompleta.", {
        code: "invalid_config"
      });
    }
    if (error instanceof SupabaseTransportError && error.code === "fetch_unavailable") {
      throw new SupabaseCloudError("Este navegador no permite conexiones a Supabase.", {
        code: "fetch_unavailable"
      });
    }
    throw error;
  }
}

function sessionFromAuthPayload(payload) {
  const candidate = payload?.session ?? payload;
  if (!candidate?.access_token) return null;
  const expiresIn = Number(candidate.expires_in) || 3600;
  return {
    access_token: candidate.access_token,
    refresh_token: candidate.refresh_token ?? "",
    token_type: candidate.token_type ?? "bearer",
    expires_in: expiresIn,
    expires_at: Number(candidate.expires_at) || Math.floor(Date.now() / 1000) + expiresIn,
    user: candidate.user ?? payload?.user ?? null
  };
}

function responsePayload(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function createSupabasePersistence(config, {
  calendarKey = "calendario-hvac-siys",
  fetchImpl = globalThis.fetch?.bind(globalThis),
  storage = globalThis.localStorage
} = {}) {
  const normalized = normalizeConfig(config);
  if (!isSupabaseConfigEnabled(normalized)) {
    throw new SupabaseCloudError("La configuración de Supabase está incompleta.", {
      code: "invalid_config"
    });
  }
  if (typeof fetchImpl !== "function") {
    throw new SupabaseCloudError("Este navegador no permite conexiones a Supabase.", {
      code: "fetch_unavailable"
    });
  }

  const transport = createCloudTransport(normalized, fetchImpl);

  const sessionKey = SESSION_KEY_PREFIX;
  const legacySessionKeys = [
    `${SESSION_KEY_PREFIX}:${calendarKey}`,
    `${SESSION_KEY_PREFIX}:${STABLE_CALENDAR_KEY}`,
    `${SESSION_KEY_PREFIX}:${BETA_CALENDAR_KEY}`
  ].filter((key, index, keys) => keys.indexOf(key) === index);
  let session = null;
  let user = null;
  let calendar = null;
  let calendars = [];
  let calendarRole = null;
  let remoteRevision = null;

  function readSession() {
    try {
      for (const key of [sessionKey, ...legacySessionKeys]) {
        const parsed = JSON.parse(storage?.getItem(key) ?? "null");
        if (parsed && typeof parsed === "object") return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  function persistSession(nextSession) {
    session = nextSession;
    user = nextSession?.user ?? null;
    try {
      if (nextSession) storage?.setItem(sessionKey, JSON.stringify(nextSession));
      else storage?.removeItem(sessionKey);
    } catch {
      // The access token still works for this page even if storage is unavailable.
    }
    return session;
  }

  async function parseResponse(response) {
    const text = await response.text();
    const payload = responsePayload(text);
    if (response.ok) return payload;
    throw new SupabaseCloudError(compactMessage(payload, `Supabase respondió ${response.status}.`), {
      status: response.status,
      code: payload?.code ?? payload?.error_code ?? "",
      details: payload
    });
  }

  async function authRequest(path, { method = "POST", body, headers = {} } = {}) {
    let response;
    try {
      response = await transport.authRequest(path, {
        method,
        body,
        headers: {
          "Content-Type": "application/json",
          ...headers
        },
        accessToken: session?.access_token
      });
    } catch (error) {
      throw transportToCloudError(error);
    }
    return parseResponse(response);
  }

  async function refreshSession() {
    const current = session ?? readSession();
    if (!current?.refresh_token) {
      persistSession(null);
      return null;
    }
    try {
      const payload = await authRequest("token?grant_type=refresh_token", {
        body: { refresh_token: current.refresh_token }
      });
      const nextSession = sessionFromAuthPayload(payload);
      if (!nextSession) throw new SupabaseCloudAuthRequiredError("Supabase no devolvió una sesión válida.");
      return persistSession(nextSession);
    } catch {
      persistSession(null);
      return null;
    }
  }

  async function restoreSession() {
    const stored = session ?? readSession();
    if (!stored?.access_token) {
      persistSession(null);
      return null;
    }
    const expiresAt = Number(stored.expires_at) || 0;
    if (expiresAt * 1000 <= Date.now() + 60_000) return refreshSession();
    return persistSession(stored);
  }

  async function restRequest(path, {
    method = "GET",
    body,
    headers = {},
    retry = true
  } = {}) {
    if (!session?.access_token) throw new SupabaseCloudAuthRequiredError();
    let response;
    try {
      response = await transport.restRequest(path, {
        method,
        body,
        headers: {
          "Content-Type": "application/json",
          ...headers
        },
        accessToken: session.access_token
      });
    } catch (error) {
      throw transportToCloudError(error);
    }
    if (response.status === 401 && retry && session.refresh_token) {
      const refreshed = await refreshSession();
      if (refreshed) return restRequest(path, { method, body, headers, retry: false });
    }
    return parseResponse(response);
  }

  async function loadUser() {
    if (!session?.access_token) throw new SupabaseCloudAuthRequiredError();
    try {
      const payload = await authRequest("user", { method: "GET" });
      return payload;
    } catch (error) {
      if (error.status !== 401 || !session.refresh_token) throw error;
      const refreshed = await refreshSession();
      if (!refreshed) throw new SupabaseCloudAuthRequiredError();
      return loadUser();
    }
  }

  async function signIn(email, password) {
    const payload = await authRequest("token?grant_type=password", {
      body: { email: email.trim(), password }
    });
    const nextSession = sessionFromAuthPayload(payload);
    if (!nextSession) throw new SupabaseCloudAuthRequiredError("No se recibió una sesión de Supabase.");
    persistSession(nextSession);
    return nextSession;
  }

  async function signUp(email, password, displayName = "") {
    const payload = await authRequest("signup", {
      body: {
        email: email.trim(),
        password,
        data: displayName.trim() ? { display_name: displayName.trim() } : undefined
      }
    });
    const nextSession = sessionFromAuthPayload(payload);
    if (nextSession) persistSession(nextSession);
    return { session: nextSession, requiresConfirmation: !nextSession };
  }

  async function changePassword(currentPassword, newPassword) {
    const current = String(currentPassword ?? "");
    const next = String(newPassword ?? "");
    if (!(await restoreSession())?.access_token) throw new SupabaseCloudAuthRequiredError();
    const email = String(user?.email ?? session.user?.email ?? "").trim();
    if (!email) {
      throw new SupabaseCloudError("No se pudo identificar el correo de esta sesión.", {
        code: "auth_email_required"
      });
    }
    if (!current || !next) {
      throw new SupabaseCloudError("Escribe la contraseña actual y la nueva contraseña.", {
        code: "invalid_password_change"
      });
    }
    if (next.length < 6) {
      throw new SupabaseCloudError("La nueva contraseña debe tener al menos 6 caracteres.", {
        code: "invalid_password_change"
      });
    }
    if (next === current) {
      throw new SupabaseCloudError("La nueva contraseña debe ser diferente de la actual.", {
        code: "invalid_password_change"
      });
    }
    // Verify the current password with a disposable session so an open browser
    // cannot change the password without knowing it. The real session is kept.
    let response;
    try {
      response = await transport.authRequest("token?grant_type=password", {
        body: { email, password: current }
      });
    } catch (error) {
      throw transportToCloudError(error);
    }
    let verification;
    try {
      verification = sessionFromAuthPayload(await parseResponse(response));
    } catch (error) {
      const invalidCredential = error instanceof SupabaseCloudError
        && [400, 401, 422].includes(error.status);
      if (invalidCredential) {
        throw new SupabaseCloudError("La contraseña actual no es correcta.", {
          status: 400,
          code: "current_password_invalid"
        });
      }
      throw error;
    }
    if (!verification?.access_token) {
      throw new SupabaseCloudError("La contraseña actual no es correcta.", {
        status: 400,
        code: "current_password_invalid"
      });
    }
    try {
      await transport.authRequest("logout", {
        method: "POST",
        accessToken: verification.access_token
      });
    } catch {
      // The disposable verification session expires on its own; the password
      // update below is the operation whose outcome matters.
    }
    const updated = await authRequest("user", { method: "PUT", body: { password: next } });
    user = updated?.user ?? updated ?? user;
    if (session) session = persistSession({ ...session, user });
    return user;
  }

  async function signOut() {
    if (session?.access_token) {
      try {
        await authRequest("logout", { method: "POST" });
      } catch {
        // Removing the local session is still the correct fallback.
      }
    }
    calendar = null;
    calendars = [];
    calendarRole = null;
    remoteRevision = null;
    persistSession(null);
    try {
      legacySessionKeys.forEach((key) => storage?.removeItem(key));
    } catch {
      // The shared session has already been removed when storage is unavailable.
    }
  }

  async function enrichCalendarOwners(rows) {
    const ownerIds = [...new Set(rows.map((row) => row.created_by).filter(Boolean))];
    if (!ownerIds.length) return rows;
    try {
      const ids = ownerIds.map((id) => encodeURIComponent(id)).join(",");
      const profiles = await restRequest(`/rest/v1/profiles?id=in.(${ids})&select=id,display_name`);
      const names = new Map(profiles.map((profile) => [profile.id, String(profile.display_name || "").trim()]));
      return rows.map((row) => ({ ...row, ownerName: names.get(row.created_by) || "" }));
    } catch {
      // Calendar visibility must not depend on the optional owner label.
      return rows;
    }
  }

  async function fetchCalendars() {
    const query = `/rest/v1/calendars?legacy_id=eq.${encodeURIComponent(calendarKey)}&select=id,legacy_id,name,coordinator,created_by,created_at,updated_at&order=created_at.asc`;
    return await enrichCalendarOwners(await restRequest(query));
  }

  async function loadCalendars() {
    calendars = await fetchCalendars();
    return calendars.slice();
  }

  async function selectCalendar(calendarId) {
    let selected = calendars.find((item) => item.id === calendarId);
    if (!selected) {
      await loadCalendars();
      selected = calendars.find((item) => item.id === calendarId);
    }
    if (!selected) {
      throw new SupabaseCloudError("El cronograma seleccionado ya no está disponible.", {
        code: "calendar_not_found",
        status: 404
      });
    }
    calendar = selected;
    calendarRole = selected.created_by === user?.id ? "owner" : "viewer";
    remoteRevision = null;
    return calendar;
  }

  async function ensureCalendar({ name, coordinator }) {
    await loadCalendars();
    let ownCalendar = calendars.find((item) => item.created_by === user?.id);
    if (!ownCalendar) {
      // The server derives created_by from auth.uid(). This avoids trusting a
      // client-supplied UUID and makes the first calendar creation compatible
      // with the calendars INSERT RLS policy.
      const created = await restRequest("/rest/v1/rpc/create_calendar_for_current_user", {
        method: "POST",
        body: {
          requested_legacy_id: calendarKey,
          requested_name: String(name || "Cronograma HVAC").trim() || "Cronograma HVAC",
          requested_coordinator: String(coordinator || "").trim()
        }
      });
      const createdRows = Array.isArray(created) ? created : created ? [created] : [];
      calendars = [
        ...calendars,
        ...createdRows.filter((row) => !calendars.some((item) => item.id === row.id))
      ];
      ownCalendar = createdRows.find((item) => item.created_by === user?.id) ?? calendars.find((item) => item.created_by === user?.id);
    }
    if (!ownCalendar) {
      throw new SupabaseCloudError(
        "No fue posible preparar el cronograma propio de esta cuenta.",
        { code: "calendar_not_initialized" }
      );
    }
    await selectCalendar(ownCalendar.id);
    return calendar;
  }

  async function read() {
    if (!calendar) throw new SupabaseCloudError("El cronograma cloud aún no está inicializado.");
    const query = `/rest/v1/calendar_documents?calendar_id=eq.${encodeURIComponent(calendar.id)}&select=document,revision,schema_version,updated_at,updated_by&limit=1`;
    const rows = await restRequest(query);
    const record = rows[0] ?? null;
    remoteRevision = record ? Number(record.revision) || 0 : null;
    return record
      ? { document: record.document, revision: remoteRevision, updatedAt: record.updated_at ?? null }
      : null;
  }

  function canEdit() {
    return calendarRole === "owner";
  }

  async function write(documentSnapshot) {
    if (!calendar) throw new SupabaseCloudError("El cronograma cloud aún no está inicializado.");
    if (!canEdit()) {
      throw new SupabaseCloudError("Este cronograma está disponible únicamente en modo de solo lectura.", {
        code: "calendar_read_only",
        status: 403
      });
    }
    // One server-side transaction performs the CAS on calendar_documents.revision
    // and synchronizes calendars.name/coordinator from the same document. A null
    // expected_revision requests initial document creation.
    const rows = await restRequest("/rest/v1/rpc/persist_calendar_document", {
      method: "POST",
      body: {
        target_calendar_id: calendar.id,
        expected_revision: remoteRevision,
        next_document: documentSnapshot,
        next_schema_version: Number(documentSnapshot?.schemaVersion) || 4
      }
    });
    if (!Array.isArray(rows) || !rows.length) throw new SupabaseCloudConflictError();
    const record = rows[0];
    remoteRevision = Number(record?.revision);
    return { revision: remoteRevision, updatedAt: record?.updated_at ?? null };
  }

  async function initialize({ initialDocument }) {
    if (!session) throw new SupabaseCloudAuthRequiredError();
    if (!user?.id) {
      user = session.user ?? await loadUser();
      session.user = user;
      persistSession(session);
    }
    await ensureCalendar({
      name: initialDocument?.calendarMeta?.name,
      coordinator: initialDocument?.calendarMeta?.coordinator
    });
    const current = await read();
    if (current) return { ...current, initializedFromInitial: false };
    await write(initialDocument);
    return { document: initialDocument, revision: remoteRevision, initializedFromInitial: true };
  }

  return Object.freeze({
    calendarKey,
    restoreSession,
    signIn,
    signUp,
    changePassword,
    signOut,
    loadCalendars,
    selectCalendar,
    initialize,
    read,
    write,
    getCalendars: () => calendars.slice(),
    getSession: () => session,
    getUser: () => user,
    getCalendar: () => calendar,
    getRole: () => calendarRole,
    canEdit
  });
}
