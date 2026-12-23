/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "fs";
import path from "path";

import { app, shell } from "electron";

import { BASE_URL, clearEmailCredentials, getAccessToken, getAccountId, getInboxFolderId, getRefreshToken, saveAccountId, saveInboxFolderId } from "./helper.js";
import { serverApiRequest, zohoApiRequest } from "./zohoApi.js";

import type {
  AttachmentInfoResponse,
  AccountsResponse,
  EmailListParams,
  SearchEmailParams,
  UpdateMessageRequest,
  UploadedEmailAttachment,
} from "./types.js";


async function resolveZohoAccountId(accountId?: string): Promise<string> {
  const fromArg = accountId?.trim();
  if (fromArg) return fromArg;

  const stored = await getAccountId();
  if (stored?.trim()) return stored.trim();

  const accounts = await zohoApiRequest(`/accounts`) as AccountsResponse;
  const list = Array.isArray(accounts?.data) ? accounts.data : [];
  if (list.length === 1 && list[0]?.accountId) {
    await saveAccountId(list[0].accountId);
    return list[0].accountId;
  }

  throw new Error(
    "ZOHO_ACCOUNT_ID_MISSING: Email is connected but no Zoho accountId is stored. Open email accounts/folders or reconnect Zoho Mail.",
  );
}


export const fetchFolders = async () => {
  const data = await serverApiRequest("/folders");
  console.log("Fetched folders:", data);
  if (data?.folders?.length > 0) {
    const inboxFolder = data.folders.find(
      (f: any) => f.folderName?.toLowerCase() === "inbox" || f.folderType?.toLowerCase() === "inbox"
    );
    if (inboxFolder) {
      saveInboxFolderId(inboxFolder.folderId);
    }
  }
  return data;
};


export const fetchEmails = async (
  accountId?: string,
  params?: EmailListParams
) => {
  // use provided accountId or fetch from electron-store
  const resolvedAccountId = await resolveZohoAccountId(accountId);

  // use provided params or empty object (typed so TS knows possible properties)
  const resolvedParams: Partial<EmailListParams> = params || {};

  // build query string from params
  const query = new URLSearchParams();
  Object.entries(resolvedParams).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      query.append(key, String(value));
    }
  });

  // call Zoho messages view endpoint directly
  const url = `/accounts/${resolvedAccountId}/messages/view?${query.toString()}`;
  const resp = await zohoApiRequest(url);

  // ensure accountId is added to each email
  if (resp && resp.data && Array.isArray(resp.data)) {
    resp.data = resp.data.map((e: any) => ({ ...e, accountId: resolvedAccountId }));

  }

  return resp;
};

export interface EmailWithAttachments {
  /** The raw email content from Zoho */
  emailContent: unknown;
  /** Uploaded attachment information */
  attachments: {
    files: UploadedEmailAttachment[];
    uploadErrors: { file: string; error: string }[];
  } | null;
}

type DownloadAttachmentResult = {
  status: string;
  files?: string[];
  path?: string;
  uploadedFiles?: UploadedEmailAttachment[];
  uploadErrors?: { file: string; error: string }[];
};

export const fetchEmailDetails = async (messageId: string, accountId?: string, folderId?: string) => {
  // resolve accountId from parameter or electron-store
  const resolvedAccountId = await resolveZohoAccountId(accountId);

  // resolve folderId from parameter or electron-store (inbox)
  const resolvedFolderId = folderId || (await getInboxFolderId());
  if (!resolvedFolderId) {
    throw new Error("No folder ID provided and none found in electron-store");
  }

  if (!messageId) {
    throw new Error("Message ID is required");
  }

  // Fetch email metadata to check for attachments
  const fetchEmailDetailsUrl = `/accounts/${resolvedAccountId}/folders/${resolvedFolderId}/messages/${messageId}/details`;
  return await zohoApiRequest(fetchEmailDetailsUrl);
};

