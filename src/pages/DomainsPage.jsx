import { useEffect, useState } from "react";
import { Cloud, Globe2, LoaderCircle, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { panelApi } from "../api/client.js";

function displayDate(value) {
  if (!value) return "Not issued";
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Oslo",
  }).format(new Date(value));
}

function needsRetry(domain) {
  return (
    domain.status !== "active" ||
    domain.proxyStatus === "error" ||
    Boolean(domain.lastError)
  );
}

export function DomainsPage() {
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await panelApi.domains();
      setDomains(response.data);
    } catch (caught) {
      setError(caught.message || "Could not load domains");
    } finally {
      setLoading(false);
    }
  }

  async function retry(domain) {
    setRetrying(domain.id);
    setError("");
    setNotice("");
    try {
      const response = await panelApi.retryDomainProvisioning(domain.id);
      setNotice(
        response.data?.certificateQueued
          ? `${domain.hostname}: certificate setup queued.`
          : `${domain.hostname}: DNS is active. A certificate is queued once a public route exists.`,
      );
      await load();
    } catch (caught) {
      setError(caught.message || `Could not retry ${domain.hostname}`);
    } finally {
      setRetrying("");
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="resource-page">
      <div className="resource-heading">
        <div>
          <h2>Domains</h2>
          <p>Cloudflare DNS, origin proxy, and certificate state.</p>
        </div>
        <button className="secondary" onClick={load} disabled={loading}>
          {loading ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <RefreshCw size={16} />
          )}
          Refresh
        </button>
      </div>
      {error && <div className="data-error">{error}</div>}
      {notice && <div className="settings-empty">{notice}</div>}
      <div className="resource-list">
        {!loading && domains.length === 0 && (
          <div className="empty-row">
            Domains are created when you add an application.
          </div>
        )}
        {domains.map((domain) => (
          <div className="resource-row domain-row" key={domain.id}>
            <div className="resource-symbol">
              <Globe2 size={18} />
            </div>
            <div className="resource-main">
              <b>{domain.hostname}</b>
              <span>
                {domain.recordType} → {domain.dnsTarget}
              </span>
              {domain.lastError && (
                <p className="domain-error" role="status">
                  {domain.reauthorizationRequired
                    ? "Cloudflare must be reconnected under Settings → Integrations."
                    : domain.lastError}
                </p>
              )}
            </div>
            <div className="resource-detail">
              <small>Cloudflare DNS</small>
              <b className={domain.status === "active" ? "online-text" : "muted-text"}>
                <Cloud size={12} /> {domain.status} {domain.proxied ? "· proxied" : ""}
              </b>
            </div>
            <div className="resource-detail">
              <small>Origin TLS</small>
              <b className={domain.proxyStatus === "active" ? "online-text" : "muted-text"}>
                <ShieldCheck size={12} /> {domain.proxyStatus}
              </b>
            </div>
            <div className="resource-detail">
              <small>Certificate expires</small>
              <b>{displayDate(domain.certificateExpiresAt)}</b>
            </div>
            {needsRetry(domain) && (
              <button
                className="row-action"
                onClick={() => retry(domain)}
                disabled={retrying === domain.id || domain.reauthorizationRequired}
                title={
                  domain.reauthorizationRequired
                    ? "Reconnect Cloudflare first"
                    : "Retry DNS and certificate setup"
                }
                aria-label={`Retry ${domain.hostname}`}
              >
                {retrying === domain.id ? (
                  <LoaderCircle className="spin" size={14} />
                ) : (
                  <RotateCcw size={14} />
                )}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
