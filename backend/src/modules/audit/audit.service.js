/**
 * @file audit.service.js
 * @description Records who did what, to whom, why and when.
 */
import defaultAuditRepository from './audit.repository.js';

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export class AuditService {
  /**
   * @param {import('./audit.repository.js').AuditRepository} [repository]
   */
  constructor(repository = defaultAuditRepository) {
    this.repository = repository;
  }

  /**
   * Appends an audit entry. Every admin mutation must call this.
   *
   * @param {{ actor: { id: string, name?: string, role?: string }, action: string, targetType: string, targetId: string, reason?: string, metadata?: object }} input
   * @returns {Promise<object>}
   */
  async record({ actor, action, targetType, targetId, reason, metadata }) {
    if (!actor?.id) throw httpError(401, 'UNAUTHORIZED', 'An actor is required');
    if (!action) throw httpError(400, 'VALIDATION_ERROR', 'An action is required');
    if (!targetType || !targetId) {
      throw httpError(400, 'VALIDATION_ERROR', 'A target is required');
    }

    return this.repository.append({
      actorId: actor.id,
      actorName: actor.name || '',
      actorRole: actor.role || 'admin',
      action,
      targetType,
      targetId,
      reason: reason || '',
      metadata: metadata || {},
    });
  }

  /**
   * Lists audit entries newest first with simple filters and pagination.
   *
   * @param {{ targetType?: string, targetId?: string, action?: string, page?: number|string, limit?: number|string }} [filters]
   * @returns {Promise<{ logs: Array<object>, meta: object }>}
   */
  async list({ targetType, targetId, action, page = 1, limit = 25 } = {}) {
    const rows = await this.repository.findAll((row) => {
      if (targetType && row.targetType !== targetType) return false;
      if (targetId && String(row.targetId) !== String(targetId)) return false;
      if (action && row.action !== action) return false;
      return true;
    });

    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
    const start = (parsedPage - 1) * parsedLimit;

    return {
      logs: rows.slice(start, start + parsedLimit),
      meta: {
        page: parsedPage,
        limit: parsedLimit,
        total: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / parsedLimit)),
      },
    };
  }
}

const defaultAuditService = new AuditService();
export const auditService = defaultAuditService;
export default defaultAuditService;

// Service: Central audit writer so no administrative action goes unrecorded.

// End of audit.service.js

// Service: Records structured actor, target, and action metadata for compliance tracking.