export const fetchEmailById = async (messageId: string, accountId?: string, folderId?: string): Promise<EmailWithAttachments> => {
  // resolve accountId from parameter or electron-store
  const resolvedAccountId = await resolveZohoAccountId(accountId);

  // resolve folderId from parameter or electron-store (inbox)
  const resolvedFolderId = folderId || (await getInboxFolderId());
  if (!resolvedFolderId) {
    throw new Error("No folder ID provided and none found in electron-store");
  }

  if (!messageId) {
    throw new Error("Message ID is required");
  }

  // STEP 1: Fetch email metadata to check for attachments
  const emailMetadata = await fetchEmailDetails(messageId, resolvedAccountId, resolvedFolderId);
  
  // Extract hasAttachment from the data object
  const hasAttachments = emailMetadata?.data?.hasAttachment === "1" || 
                        emailMetadata?.data?.hasInline === "true";

  // STEP 2: Fetch the email content
  const fetchEmailIdUrl = `/accounts/${resolvedAccountId}/folders/${resolvedFolderId}/messages/${messageId}/content`;
  const emailContent = await zohoApiRequest(fetchEmailIdUrl);

  // STEP 3: Download attachments if present
  let attachmentsResult = null;
  
  if (hasAttachments) {
    try {
      // Download attachments - this will also convert PDFs to markdown
      const attachmentResult = await downloadEmailAttachment(
        resolvedFolderId,
        messageId,
        resolvedAccountId
      ) as DownloadAttachmentResult;
      
      attachmentsResult = {
        files: attachmentResult.uploadedFiles ?? [],
        uploadErrors: attachmentResult.uploadErrors ?? [],
      };
    } catch (attachError) {
      console.error("Failed to download attachments:", attachError);
      // Continue without attachments - don't fail the whole request
    }
  }

  return {
    emailContent,
    attachments: attachmentsResult,
  };
}

export const connectEmail = async () => {
  // Cowork uses the Zoho email OAuth service to generate the Zoho auth URL.
  // Do not route this through the Vera Cowork API; the local callback handler
  // expects the Zoho service flow (`${BASE_URL}/connect` -> local /callback).
  const response = await fetch(`${BASE_URL}/connect`);
  if (!response.ok) {
    throw new Error("Failed to get auth URL");
  }

  const data = await response.json();
  await shell.openExternal(data.auth_url);
};

export const checkAlreadyConnected = async () => {
  const accessToken = await getAccessToken();
  return !!accessToken;
};

const revokeTokenBestEffort = async (token?: string | null) => {
  if (!token) return;

  const encodedToken = encodeURIComponent(token);

  try {
    await fetch(`https://accounts.zoho.com/oauth/v2/token/revoke?token=${encodedToken}`, { method: "POST" });
  } catch {
    // best-effort only
  }
};

export const disconnectEmail = async () => {
  // Revoke first, then remove local credentials
  const [accessToken, refreshToken] = await Promise.all([
    getAccessToken(),
    getRefreshToken(),
  ]);

  await Promise.all([
    revokeTokenBestEffort(refreshToken),
    revokeTokenBestEffort(accessToken),
  ]);

  await clearEmailCredentials();
  return { success: true };
};


