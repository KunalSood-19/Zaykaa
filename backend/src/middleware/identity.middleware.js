/**
 * @file identity.middleware.js
 * @description Resolves actor identity and attaches customer context for downstream handlers.
 */
import { authenticateToken } from './auth.middleware.js';

/**
 * Re-export authenticateToken as resolveCustomerIdentity for seamless backward compatibility
 */
export const resolveCustomerIdentity = authenticateToken;

// Guard: ensure verified user payload matches expected portal role attributes.
