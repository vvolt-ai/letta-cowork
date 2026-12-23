import type { ExpressHandler, AgentCapabilitiesResponse } from "./types.js";
import { SERVER_CONFIG } from "./config.js";

export const agentCapabilitiesHandler: ExpressHandler = (_req, res) => {
  const response: AgentCapabilitiesResponse = {
    name: "Cowork Desktop Local API",
    version: "1.0.0",
    baseUrl: SERVER_CONFIG.baseUrl,
    description: "No local mailbox API. Use Vera MCP tools with an authorized Zoho email channel for live email access. Email is draft-only.",
    endpoints: [
      {
        name: "lettaConversation",
        method: "GET",
        path: "/letta/conversation/:conversationId",
        description: "Get conversation details from Letta API.",
        queryParams: [
          { name: "agentId", type: "string", required: false, description: "Agent ID to fetch messages from" },
          { name: "limit", type: "number", required: false, description: "Max messages to return (default: 50)" },
        ],
        examples: [
          "GET /letta/conversation/conv-abc123",
          "GET /letta/conversation/conv-abc123?agentId=agent-xyz&limit=100"
        ]
      },
      {
        name: "lettaConversationMessages",
        method: "GET",
        path: "/letta/conversation/:conversationId/messages",
        description: "Get messages from a Letta conversation.",
        queryParams: [
          { name: "agentId", type: "string", required: true, description: "Agent ID to fetch messages from" },
          { name: "limit", type: "number", required: false, description: "Max messages to return (default: 50)" },
          { name: "order", type: "string", required: false, description: "asc or desc (default: asc)" }
        ],
        examples: [
          "GET /letta/conversation/conv-abc123/messages?agentId=agent-xyz",
          "GET /letta/conversation/conv-abc123/messages?agentId=agent-xyz&limit=100&order=desc"
        ]
      },
      {
        name: "lettaAgent",
        method: "GET",
        path: "/letta/agent/:agentId",
        description: "Get agent details from Letta API.",
        examples: ["GET /letta/agent/agent-xyz123"]
      },
      {
        name: "neo4jRunQuery",
        method: "POST",
        path: "/neo4j/runQuery",
        description: "Proxy a Neo4j query to Vera Cowork server. Message-node isolation is enforced by backend when applicable.",
      },
      {
        name: "neo4jRunReadQuery",
        method: "POST",
        path: "/neo4j/runReadQuery",
        description: "Preferred Neo4j endpoint for read-only graph queries.",
      },
      {
        name: "neo4jExplain",
        method: "POST",
        path: "/neo4j/explain",
        description: "Explain how a Neo4j query will be modified by backend safety rules such as Message isolation.",
      },
    ],
  };
  res.json(response);
};
