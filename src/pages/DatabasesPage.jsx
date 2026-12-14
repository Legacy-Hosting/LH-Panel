import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Link,
  LinkOff,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { panelApi } from "../api/client.js";
import { useFeedback } from "../components/FeedbackProvider.jsx";

const FIELD_LABELS = {
  host: "Host",
  port: "Port",
  username: "Username",
  password: "Password",
  database: "Database name",
  caBase64: "CA certificate (base64)",
};
const FIELDS = Object.keys(FIELD_LABELS);
const FALLBACK_NAMES = {
  host: "DB_HOST",
  port: "DB_PORT",
  username: "DB_USERNAME",
  password: "DB_PASSWORD",
  database: "DB_DATABASE",
  caBase64: "DB_CA_BASE64",
};

function statusClass(status) {
  return status === "ready" ? "online-text" : "muted-text";
}

async function copy(feedback, value, label) {
  try {
    await navigator.clipboard.writeText(value);
    feedback.success(`${label} copied.`);
  } catch {
    feedback.error("Could not copy to the clipboard.");
  }
}

export function DatabasesPage({ team, isPlatformAdmin }) {
  const feedback = useFeedback();
  const [databases, setDatabases] = useState([]);
  const [clusters, setClusters] = useState([]);
  const [defaults, setDefaults] = useState(FALLBACK_NAMES);
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [creating, setCreating] = useState(false);
  const [linking, setLinking] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const [doRevision, setDoRevision] = useState(0);
  const canWrite = ["owner", "administrator", "developer"].includes(team?.role);
  const canAdminister = ["owner", "administrator"].includes(team?.role);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [response, apps] = await Promise.all([
        panelApi.databases(),
        panelApi.applications().catch(() => ({ data: [] })),
      ]);
      setDatabases(response.data);
      setClusters(response.meta?.clusters || []);
      setDefaults(response.meta?.defaultEnvironmentNames || FALLBACK_NAMES);
      setApplications(apps.data || []);
    } catch (caught) {
      setError(caught.message || "Could not load databases");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, team?.id]);

  async function remove(database) {
    const approved = await feedback.confirm({
      title: `Delete ${database.name}?`,
      message: `The database ${database.databaseName} and its user are permanently deleted from the cluster, with all data. Applications using it lose their database variables. This cannot be undone.`,
      confirmLabel: "Delete database",
      tone: "danger",
    });
    if (!approved) return;
    setBusy(`delete-${database.id}`);
    try {
      await panelApi.deleteDatabase(database.id);
      feedback.success(`${database.name} was deleted.`);
      await load();
    } catch (caught) {
      feedback.error(caught.message || "Could not delete the database");
      await load();
    } finally {
      setBusy("");
    }
  }

  async function rotate(database) {
    const approved = await feedback.confirm({
      title: `Rotate the password for ${database.name}?`,
      message:
        "The old password stops working right away. Linked applications get the new password the next time they restart or deploy.",
      confirmLabel: "Rotate password",
      tone: "danger",
    });
    if (!approved) return;
    setBusy(`rotate-${database.id}`);
    try {
      await panelApi.rotateDatabasePassword(database.id);
      feedback.success("The password was rotated. Restart linked applications.");
    } catch (caught) {
      feedback.error(caught.message || "Could not rotate the password");
    } finally {
      setBusy("");
    }
  }

  async function showCredentials(database) {
    setBusy(`credentials-${database.id}`);
    try {
      const response = await panelApi.databaseCredentials(database.id);
      setCredentials({ database, values: response.data });
    } catch (caught) {
      feedback.error(caught.message || "Could not load the connection details");
    } finally {
      setBusy("");
    }
  }

  async function unlink(database, link) {
    const approved = await feedback.confirm({
      title: `Disconnect ${database.name} from ${link.applicationName}?`,
      message:
        "The database variables are removed from the application at its next restart or deploy. The database itself is kept.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (!approved) return;
    setBusy(`unlink-${link.id}`);
    try {
      await panelApi.unlinkDatabase(link.id);
      await load();
      await offerRestart(link.applicationId, link.applicationName);
    } catch (caught) {
      feedback.error(caught.message || "Could not disconnect the database");
    } finally {
      setBusy("");
    }
  }

  async function offerRestart(applicationId, applicationName) {
    const restart = await feedback.confirm({
      title: `Restart ${applicationName} now?`,
      message:
        "Database variables are applied when the application starts. Restart now, or they apply at the next deploy or restart.",
      confirmLabel: "Restart now",
      cancelLabel: "Later",
    });
    if (!restart) return;
    try {
      await panelApi.applicationAction(applicationId, "restart");
      feedback.success(`${applicationName} is restarting.`);
    } catch (caught) {
      feedback.error(caught.message || "Could not restart the application");
    }
  }

  return (
    <div className="resource-page databases-page">
      <div className="resource-heading">
        <div>
          <h2>Databases</h2>
          <p>
            Managed MySQL databases. Connect one to an application and it gets
            the connection details as environment variables.
          </p>
        </div>
        <div className="heading-actions">
          <button className="secondary" onClick={load} disabled={loading}>
            {loading ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <RefreshCw size={16} />
            )}
            Refresh
          </button>
          {canWrite && (
            <button
              className="primary"
              onClick={() => setCreating(true)}
              disabled={clusters.length === 0}
              title={
                clusters.length === 0
                  ? "No database cluster is available to this workspace yet"
                  : "Create a database"
              }
            >
              <Plus size={16} />
              New database
            </button>
          )}
        </div>
      </div>
      {error && <div className="data-error">{error}</div>}
      {!loading && clusters.length === 0 && (
        <div className="settings-empty">
          No database cluster is available to this workspace yet.
          {isPlatformAdmin
            ? " Connect DigitalOcean under Settings → Integrations and add a cluster below."
            : " Contact Legacy Hosting support."}
        </div>
      )}
      <div className="resource-list">
        {!loading && databases.length === 0 && (
          <div className="empty-row">No databases yet.</div>
        )}
        {databases.map((database) => (
          <div className="database-block" key={database.id}>
            <div className="resource-row database-row">
              <div className="resource-symbol">
                <Database size={18} />
              </div>
              <div className="resource-main">
                <b>{database.name}</b>
                <span>
                  {database.databaseName} · user {database.username}
                </span>
                {database.lastError && (
                  <p className="domain-error" role="status">
                    {database.lastError}
                  </p>
                )}
              </div>
              <div className="resource-detail">
                <small>Cluster</small>
                <b>{database.cluster.name}</b>
                <span>
                  {database.cluster.host}:{database.cluster.port}
                </span>
              </div>
              <div className="resource-detail">
                <small>Status</small>
                <b className={statusClass(database.status)}>{database.status}</b>
              </div>
              <div className="row-actions">
                {canWrite && database.status === "ready" && (
                  <>
                    <button
                      className="row-action"
                      onClick={() => setLinking({ database })}
                      title="Connect to an application"
                      aria-label={`Connect ${database.name} to an application`}
                    >
                      <Link size={14} />
                    </button>
                    <button
                      className="row-action"
                      onClick={() => showCredentials(database)}
                      disabled={busy === `credentials-${database.id}`}
                      title="Show connection details"
                      aria-label={`Show connection details for ${database.name}`}
                    >
                      {busy === `credentials-${database.id}` ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <Eye size={14} />
                      )}
                    </button>
                    <button
                      className="row-action"
                      onClick={() => rotate(database)}
                      disabled={busy === `rotate-${database.id}`}
                      title="Rotate password"
                      aria-label={`Rotate password for ${database.name}`}
                    >
                      {busy === `rotate-${database.id}` ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <KeyRound size={14} />
                      )}
                    </button>
                  </>
                )}
                {canWrite && (
                  <button
                    className="row-action danger-action"
                    onClick={() => remove(database)}
                    disabled={busy === `delete-${database.id}`}
                    title="Delete database"
                    aria-label={`Delete ${database.name}`}
                  >
                    {busy === `delete-${database.id}` ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <Trash2 size={14} />
                    )}
                  </button>
                )}
              </div>
            </div>
            {database.links.length > 0 && (
              <div className="database-links">
                {database.links.map((link) => (
                  <div className="database-link" key={link.id}>
                    <div>
                      <b>{link.applicationName}</b>
                      <span className="env-name-list">
                        {FIELDS.map((field) => (
                          <code key={field} title={FIELD_LABELS[field]}>
                            {link.environmentNames[field]}
                          </code>
                        ))}
                      </span>
                    </div>
                    {canWrite && (
                      <div className="row-actions">
                        <button
                          className="row-action"
                          onClick={() => setLinking({ database, link })}
                          title="Change variable names"
                          aria-label={`Change variable names for ${link.applicationName}`}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          className="row-action danger-action"
                          onClick={() => unlink(database, link)}
                          disabled={busy === `unlink-${link.id}`}
                          title="Disconnect from application"
                          aria-label={`Disconnect ${database.name} from ${link.applicationName}`}
                        >
                          <LinkOff size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {isPlatformAdmin && canAdminister && (
        <DigitalOceanClusters
          isPlatformAdmin={isPlatformAdmin}
          revision={doRevision}
          onChanged={() => {
            setDoRevision((value) => value + 1);
            load();
          }}
        />
      )}

      {creating && (
        <CreateDatabaseModal
          clusters={clusters}
          onClose={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            await load();
          }}
        />
      )}
      {linking && (
        <LinkDatabaseModal
          database={linking.database}
          link={linking.link}
          defaults={defaults}
          applications={applications.filter(
            (application) =>
              linking.link ||
              !linking.database.links.some(
                (existing) => existing.applicationId === application.id,
              ),
          )}
          onClose={() => setLinking(null)}
          onSaved={async (applicationId, applicationName) => {
            setLinking(null);
            await load();
            await offerRestart(applicationId, applicationName);
          }}
        />
      )}
      {credentials && (
        <CredentialsModal
          database={credentials.database}
          values={credentials.values}
          onClose={() => setCredentials(null)}
        />
      )}
    </div>
  );
}

function Modal({ title, description, onClose, busy, children }) {
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={busy ? undefined : onClose}
    >
      <section
        className="modal database-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button
            className="icon-btn"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function CreateDatabaseModal({ clusters, onClose, onCreated }) {
  const feedback = useFeedback();
  const [name, setName] = useState("");
  const [clusterId, setClusterId] = useState(clusters[0]?.id || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await panelApi.createDatabase({ name, clusterId });
      feedback.success(`Database ${response.data.databaseName} was created.`);
      await onCreated();
    } catch (caught) {
      setError(caught.message || "Could not create the database");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New database"
      description="Creates a MySQL database and a user that can only reach that database."
      onClose={onClose}
      busy={busy}
    >
      <form className="application-form" onSubmit={submit}>
        {error && <div className="data-error">{error}</div>}
        <label>
          <span>Name</span>
          <input
            required
            minLength={2}
            maxLength={40}
            pattern="[A-Za-z][A-Za-z0-9_\-]*"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="my-app"
            disabled={busy}
            autoFocus
          />
        </label>
        <label>
          <span>Cluster</span>
          <select
            value={clusterId}
            onChange={(event) => setClusterId(event.target.value)}
            disabled={busy}
            required
          >
            {clusters.map((cluster) => (
              <option key={cluster.id} value={cluster.id}>
                {cluster.name}
                {cluster.region ? ` · ${cluster.region}` : ""}
                {cluster.shared && !cluster.ownedByTeam ? " · Legacy Hosting" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !name || !clusterId}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}
            {busy ? "Creating…" : "Create database"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LinkDatabaseModal({
  database,
  link,
  defaults,
  applications,
  onClose,
  onSaved,
}) {
  const [applicationId, setApplicationId] = useState(
    link?.applicationId || applications[0]?.id || "",
  );
  const [names, setNames] = useState(link?.environmentNames || defaults);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const environmentNames = Object.fromEntries(
        FIELDS.map((field) => [field, names[field].trim()]),
      );
      if (link) {
        await panelApi.updateDatabaseLink(link.id, { environmentNames });
        await onSaved(link.applicationId, link.applicationName);
      } else {
        await panelApi.linkDatabase(database.id, {
          applicationId,
          environmentNames,
        });
        const application = applications.find((item) => item.id === applicationId);
        await onSaved(applicationId, application?.name || "the application");
      }
    } catch (caught) {
      setError(caught.message || "Could not save the connection");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={link ? `Variables for ${link.applicationName}` : `Connect ${database.name}`}
      description="The application receives these environment variables. Keep the defaults or use your own names."
      onClose={onClose}
      busy={busy}
    >
      <form className="application-form" onSubmit={submit}>
        {error && <div className="data-error">{error}</div>}
        {!link && (
          <label>
            <span>Application</span>
            <select
              value={applicationId}
              onChange={(event) => setApplicationId(event.target.value)}
              disabled={busy}
              required
            >
              {applications.length === 0 && (
                <option value="">No applications available</option>
              )}
              {applications.map((application) => (
                <option key={application.id} value={application.id}>
                  {application.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="form-grid">
          {FIELDS.map((field) => (
            <label key={field}>
              <span>{FIELD_LABELS[field]}</span>
              <input
                required
                maxLength={191}
                pattern="[A-Za-z_][A-Za-z0-9_]*"
                value={names[field]}
                onChange={(event) =>
                  setNames((current) => ({ ...current, [field]: event.target.value }))
                }
                disabled={busy}
                spellCheck="false"
              />
            </label>
          ))}
        </div>
        <button
          type="button"
          className="text-button"
          onClick={() => setNames(defaults)}
          disabled={busy}
        >
          Use default names
        </button>
        <p className="form-hint">
          These variables replace custom variables with the same name. They
          apply when the application restarts or deploys.
        </p>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || (!link && !applicationId)}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Link size={16} />}
            {link ? "Save names" : "Connect"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CredentialsModal({ database, values, onClose }) {
  const feedback = useFeedback();
  const [revealed, setRevealed] = useState(false);
  const rows = [
    ["Host", values.host],
    ["Port", String(values.port)],
    ["Username", values.username],
    ["Password", values.password, true],
    ["Database", values.database],
    ["Connection URI", values.uri, true],
    ["CA certificate (base64)", values.caBase64 || "", false, true],
  ];
  return (
    <Modal
      title={`Connection details · ${database.name}`}
      description="TLS is required. Use the CA certificate to verify the server."
      onClose={onClose}
    >
      <div className="credential-list">
        {rows.map(([label, value, secret, long]) => (
          <div className="credential-row" key={label}>
            <small>{label}</small>
            <code className={long ? "credential-long" : ""}>
              {secret && !revealed ? "••••••••••••" : value}
            </code>
            <button
              type="button"
              className="row-action"
              onClick={() => copy(feedback, value, label)}
              title={`Copy ${label}`}
              aria-label={`Copy ${label}`}
            >
              <Copy size={14} />
            </button>
          </div>
        ))}
      </div>
      <div className="modal-actions">
        <button
          type="button"
          className="secondary"
          onClick={() => setRevealed((current) => !current)}
        >
          {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
          {revealed ? "Hide secrets" : "Show secrets"}
        </button>
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

function DigitalOceanClusters({ isPlatformAdmin, revision, onChanged }) {
  const feedback = useFeedback();
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [creatingFor, setCreatingFor] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await panelApi.digitalOceanResources();
      setAccounts(response.data);
    } catch (caught) {
      setError(caught.message || "Could not load DigitalOcean");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, revision]);

  async function run(key, action, success) {
    setBusy(key);
    try {
      await action();
      if (success) feedback.success(success);
      onChanged();
    } catch (caught) {
      feedback.error(caught.message || "The request failed");
    } finally {
      setBusy("");
    }
  }

  async function deleteCluster(account, cluster) {
    const typed = window.prompt(
      `Deleting ${cluster.name} destroys the cluster and every database on it in DigitalOcean. This cannot be undone.\n\nType the cluster name to confirm:`,
    );
    if (typed === null) return;
    if (typed.trim() !== cluster.name) {
      feedback.error("The name did not match. Nothing was deleted.");
      return;
    }
    await run(
      `delete-${cluster.id}`,
      () => panelApi.deleteDigitalOceanCluster(account.integrationId, cluster.id),
      `${cluster.name} is being deleted in DigitalOcean.`,
    );
  }

  return (
    <section className="digitalocean-section">
      <div className="resource-heading">
        <div>
          <h2>DigitalOcean clusters</h2>
          <p>
            Platform admins only. Clusters in Legacy Hosting's DigitalOcean
            account. A MySQL cluster added to the panel is offered to every
            workspace for new databases.
          </p>
        </div>
        <button className="secondary" onClick={load} disabled={loading}>
          {loading ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}
          Refresh
        </button>
      </div>
      {error && <div className="data-error">{error}</div>}
      {!loading && accounts.length === 0 && (
        <div className="settings-empty">
          No DigitalOcean account is connected. Connect one under Settings →
          Integrations.
        </div>
      )}
      {accounts.map((account) => (
        <div className="digitalocean-account" key={account.integrationId}>
          <div className="digitalocean-account-head">
            <b>{account.displayName}</b>
            <button
              className="secondary"
              onClick={() => setCreatingFor(account)}
              disabled={Boolean(account.error)}
            >
              <Plus size={16} />
              New cluster
            </button>
          </div>
          {account.error && <div className="data-error">{account.error.message}</div>}
          <div className="resource-list">
            {!account.error && account.clusters.length === 0 && (
              <div className="empty-row">No database clusters in this account.</div>
            )}
            {account.clusters.map((cluster) => (
              <div className="resource-row database-row" key={cluster.id}>
                <div className="resource-symbol">
                  <Server size={18} />
                </div>
                <div className="resource-main">
                  <b>{cluster.name}</b>
                  <span>
                    {cluster.engine} {cluster.version || ""} · {cluster.region} ·{" "}
                    {cluster.size} · {cluster.nodes} node{cluster.nodes === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="resource-detail">
                  <small>Status</small>
                  <b className={cluster.status === "online" ? "online-text" : "muted-text"}>
                    {cluster.status}
                  </b>
                  <span>
                    {cluster.registeredClusterId
                      ? cluster.shared
                        ? "In panel · shared with all workspaces"
                        : "In panel"
                      : "Not in panel"}
                  </span>
                </div>
                <div className="resource-detail" />
                <div className="row-actions">
                  {cluster.engine === "mysql" && !cluster.registeredClusterId && (
                    <button
                      className="secondary compact"
                      onClick={() =>
                        run(
                          `register-${cluster.id}`,
                          () =>
                            panelApi.registerDatabaseCluster({
                              integrationId: account.integrationId,
                              externalClusterId: cluster.id,
                            }),
                          `${cluster.name} can now hold databases.`,
                        )
                      }
                      disabled={busy === `register-${cluster.id}` || cluster.status !== "online"}
                    >
                      {busy === `register-${cluster.id}` ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <Plus size={14} />
                      )}
                      Use for databases
                    </button>
                  )}
                  {cluster.registeredClusterId && isPlatformAdmin && (
                    <button
                      className="row-action"
                      onClick={() =>
                        run(
                          `share-${cluster.id}`,
                          () =>
                            panelApi.shareDatabaseCluster(
                              cluster.registeredClusterId,
                              !cluster.shared,
                            ),
                          cluster.shared
                            ? `${cluster.name} is no longer offered to other workspaces.`
                            : `Every workspace can now create databases on ${cluster.name}.`,
                        )
                      }
                      disabled={busy === `share-${cluster.id}`}
                      title={
                        cluster.shared
                          ? "Stop offering to all workspaces"
                          : "Offer to all workspaces"
                      }
                      aria-label={`Toggle sharing for ${cluster.name}`}
                    >
                      <Share2 size={14} className={cluster.shared ? "online-text" : ""} />
                    </button>
                  )}
                  {cluster.registeredClusterId && (
                    <button
                      className="row-action"
                      onClick={() =>
                        run(
                          `unregister-${cluster.id}`,
                          () => panelApi.unregisterDatabaseCluster(cluster.registeredClusterId),
                          `${cluster.name} was removed from the panel.`,
                        )
                      }
                      disabled={busy === `unregister-${cluster.id}`}
                      title="Remove from the panel (keeps the cluster in DigitalOcean)"
                      aria-label={`Remove ${cluster.name} from the panel`}
                    >
                      <LinkOff size={14} />
                    </button>
                  )}
                  <button
                    className="row-action danger-action"
                    onClick={() => deleteCluster(account, cluster)}
                    disabled={busy === `delete-${cluster.id}`}
                    title="Delete the cluster in DigitalOcean"
                    aria-label={`Delete ${cluster.name} in DigitalOcean`}
                  >
                    {busy === `delete-${cluster.id}` ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <Trash2 size={14} />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      {creatingFor && (
        <CreateClusterModal
          account={creatingFor}
          onClose={() => setCreatingFor(null)}
          onCreated={() => {
            setCreatingFor(null);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

function CreateClusterModal({ account, onClose, onCreated }) {
  const feedback = useFeedback();
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState({
    name: "",
    region: "ams3",
    version: "",
    numNodes: 1,
    size: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    panelApi
      .digitalOceanDatabaseOptions(account.integrationId)
      .then((response) => {
        if (!active) return;
        setOptions(response.data);
        const layout = response.data.layouts?.[0];
        setForm((current) => ({
          ...current,
          region: response.data.regions?.includes(current.region)
            ? current.region
            : response.data.regions?.[0] || "",
          version: response.data.versions?.at(-1) || "",
          numNodes: layout?.num_nodes || 1,
          size: layout?.sizes?.[0] || "",
        }));
      })
      .catch((caught) => active && setError(caught.message || "Could not load options"));
    return () => {
      active = false;
    };
  }, [account.integrationId]);

  const sizes = useMemo(
    () =>
      options?.layouts?.find((layout) => layout.num_nodes === Number(form.numNodes))
        ?.sizes || [],
    [options, form.numNodes],
  );

  function update(field, value) {
    setForm((current) => {
      const next = { ...current, [field]: value };
      if (field === "numNodes") {
        const layout = options?.layouts?.find(
          (item) => item.num_nodes === Number(value),
        );
        if (layout && !layout.sizes.includes(next.size)) next.size = layout.sizes[0];
      }
      return next;
    });
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await panelApi.createDigitalOceanCluster(account.integrationId, {
        name: form.name,
        region: form.region,
        size: form.size,
        numNodes: Number(form.numNodes),
        ...(form.version ? { version: form.version } : {}),
      });
      feedback.success(
        `${form.name} is being created. It takes a few minutes before it is online.`,
      );
      onCreated();
    } catch (caught) {
      setError(caught.message || "Could not create the cluster");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New MySQL cluster"
      description={`Created in ${account.displayName}. DigitalOcean bills the cluster to that account.`}
      onClose={onClose}
      busy={busy}
    >
      <form className="application-form" onSubmit={submit}>
        {error && <div className="data-error">{error}</div>}
        {!options && !error && (
          <div className="settings-empty">
            <LoaderCircle className="spin" size={14} /> Loading options…
          </div>
        )}
        <label>
          <span>Name</span>
          <input
            required
            minLength={3}
            maxLength={63}
            pattern="[a-z0-9][a-z0-9\-]*[a-z0-9]"
            value={form.name}
            onChange={(event) => update("name", event.target.value)}
            placeholder="lh-customers-ams3"
            disabled={busy}
          />
        </label>
        <div className="form-grid">
          <label>
            <span>Region</span>
            <select
              value={form.region}
              onChange={(event) => update("region", event.target.value)}
              disabled={busy || !options}
            >
              {(options?.regions || []).map((region) => (
                <option key={region}>{region}</option>
              ))}
            </select>
          </label>
          <label>
            <span>MySQL version</span>
            <select
              value={form.version}
              onChange={(event) => update("version", event.target.value)}
              disabled={busy || !options}
            >
              {(options?.versions || []).map((version) => (
                <option key={version}>{version}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Nodes</span>
            <select
              value={form.numNodes}
              onChange={(event) => update("numNodes", event.target.value)}
              disabled={busy || !options}
            >
              {(options?.layouts || []).map((layout) => (
                <option key={layout.num_nodes} value={layout.num_nodes}>
                  {layout.num_nodes}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Size</span>
            <select
              value={form.size}
              onChange={(event) => update("size", event.target.value)}
              disabled={busy || !options}
            >
              {sizes.map((size) => (
                <option key={size}>{size}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !form.name || !form.size}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}
            {busy ? "Creating…" : "Create cluster"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
