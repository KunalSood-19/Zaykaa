import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { showToast } from '../../../lib/toast.js';
import {
  COMPLAINT_STATUS_LABELS,
  SEVERITY_LABELS,
  formatWhen,
  subjectLabel,
} from '../adminHelpers.js';

const STATUS_FILTERS = ['all', 'open', 'investigating', 'resolved', 'rejected'];

function ComplaintModal({ complaint, onClose, onResolved }) {
  const [status, setStatus] = useState(complaint.status);
  const [resolution, setResolution] = useState(complaint.resolution || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const closed = complaint.status === 'resolved' || complaint.status === 'rejected';

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (['resolved', 'rejected'].includes(status) && resolution.trim().length < 5) {
      setError('A resolution note of at least 5 characters is required to close a complaint.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await api.updateAdminComplaint(complaint.id, {
        status,
        resolution: resolution.trim(),
      });
      showToast('Complaint updated and audited.', 'success');
      onResolved(response.data);
    } catch (err) {
      setError(err.message || 'Could not update the complaint.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop active" role="dialog" aria-modal="true">
      <div className="modal-card admin-modal-card">
        <div className="modal-header">
          <div>
            <h3 className="modal-title">Complaint {complaint.id}</h3>
            <p className="admin-muted">
              {subjectLabel(complaint.subjectType)} · {complaint.subjectName} ·{' '}
              {formatWhen(complaint.createdAt)}
            </p>
          </div>
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          <div className="admin-complaint-summary">
            <span className={`admin-chip severity-${complaint.severity}`}>
              {SEVERITY_LABELS[complaint.severity] || complaint.severity}
            </span>
            <span className="admin-chip">{complaint.category.replaceAll('-', ' ')}</span>
            <span className="admin-chip">
              {COMPLAINT_STATUS_LABELS[complaint.status] || complaint.status}
            </span>
            {complaint.verifiedOrder && <span className="admin-chip ok">Verified order</span>}
          </div>
          <p className="admin-complaint-body">{complaint.description}</p>

          <h4 className="admin-subhead">History</h4>
          <ul className="admin-timeline compact">
            {(complaint.history || []).map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                <span className="admin-timeline-dot" aria-hidden="true" />
                <div>
                  <strong>{entry.action.replaceAll('_', ' ')}</strong>
                  <p>
                    {entry.actorName || entry.actorId}
                    {entry.note ? ` — ${entry.note}` : ''}
                  </p>
                  <span className="admin-timeline-when">{formatWhen(entry.at)}</span>
                </div>
              </li>
            ))}
          </ul>

          {closed ? (
            <div className="admin-closed-note">
              This complaint is closed and cannot be changed. Resolution:{' '}
              <strong>{complaint.resolution}</strong>
            </div>
          ) : (
            <form onSubmit={submit} className="admin-resolution-form">
              <div className="form-group">
                <label className="form-label" htmlFor="complaint-status">
                  Decision
                </label>
                <select
                  id="complaint-status"
                  className="form-select"
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                >
                  <option value="investigating">Investigating</option>
                  <option value="resolved">Resolved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="complaint-resolution">
                  Resolution note
                </label>
                <textarea
                  id="complaint-resolution"
                  className="form-textarea"
                  rows={3}
                  placeholder="What was verified and what action was taken?"
                  value={resolution}
                  onChange={(event) => setResolution(event.target.value)}
                />
              </div>
              {error && <div className="error-banner" role="alert">{error}</div>}
              <div className="admin-form-actions">
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Saving…' : 'Save decision'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminComplaintsPage() {
  const [complaints, setComplaints] = useState([]);
  const [meta, setMeta] = useState(null);
  const [status, setStatus] = useState('all');
  const [subjectType, setSubjectType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [active, setActive] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getAdminComplaints({
        status: status === 'all' ? undefined : status,
        subjectType: subjectType || undefined,
        limit: 50,
      });
      setComplaints(response.data || []);
      setMeta(response.meta || null);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load complaints.');
    } finally {
      setLoading(false);
    }
  }, [status, subjectType]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <main className="page-view active admin-page">
      <section className="admin-page-head">
        <div>
          <h2>Complaint Queue</h2>
          <p>
            Complaints are tied to real orders. Closing one requires a written resolution
            and is written to the audit log.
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
              {value === 'all' ? 'All' : COMPLAINT_STATUS_LABELS[value]}
            </button>
          ))}
        </div>
        <select
          className="form-select admin-inline-select"
          aria-label="Filter by subject"
          value={subjectType}
          onChange={(event) => setSubjectType(event.target.value)}
        >
          <option value="">All subjects</option>
          <option value="restaurant">Restaurants</option>
          <option value="delivery">Delivery partners</option>
          <option value="customer">Customers</option>
        </select>
      </section>

      {error && <div className="error-banner" role="alert">{error}</div>}

      {!loading && complaints.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">✅</div>
          <h3 className="empty-state-title">No complaints match this filter</h3>
          <p className="empty-state-desc">The queue is clear for the selected view.</p>
        </div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Filed</th>
                <th>Subject</th>
                <th>Category</th>
                <th>Severity</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {complaints.map((complaint) => (
                <tr key={complaint.id}>
                  <td>{formatWhen(complaint.createdAt)}</td>
                  <td>
                    <strong>{complaint.subjectName}</strong>
                    <span className="admin-cell-sub">
                      {subjectLabel(complaint.subjectType)} · by {complaint.complainantName}
                    </span>
                  </td>
                  <td className="admin-capitalize">{complaint.category.replaceAll('-', ' ')}</td>
                  <td>
                    <span className={`admin-chip severity-${complaint.severity}`}>
                      {SEVERITY_LABELS[complaint.severity]}
                    </span>
                  </td>
                  <td>
                    <span className={`admin-chip status-${complaint.status}`}>
                      {COMPLAINT_STATUS_LABELS[complaint.status]}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setActive(complaint)}
                    >
                      Review
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {meta && meta.total > complaints.length && (
        <p className="admin-muted">
          Showing {complaints.length} of {meta.total} complaints.
        </p>
      )}

      {active && (
        <ComplaintModal
          complaint={active}
          onClose={() => setActive(null)}
          onResolved={() => {
            setActive(null);
            load();
          }}
        />
      )}
    </main>
  );
}

// Page: Complaint queue with audited resolution decisions.

// Component View: Enables admins to inspect, filter, and resolve user complaints.
