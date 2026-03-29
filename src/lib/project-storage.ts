import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { getServerEnv } from "@/lib/server-env";

export type StoredUpload = {
  id: string;
  fileName: string;
  mediaType: string;
  size: number;
  sortOrder: number;
  checksum: string;
  storageKey: string;
};

type UploadInput = {
  fileName: string;
  mediaType: string;
  bytes: Buffer;
  size: number;
  sortOrder: number;
};

function normalizeForSlug(value: string) {
  return value
    .normalize("NFD")
    .replace(/[^\x00-\x7F]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function sanitizeFileName(fileName: string) {
  return fileName.replace(/[^a-zA-Z0-9._-]+/g, "-");
}

export function inferProjectName(fileNames: string[]) {
  const visibleNames = fileNames.map((fileName) => fileName.replace(/\.xkt$/i, ""));

  if (visibleNames.length === 1) {
    return visibleNames[0] || "Projet XKT";
  }

  const firstName = visibleNames[0] || "Projet";
  return `${firstName} +${visibleNames.length - 1}`;
}

export function buildProjectSlug(projectName: string) {
  const base = normalizeForSlug(projectName) || "projet-xkt";
  return `${base}-${randomUUID().slice(0, 8)}`;
}

export function getStoredFileUrl(projectId: string, fileId: string) {
  return `/api/projects/${projectId}/files/${fileId}`;
}

export async function storeProjectFiles(projectId: string, uploads: UploadInput[]) {
  const { XKT_STORAGE_ROOT } = getServerEnv();
  const projectDirectory = path.join(XKT_STORAGE_ROOT, projectId);
  await mkdir(projectDirectory, { recursive: true });

  const storedUploads: StoredUpload[] = [];

  for (const upload of uploads) {
    const id = randomUUID();
    const checksum = createHash("sha256").update(upload.bytes).digest("hex");
    const safeFileName = sanitizeFileName(upload.fileName);
    const storedFileName = `${String(upload.sortOrder).padStart(2, "0")}-${id}-${safeFileName}`;
    const storageKey = path.join(projectId, storedFileName);
    const absolutePath = path.join(XKT_STORAGE_ROOT, storageKey);

    await writeFile(absolutePath, upload.bytes);

    storedUploads.push({
      id,
      fileName: upload.fileName,
      mediaType: upload.mediaType || "application/octet-stream",
      size: upload.size,
      sortOrder: upload.sortOrder,
      checksum,
      storageKey,
    });
  }

  return storedUploads;
}

export async function removeProjectFiles(projectId: string) {
  const { XKT_STORAGE_ROOT } = getServerEnv();
  await rm(path.join(XKT_STORAGE_ROOT, projectId), {
    recursive: true,
    force: true,
  });
}

export async function readStoredProjectFile(storageKey: string) {
  const { XKT_STORAGE_ROOT } = getServerEnv();
  return readFile(path.join(XKT_STORAGE_ROOT, storageKey));
}