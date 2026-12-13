import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { showToast } from '../../../lib/toast.js';
import {
  SUSPENSION_STATUS_LABELS,
  formatWhen,
  subjectLabel,
} from '../adminHelpers.js';

const STATUS_FILTERS = ['all', 'active', 'lifted', 'expired'];

export default function AdminSuspensionsPage() {
  const [suspensions, setSuspensions] = useState([]);
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getAdminSuspensions({
        status: status === 'all' ? undefined : status,
        limit: 100,
      });
      setSuspensions(response.data || []);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load suspensions.');
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  const lift = async (suspension) => {
    const reason = window.prompt('Reason for lifting this suspension:');
    if (!reason || reason.trim().length < 5) return;
    try {
      await api.liftAdminSuspension(suspension.id, reason.trim());
      showToast('Suspension lifted and audited.', 'success');
      load();
    } catch (err) {
      showToast(err.message || 'Could not lift the suspension.', 'error');
    }
  };

  return (
    <main className="page-view active admin-page">
      <section className="admin-page-head">
        <div>
          <h2>Suspension Register</h2>
          <p>
            Every suspension carries a reason, duration, issuing admin, an evidence
            snapshot and a permanent history.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </section>

      <section className="admin-toolbar">
        <div className="admin-filter-group">
          {STATUS_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              className={`admin-filter ${status === value ? 'active' : ''}`}
              onClick={() => setStatus(value)}
            >
              {value === 'all' ? 'All' : SUSPENSION_STATUS_LABELS[value]}
            </button>
          ))}
        </div>
      </section>

      {error && <div className="error-banner" role="alert">{error}</div>}

      {!loading && suspensions.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🕊️</div>
          <h3 className="empty-state-title">No suspensions in this view</h3>
          <p className="empty-state-desc">Accounts are only suspended after admin review.</p>
        </div>
      ) : (
        <div className="admin-suspension-list">
          {suspensions.map((suspension) => (
            <article key={suspension.id} className={`admin-suspension-card status-${suspension.status}`}>
              <div className="admin-suspension-head">
                <div>
                  <span className="admin-chip">{subjectLabel(suspension.subjectType)}</span>
                  <h3>{suspension.subjectName}</h3>
                  <p className="admin-muted">
                    {suspension.reason}
                  </p>
                </div>
                <span className={`admin-chip status-${suspension.status}`}>
                  {SUSPENSION_STATUS_LABELS[suspension.status]}
                </span>
              </div>

              <dl className="admin-suspension-facts">
                <div><dt>Duration</dt><dd>{suspension.durationDays} days</dd></div>
                <div><dt>Started</dt><dd>{formatWhen(suspension.startsAt)}</dd></div>
                <div><dt>Ends</dt><dd>{formatWhen(suspension.endsAt)}</dd></div>
                <div><dt>Issued by</dt><dd>{suspension.createdByName || 'admin'}</dd></div>
                {suspension.liftedAt && (
                  <div><dt>Lifted</dt><dd>{formatWhen(suspension.liftedAt)}</dd></div>
                )}
                {suspension.appeal && (
                  <div>
                    <dt>Appeal</dt>
                    <dd className="admin-capitalize">{suspension.appeal.status}</dd>
                  </div>
                )}
              </dl>

              {suspension.notes && (
                <p className="admin-suspension-notes">
                  <strong>Internal notes:</strong> {suspension.notes}
                </p>
              )}

              {suspension.status === 'active' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => lift(suspension)}
                >
                  Lift suspension
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

// Page: Register of every suspension with its reason, duration and issuer.

// Component View: Tracks suspended accounts and provides lift/reinstate controls.
