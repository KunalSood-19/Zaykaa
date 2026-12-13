import { formatDateTime, timeAgo } from '../../lib/format.js';

export const SUBJECT_LABELS = {
  customer: 'Customer',
  restaurant: 'Restaurant',
  delivery: 'Delivery partner',
};

export const COMPLAINT_STATUS_LABELS = {
  open: 'Open',
  investigating: 'Investigating',
  resolved: 'Resolved',
  rejected: 'Rejected',
};

export const SEVERITY_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

export const SUSPENSION_STATUS_LABELS = {
  active: 'Active',
  lifted: 'Lifted',
  expired: 'Expired',
};

export const APPEAL_STATUS_LABELS = {
  pending: 'Pending review',
  upheld: 'Upheld',
  overturned: 'Overturned',
};

export function subjectLabel(value) {
  return SUBJECT_LABELS[value] || value || 'Account';
}

export function riskTone(level) {
  if (level === 'high') return 'danger';
  if (level === 'medium') return 'warn';
  return 'calm';
}

export function formatWhen(iso) {
  if (!iso) return '—';
  return `${timeAgo(iso)} · ${formatDateTime(iso)}`;
}

export function summariseCategories(byCategory) {
  if (!byCategory || typeof byCategory !== 'object') return [];
  return Object.entries(byCategory).map(([category, count]) => ({
    category: category.replaceAll('-', ' '),
    count,
  }));
}

export function formatPaiseAsRupees(paise) {
  const value = Number(paise) || 0;
  return `₹${(value / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

// Helpers: Shared labels and formatting for the admin trust console.

// End of adminHelpers.js

// Helpers: Shared status label mappings and table formatting utilities for admin views.
