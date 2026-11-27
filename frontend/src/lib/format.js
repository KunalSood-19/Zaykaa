/**
 * @file format.js
 * @description Monetary formatting in INR (Rupees) and human-readable timestamp conversions.
 */
export function formatPaise(paise) {
  const numeric = typeof paise === 'number' ? paise : parseInt(paise, 10);
  if (Number.isNaN(numeric) || numeric < 0) return '₹0.00';
  const rupees = (numeric / 100).toFixed(2);
  return `₹${Number(rupees).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function rupeesToPaise(rupees) {
  const numeric = typeof rupees === 'number' ? rupees : parseFloat(rupees);
  if (Number.isNaN(numeric) || numeric < 0) return 0;
  return Math.round(numeric * 100);
}

export function formatDateTime(isoString) {
  if (!isoString) return '—';
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return isoString;
  }
}

export function timeAgo(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function getStatusBadgeClass(status) {
  switch (status) {
    case 'Placed':
      return 'badge-placed';
    case 'Accepted':
      return 'badge-accepted';
    case 'Preparing':
      return 'badge-preparing';
    case 'Ready for Pickup':
      return 'badge-ready';
    case 'Picked Up':
    case 'Out for Delivery':
      return 'badge-transit';
    case 'Delivered':
      return 'badge-delivered';
    case 'Rejected':
      return 'badge-rejected';
    case 'Cancelled':
      return 'badge-cancelled';
    default:
      return 'badge-placed';
  }
}

export function statusLabel(status) {
  return status || 'Unknown';
}

export function initials(name) {
  return (name || 'G')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

// Helpers: Provides consistent currency formatting for paise values with Indian locale conventions.
