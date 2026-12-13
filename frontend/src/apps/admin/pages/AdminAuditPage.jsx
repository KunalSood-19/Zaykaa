import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { formatWhen } from '../adminHelpers.js';

const ACTION_OPTIONS = [
  { value: '', label: 'All actions' },
  { value: 'suspension.created', label: 'Suspension created' },
  { value: 'suspension.lifted', label: 'Suspension lifted' },
  { value: 'appeal.submitted', label: 'Appeal submitted' },
  { value: 'appeal.upheld', label: 'Appeal upheld' },
  { value: 'appeal.overturned', label: 'Appeal overturned' },
  { value: 'complaint.status_changed', label: 'Complaint resolved' },
  { value: 'admin.provisioned', label: 'Admin provisioned' },
];

export default function AdminAuditPage() {
  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState(null);
  const [action, setAction] = useState('');
  const [targetId, setTargetId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getAdminAuditLogs({
        action: action || undefined,
        targetId: targetId || undefined,
        limit: 100,
      });
      setLogs(response.data || []);
      setMeta(response.meta || null);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load the audit history.');
    } finally {
      setLoading(false);
    }
  }, [action, targetId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <main className="page-view active admin-page">
      <section className="admin-page-head">
        <div>
          <h2>Audit History</h2>
          <p>
            Append-only record of every moderation action: who acted, on what, why, and
            when. Nothing here can be edited or deleted.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </section>

      <section className="admin-toolbar">
        <select
          className="form-select admin-inline-select"
          aria-label="Filter by action"
          value={action}
          onChange={(event) => setAction(event.target.value)}
        >
          {ACTION_OPTIONS.map((option) => (
            <option key={option.value || 'all'} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="form-input admin-inline-search"
          placeholder="Filter by target id"
          value={targetId}
          onChange={(event) => setTargetId(event.target.value)}
        />
      </section>

      {error && <div className="error-banner" role="alert">{error}</div>}

      {!loading && logs.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🧾</div>
          <h3 className="empty-state-title">No audit entries match</h3>
          <p className="empty-state-desc">Try a different action or target id.</p>
        </div>
      ) : (
        <ol className="admin-audit-list">
          {logs.map((entry) => (
            <li key={entry.id} className="admin-audit-entry">
              <div className="admin-audit-marker" aria-hidden="true" />
              <div className="admin-audit-body">
                <div className="admin-audit-top">
                  <strong>{entry.action.replaceAll('.', ' · ')}</strong>
                  <span className="admin-timeline-when">{formatWhen(entry.createdAt)}</span>
                </div>
                <p>
                  <strong>{entry.actorName || entry.actorId}</strong>{' '}
                  <span className="admin-muted">({entry.actorRole || 'admin'})</span> →{' '}
                  {entry.targetType} <code>{entry.targetId}</code>
                </p>
                {entry.reason && <p className="admin-audit-reason">{entry.reason}</p>}
                {entry.metadata && Object.keys(entry.metadata).length > 0 && (
                  <details className="admin-audit-meta">
                    <summary>Metadata</summary>
                    <pre>{JSON.stringify(entry.metadata, null, 2)}</pre>
                  </details>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {meta && (
        <p className="admin-muted">
          Showing {logs.length} of {meta.total} audit entries.
        </p>
      )}
    </main>
  );
}

// Page: Immutable audit trail of every administrative action.

// Component View: Chronological table of recorded administrative actions and timestamps.
