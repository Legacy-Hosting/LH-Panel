import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, PlayCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { panelApi } from "../api/client.js";
import { useFeedback } from "../components/FeedbackProvider.jsx";

function timestamp(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function daysLeft(value) {
  if (!value) return null;
  return Math.floor((new Date(value).getTime() - Date.now()) / 86_400_000);
}

const SKIP_REASONS = {
  agent_offline: "Agent offline",
  no_public_routes: "No public routes",
  cloudflare_reauthorization_required: "Cloudflare needs reconnect",
  cloudflare_zone_not_connected: "Zone not connected",
};

export function AdminCertificatesPage() {
  const feedback = useFeedback();
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await panelApi.certificateScheduler();
      setState(response.data);
    } catch (caught) {
      setError(caught.message || "Could not load certificate status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function runNow() {
    const pending = state?.preview?.queued?.length ?? 0;
    const approved = await feedback.confirm({
      title: "Run certificate check now?",
      message:
        pending > 0
          ? `This queues ${pending} certificate command(s) for the agents, exactly like the scheduled run. Domains in backoff or without a working Cloudflare connection are skipped.`
          : "Nothing is due right now. The check runs anyway and will only queue domains that need a certificate.",
      confirmLabel: "Run now",
    });
    if (!approved) return;
    setRunning(true);
    try {
      const response = await panelApi.runCertificateScheduler();
      const queued = response.data.queued.length;
      feedback.success(
        queued
          ? `Queued ${queued} certificate command(s).`
          : "Certificate check finished. Nothing needed renewal.",
      );
      await load();
    } catch (caught) {
      feedback.error(caught.message || "Could not run the certificate check");
    } finally {
      setRunning(false);
    }
  }

  const preview = state?.preview;

  return (
    <div className="settings-page admin-certificates-page">
      <div className="settings-heading admin-firewall-heading">
        <div>
          <h2>Certificates</h2>
          <p>
            {state
              ? `Runs automatically every ${state.intervalMinutes} minutes and renews certificates ${state.renewalDays} days before expiry, at most ${state.batchSize} per run.`
              : "Origin TLS certificates issued through Let's Encrypt and Cloudflare DNS."}
          </p>
        </div>
        <div className="admin-certificate-actions">
          <button className="secondary" onClick={load} disabled={loading || running}>
            <RefreshCw className={loading ? "spin" : ""} size={15} /> Refresh
          </button>
          <button className="primary" onClick={runNow} disabled={loading || running}>
            {running ? <LoaderCircle className="spin" size={15} /> : <PlayCircle size={15} />}
            Run check now
          </button>
        </div>
      </div>
      {error && <div className="data-error">{error}</div>}
      {preview && (
        <section className="settings-card">
          <div className="settings-card-head">
            <div className="integration-icon access-icon">
              <ShieldCheck size={21} />
            </div>
            <div>
              <h3>Next run</h3>
              <p>
                {preview.queued.length
                  ? `Would queue: ${preview.queued.map((item) => item.hostname).join(", ")}`
                  : "No certificates are due."}
                {preview.skipped.length > 0 &&
                  ` · Skipped: ${preview.skipped
                    .map((item) => `${item.hostname} (${SKIP_REASONS[item.reason] || item.reason})`)
                    .join(", ")}`}
              </p>
            </div>
          </div>
        </section>
      )}
      <section className="settings-card admin-firewall-card">
        {loading && !state ? (
          <div className="admin-users-loading">
            <LoaderCircle className="spin" size={17} /> Loading certificates
          </div>
        ) : !state?.domains?.length ? (
          <div className="empty-card">No domains have been registered.</div>
        ) : (
          <div className="firewall-ban-list">
            {state.domains.map((domain) => {
              const days = daysLeft(domain.certificateExpiresAt);
              const warn = days !== null && days <= state.renewalDays;
              return (
                <div className="firewall-ban-row certificate-row" key={domain.domainId}>
                  <div className="firewall-ban-address">
                    <b>{domain.hostname}</b>
                    <small>
                      DNS {domain.status} · TLS {domain.proxyStatus}
                      {domain.certificateErrorCode ? ` · ${domain.certificateErrorCode}` : ""}
                    </small>
                    {domain.lastError && <small className="domain-error">{domain.lastError}</small>}
                  </div>
                  <span className={`user-state ${warn ? "blocked" : ""}`}>
                    {days === null ? "No certificate" : `${days} days left`}
                  </span>
                  <div className="firewall-ban-detail">
                    <small>Expires</small>
                    <span>{timestamp(domain.certificateExpiresAt)}</span>
                  </div>
                  <div className="firewall-ban-detail">
                    <small>Next retry</small>
                    <span>{timestamp(domain.certificateRetryAt)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
