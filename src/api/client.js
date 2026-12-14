const API_ROOT = (
  import.meta.env.VITE_API_URL || "http://localhost:8080/api/v1"
).replace(/\/$/, "");

let csrfToken = "";
const SUPPORT_USER_KEY = "lh_support_user_id";
const inFlightGetRequests = new Map();
const RETRYABLE_STATUS_CODES = new Set([502, 503, 504]);
const GET_RETRY_DELAYS_MS = [250, 750];
const REQUEST_TIMEOUT_MS = 12_000;

function supportUserId() {
  return window.sessionStorage.getItem(SUPPORT_USER_KEY) || "";
}

const fieldLabels = {
  name: "Name",
  publicFqdn: "Public FQDN",
  publicIpv4: "Public IPv4",
  publicIpv6: "Public IPv6",
  privateFqdn: "Private FQDN",
  privateIpv4: "Private IPv4",
  privateIpv6: "Private IPv6",
  cnameTarget: "CNAME target",
  region: "Region",
};

const applicationErrors = {
  cloudflare_zone_not_connected: "The hostname must belong to a Cloudflare zone connected to this workspace.",
  application_or_domain_exists: "An application name or hostname is already in use. Choose a different name or hostname.",
  node_port_conflict: "The server could not reserve a port for this application. Try again, and contact support if it keeps failing.",
  process_hostname_is_shared_alias: "This hostname is a shared application alias. Choose a different hostname for an independent process.",
  cloudflare_reauthorization_required: "Cloudflare must be reconnected under Settings → Integrations before this can be retried.",
  certificate_already_queued: "A certificate operation for this domain is already queued.",
  certificate_scheduler_running: "A certificate check is already running. Try again in a moment.",
};

function errorMessage(payload, status) {
  const fieldErrors = payload.details?.fieldErrors;
  if (fieldErrors && typeof fieldErrors === "object") {
    for (const [field, messages] of Object.entries(fieldErrors)) {
      if (Array.isArray(messages) && messages[0]) {
        return `${fieldLabels[field] || field}: ${messages[0]}`;
      }
    }
  }
  const formError = payload.details?.formErrors?.[0];
  if (formError) return formError;
  return (
    payload.message ||
    applicationErrors[payload.error] ||
    payload.error ||
    `Request failed with status ${status}`
  );
}

async function csrf() {
  if (csrfToken) return csrfToken;
  const payload = await request("/auth/csrf");
  csrfToken = payload.data?.token || "";
  return csrfToken;
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS,
  );
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
}

function apiUnavailableError(cause) {
  const error = new Error(
    "The API is temporarily unavailable. Please try again in a moment.",
    { cause },
  );
  error.code = "api_unavailable";
  return error;
}

async function executeRequest(path, options = {}) {
  const { headers: optionHeaders, ...requestOptions } = options;
  const teamId = window.localStorage.getItem("lh_active_team");
  const supportId = supportUserId();
  const method = (requestOptions.method || "GET").toUpperCase();
  const hasBody = requestOptions.body !== undefined && requestOptions.body !== null;
  const unauthenticatedAuth = [
    "/auth/register/options",
    "/auth/register/verify",
    "/auth/login/options",
    "/auth/login/verify",
  ].includes(path);
  const requestCsrfToken =
    !["GET", "HEAD", "OPTIONS"].includes(method) && !unauthenticatedAuth
      ? await csrf()
      : "";
  let response;
  for (let attempt = 0; attempt <= GET_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      response = await fetchWithTimeout(`${API_ROOT}${path}`, {
        credentials: "include",
        ...requestOptions,
        headers: {
          ...(hasBody ? { "Content-Type": "application/json" } : {}),
          ...(teamId ? { "X-Team-ID": teamId } : {}),
          ...(supportId ? { "X-Support-User-ID": supportId } : {}),
          ...(requestCsrfToken ? { "X-CSRF-Token": requestCsrfToken } : {}),
          ...optionHeaders,
        },
      });
    } catch (error) {
      if (method === "GET" && attempt < GET_RETRY_DELAYS_MS.length) {
        await wait(GET_RETRY_DELAYS_MS[attempt]);
        continue;
      }
      throw apiUnavailableError(error);
    }

    if (
      method === "GET" &&
      RETRYABLE_STATUS_CODES.has(response.status) &&
      attempt < GET_RETRY_DELAYS_MS.length
    ) {
      await response.body?.cancel();
      await wait(GET_RETRY_DELAYS_MS[attempt]);
      continue;
    }
    break;
  }

  if (!response) throw apiUnavailableError();

  if (!response.ok) {
    const payload = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    const error = new Error(errorMessage(payload, response.status));
    error.status = response.status;
    error.details = payload.details;
    throw error;
  }

  if (response.status === 204) return null;
  return response.json();
}