export const downloadEmailAttachment = async (folderId?: string, messageId?: string, accountId?: string, agentId?: string) => {
  // resolve accountId
  const resolvedAccountId = await resolveZohoAccountId(accountId);

  // resolve folderId
  const resolvedFolderId = folderId || (await getInboxFolderId());
  if (!resolvedFolderId) {
    throw new Error("No folder ID provided and none found in electron-store");
  }

  if (!messageId) {
    throw new Error("Message ID is required");
  }

  const downloadDir = path.join(app.getPath('downloads'), 'ZohoAttachments', `${resolvedAccountId}_${resolvedFolderId}_${messageId}`);

  if (!fs.existsSync(downloadDir)) {
    fs.mkdirSync(downloadDir, { recursive: true });
  }

  const downloadedFiles: string[] = [];
  const downloadedFilePaths: string[] = [];
  const uploadedFiles: UploadedEmailAttachment[] = [];
  const uploadErrors: { file: string; error: string }[] = [];

  try {
    // STEP 1: Fetch attachment metadata using common Zoho API helper
    const infoUrl = `/accounts/${resolvedAccountId}/folders/${resolvedFolderId}/messages/${messageId}/attachmentinfo`;
    const infoData = await zohoApiRequest(infoUrl) as AttachmentInfoResponse;

    console.log("Attachment Info:", infoData); // Debug log
    if (!infoData.data || infoData.data.attachments.length === 0) {
      return {
        status: "success" as const,
        files: downloadedFiles,
        path: downloadDir,
        uploadedFiles,
        uploadErrors,
        message: "No attachments found.",
      };
    }

    // STEP 2: Download each attachment using direct fetch + Streams
    // (can't use zohoApiRequest here because we need the binary body stream)
    const accessToken = await getAccessToken();

    for (const attach of infoData.data.attachments) {
      const downloadUrl = `https://mail.zoho.com/api/accounts/${resolvedAccountId}/folders/${resolvedFolderId}/messages/${messageId}/attachments/${attach.attachmentId}`;
      const filePath = path.join(downloadDir, attach.attachmentName);

      const fileRes = await fetch(downloadUrl, {
        headers: {
          Authorization: `Zoho-oauthtoken ${accessToken}`,
        },
      });
      if (!fileRes.ok || !fileRes.body) throw new Error(`Failed to download ${attach.attachmentName}`);

      // Stream to file
      const reader = fileRes.body.getReader();
      const writer = fs.createWriteStream(filePath);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        writer.write(Buffer.from(value));
      }
      writer.end();
      downloadedFiles.push(attach.attachmentName);
      downloadedFilePaths.push(filePath);
    }

    return {
      status: "success" as const,
      files: downloadedFiles,
      path: uploadedFiles.map(f => f.url).join(", ") || downloadDir,
      uploadedFiles,
      uploadErrors,
    };
  } catch (error) {
    console.error("Zoho Download Error:", error);
    throw error;
  }
};

export const uploadEmailAttachmentToAgent = async (
  folderId?: string,
  messageId?: string,
  accountId?: string,
  agentId?: string
) => {
  const resolvedAgentId = agentId || process.env.LETTA_AGENT_ID;
  if (!resolvedAgentId) {
    throw new Error("No Letta agent ID provided and LETTA_AGENT_ID is not configured");
  }

  return await downloadEmailAttachment(folderId, messageId, accountId, resolvedAgentId);
};

// fetch all accounts for the current Zoho access token
export const fetchAccounts = async (): Promise<AccountsResponse> => {
  const accounts = await zohoApiRequest(`/accounts`);
  console.log("Fetched accounts:", accounts);
  if (accounts?.data.length > 0) {
    saveAccountId(accounts.data[0].accountId);
  }
  return accounts
};

/**
 * mark one or more messages read/unread using Zoho API
 */
export const updateMessages = async (
  accountId?: string,
  body?: UpdateMessageRequest
) => {
  // resolve accountId
  const resolvedAccountId = await resolveZohoAccountId(accountId);

  if (!body) {
    throw new Error("Request body is required");
  }

  const url = `/accounts/${resolvedAccountId}/updatemessage`;
  return await zohoApiRequest(url, {
    method: "PUT",
    body: JSON.stringify(body),
  });
};

/**
 * Search emails using Zoho search API
 */
export const searchEmails = async (
  accountId?: string,
  params?: SearchEmailParams
) => {
  // resolve accountId
  const resolvedAccountId = await resolveZohoAccountId(accountId);

  const resolvedParams: SearchEmailParams = params || { searchKey: "" };
  const query = new URLSearchParams();
  if (resolvedParams.searchKey) query.append("searchKey", resolvedParams.searchKey);
  if (resolvedParams.receivedTime !== undefined) query.append("receivedTime", String(resolvedParams.receivedTime));
  if (resolvedParams.start !== undefined) query.append("start", String(resolvedParams.start));
  if (resolvedParams.limit !== undefined) query.append("limit", String(resolvedParams.limit));
  if (resolvedParams.includeto !== undefined) query.append("includeto", String(resolvedParams.includeto));

  const url = `/accounts/${resolvedAccountId}/messages/search?${query.toString()}`;
  const resp = await zohoApiRequest(url);

  if (resp && resp.data && Array.isArray(resp.data)) {
    resp.data = resp.data.map((e: any) => ({ ...e, accountId: resolvedAccountId }));
  }

  return resp;
};

