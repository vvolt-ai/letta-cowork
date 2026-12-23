/**
 * Express Server Types
 * Type definitions for the local OAuth server request/response handlers
 */

import { type Request, type Response } from "express";

/**
 * Express request handler function type
 */
export type ExpressHandler = (req: Request, res: Response) => void | Promise<void>;

/**
 * API endpoint metadata for agent capabilities documentation
 */
export interface ApiEndpoint {
  name: string;
  method: string;
  path: string;
  description: string;
  queryParams?: Array<{
    name: string;
    type: string;
    required: boolean;
    description?: string;
  }>;
  example?: string;
  examples?: string[];
}

/**
 * Agent capabilities response structure
 */
export interface AgentCapabilitiesResponse {
  name: string;
  version: string;
  baseUrl: string;
  description: string;
  endpoints: ApiEndpoint[];
}

/**
 * OAuth callback query parameters
 */
export interface OAuthCallbackQuery {
  code?: string;
}

/**
 * OAuth token response from Zoho
 */
export interface OAuthTokenResponse {
  access_token: string;
  refresh_token: string;
}

/**
 * Letta conversation query parameters
 */
export interface LettaConversationQuery {
  agentId?: string;
  limit?: number;
}

/**
 * Letta conversation messages query parameters
 */
export interface LettaMessagesQuery {
  agentId?: string;
  limit?: number;
  order?: string;
}

export interface Neo4jQueryBody {
  query?: string;
  params?: Record<string, unknown>;
  loginUserId?: string;
}

// ============================================
// Odoo proxy body types
// ============================================

export interface OdooSearchBody {
  model: string;
  domain?: unknown[];
  fields?: string[];
  limit?: number;
  offset?: number;
  order?: string;
}

export interface OdooCountBody {
  model: string;
  domain?: unknown[];
}

export interface OdooReadBody {
  model: string;
  ids: number[];
  fields?: string[];
}

export interface OdooFieldsBody {
  model: string;
  attributes?: string[];
}

export interface OdooRunToolBody {
  toolName: string;
  args?: Record<string, unknown>;
}