async function request(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  if (method !== "GET") return executeRequest(path, options);

  const teamId = window.localStorage.getItem("lh_active_team") || "";
  const key = `${teamId}:${supportUserId()}:${path}`;
  const existing = inFlightGetRequests.get(key);
  if (existing) return existing;

  const pending = executeRequest(path, options).finally(() => {
    if (inFlightGetRequests.get(key) === pending) {
      inFlightGetRequests.delete(key);
    }
  });
  inFlightGetRequests.set(key, pending);
  return pending;
}

async function stream(path, onEvent, signal) {
  const teamId = window.localStorage.getItem("lh_active_team");
  const supportId = supportUserId();
  let response;
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      credentials: "include",
      headers: {
        ...(teamId ? { "X-Team-ID": teamId } : {}),
        ...(supportId ? { "X-Support-User-ID": supportId } : {}),
      },
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw apiUnavailableError(error);
  }
  if (!response.ok || !response.body)
    throw new Error(`Stream request failed with status ${response.status}`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replaceAll("\r\n", "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data) onEvent(JSON.parse(data));
      boundary = buffer.indexOf("\n\n");
    }
  }
}

export const panelApi = {
  selectTeam: (teamId) => window.localStorage.setItem("lh_active_team", teamId),
  selectSupportUser: (userId) =>
    window.sessionStorage.setItem(SUPPORT_USER_KEY, userId),
  clearSupportUser: () => window.sessionStorage.removeItem(SUPPORT_USER_KEY),
  registrationStatus: () => request("/auth/registration"),
  me: () => request("/auth/me"),
  registrationOptions: (body) =>
    request("/auth/register/options", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  verifyRegistration: (body) =>
    request("/auth/register/verify", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  authenticationOptions: (body) =>
    request("/auth/login/options", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  verifyAuthentication: (body) =>
    request("/auth/login/verify", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  continueSso: (interactionUid) =>
    request("/auth/sso/continue", {
      method: "POST",
      body: JSON.stringify({ interactionUid }),
    }),
  startSso: (returnTo = "/") =>
    request(`/auth/oidc/start?${new URLSearchParams({ return_to: returnTo })}`),
  logout: async () => {
    const response = await request("/auth/logout", { method: "POST" });
    csrfToken = "";
    return response;
  },
  registrationSettings: () => request("/auth/admin/registration"),
  updateRegistrationSettings: (body) =>
    request("/auth/admin/registration", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  adminUsers: () => request("/auth/admin/users"),
  teams: () => request("/teams"),
  createTeam: (body) =>
    request("/teams", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateTeam: (teamId, body) =>
    request(`/teams/${teamId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  acceptInvitation: (token) =>
    request("/teams/invitations/accept", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  teamMembers: (teamId) => request(`/teams/${teamId}/members`),
  teamInvitations: (teamId) => request(`/teams/${teamId}/invitations`),
  createInvitation: (teamId, body) =>
    request(`/teams/${teamId}/invitations`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cloudflareConnections: () => request("/integrations/cloudflare"),
  disconnectCloudflare: (integrationId) =>
    request(`/integrations/cloudflare/${integrationId}`, { method: "DELETE" }),
  cloudflareZones: () => request("/integrations/cloudflare/zones"),
  cloudflareConnect: (returnPath = "/settings/integrations") =>
    request("/integrations/cloudflare/connect", {
      method: "POST",
      body: JSON.stringify({ returnPath }),
    }),
  digitalOceanConnections: () => request("/integrations/digitalocean"),
  disconnectDigitalOcean: (integrationId) =>
    request(`/integrations/digitalocean/${integrationId}`, { method: "DELETE" }),
  digitalOceanConnect: (returnPath = "/settings/integrations") =>
    request("/integrations/digitalocean/connect", {
      method: "POST",
      body: JSON.stringify({ returnPath }),
    }),
  databases: () => request("/panel/databases"),
  createDatabase: (body) =>
    request("/panel/databases", { method: "POST", body: JSON.stringify(body) }),
  deleteDatabase: (databaseId) =>
    request(`/panel/databases/${databaseId}`, { method: "DELETE" }),
  databaseCredentials: (databaseId) =>
    request(`/panel/databases/${databaseId}/credentials`),
  rotateDatabasePassword: (databaseId) =>
    request(`/panel/databases/${databaseId}/rotate-password`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  linkDatabase: (databaseId, body) =>
    request(`/panel/databases/${databaseId}/links`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateDatabaseLink: (linkId, body) =>
    request(`/panel/database-links/${linkId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  unlinkDatabase: (linkId) =>
    request(`/panel/database-links/${linkId}`, { method: "DELETE" }),
  registerDatabaseCluster: (body) =>
    request("/panel/database-clusters", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  unregisterDatabaseCluster: (clusterId) =>
    request(`/panel/database-clusters/${clusterId}`, { method: "DELETE" }),
  shareDatabaseCluster: (clusterId, shared) =>
    request(`/panel/database-clusters/${clusterId}/sharing`, {
      method: "PUT",
      body: JSON.stringify({ shared }),
    }),
  digitalOceanResources: () => request("/panel/digitalocean/resources"),
  digitalOceanDatabaseOptions: (integrationId) =>
    request(`/panel/digitalocean/${integrationId}/database-options`),
  createDigitalOceanCluster: (integrationId, body) =>
    request(`/panel/digitalocean/${integrationId}/clusters`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteDigitalOceanCluster: (integrationId, clusterId) =>
    request(
      `/panel/digitalocean/${integrationId}/clusters/${encodeURIComponent(clusterId)}`,
      { method: "DELETE" },
    ),
  githubConnections: () => request("/integrations/github"),
  disconnectGithub: () =>
    request("/integrations/github/user", { method: "DELETE" }),
  githubRepositories: () => request("/integrations/github/repositories"),
  refreshGithubRepositories: () =>
    request("/integrations/github/repositories/refresh", { method: "POST" }),
  githubConnect: (returnPath = "/settings/integrations") =>
    request("/integrations/github/connect", {
      method: "POST",
      body: JSON.stringify({ returnPath }),
    }),
  overview: () => request("/panel/overview"),
  applications: () => request("/panel/applications"),
  application: (applicationId) =>
    request(`/panel/applications/${applicationId}`),
  createApplication: (body) =>
    request("/panel/applications", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateApplication: (applicationId, body) =>
    request(`/panel/applications/${applicationId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  writePersistentFile: (applicationId, body) =>
    request(`/panel/applications/${applicationId}/persistent-files`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  applicationAction: (applicationId, action) =>
    request(`/panel/applications/${applicationId}/actions/${action}`, {
      method: "POST",
    }),
  applicationLogs: (applicationId, lines = 200) =>
    request(`/panel/applications/${applicationId}/logs`, {
      method: "POST",
      body: JSON.stringify({ lines }),
    }),
  applicationCommand: (applicationId, commandId) =>
    request(`/panel/applications/${applicationId}/commands/${commandId}`),
  streamApplicationCommand: (applicationId, commandId, onEvent, signal) =>
    stream(
      `/panel/applications/${applicationId}/commands/${commandId}/events`,
      onEvent,
      signal,
    ),
  rollbackApplication: (applicationId, deploymentId) =>
    request(
      `/panel/applications/${applicationId}/deployments/${deploymentId}/rollback`,
      { method: "POST" },
    ),
  saveEnvironmentVariable: (applicationId, key, value) =>
    request(
      `/panel/applications/${applicationId}/environment/${encodeURIComponent(key)}`,
      { method: "PUT", body: JSON.stringify({ value }) },
    ),
  deleteEnvironmentVariable: (applicationId, key) =>
    request(
      `/panel/applications/${applicationId}/environment/${encodeURIComponent(key)}`,
      { method: "DELETE" },
    ),
  deleteApplication: (applicationId) =>
    request(`/panel/applications/${applicationId}`, { method: "DELETE" }),
  applicationTargets: () => request("/panel/application-targets"),
  nodes: () => request("/panel/nodes"),
  createNode: (body) =>
    request("/panel/nodes", { method: "POST", body: JSON.stringify(body) }),
  deleteNode: (nodeId) =>
    request(`/panel/nodes/${nodeId}`, { method: "DELETE" }),
  rotateNodeToken: (nodeId) =>
    request(`/panel/nodes/${nodeId}/rotate-token`, { method: "POST" }),
  certificateScheduler: () => request("/panel/certificates/scheduler"),
  runCertificateScheduler: () =>
    request("/panel/certificates/scheduler/run", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  firewallBans: () => request("/panel/firewall/bans"),
  unbanFirewallAddress: (ipAddress, reason) =>
    request("/panel/firewall/bans/unban", {
      method: "POST",
      body: JSON.stringify({ ipAddress, reason }),
    }),
  domains: () => request("/panel/domains"),
  retryDomainProvisioning: (domainId) =>
    request(`/panel/domains/${domainId}/retry-provisioning`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  deployments: () => request("/panel/deployments"),
  deploymentLogs: (applicationId, commandId) =>
    request(`/panel/applications/${applicationId}/commands/${commandId}`),
  cancelDeployment: (deploymentId) =>
    request(`/panel/deployments/${deploymentId}/cancel`, { method: "POST" }),
  notifications: () => request("/panel/notifications"),
  readNotification: (notificationId) =>
    request(`/panel/notifications/${notificationId}/read`, { method: "POST" }),
  readAllNotifications: () =>
    request("/panel/notifications/read-all", { method: "POST" }),
  monitoringSummary: () => request("/panel/monitoring/summary"),
  monitoringSettings: () => request("/panel/monitoring/settings"),
  updateMonitoringSettings: (body) =>
    request("/panel/monitoring/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  monitoredApplications: () => request("/panel/monitoring/applications"),
  updateApplicationMonitoring: (applicationId, body) =>
    request(`/panel/monitoring/applications/${applicationId}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  monitoringTimeseries: (scope, resourceId, range) =>
    request(
      `/panel/monitoring/timeseries?scope=${encodeURIComponent(scope)}&resourceId=${encodeURIComponent(resourceId)}&range=${encodeURIComponent(range)}`,
    ),
  monitoringAlerts: () => request("/panel/monitoring/alerts"),
};
