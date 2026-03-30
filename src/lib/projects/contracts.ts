import { z } from "zod";

export type ProjectImportStatus = "UPLOADED" | "INDEXING" | "READY" | "FAILED";

export type ProjectSummary = {
  id: string;
  name: string;
  slug: string;
  fileCount: number;
  totalSize: number;
  objectCount: number;
  latestImportStatus: ProjectImportStatus;
  latestImportMessage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProjectFileSummary = {
  id: string;
  fileName: string;
  size: number;
  mediaType: string;
  checksum: string;
  sortOrder: number;
  objectCount: number;
  url: string;
};

export type ProjectDetail = ProjectSummary & {
  files: ProjectFileSummary[];
};

export type ProjectFacetsResponse = {
  totalObjects: number;
  storeys: string[];
  types: string[];
};

export type ProjectObjectListItem = {
  objectId: string;
  name: string | null;
  type: string | null;
  storeyName: string | null;
  projectFileId: string | null;
  fileName: string | null;
};

export type ProjectObjectsResponse = {
  total: number;
  matchedObjectIds: string[];
  items: ProjectObjectListItem[];
};

export const importedProjectObjectSchema = z.object({
  projectFileId: z.string().min(1),
  objectId: z.string().min(1),
  parentObjectId: z.string().min(1).nullable().optional(),
  originalSystemId: z.string().min(1).nullable().optional(),
  name: z.string().min(1).nullable().optional(),
  type: z.string().min(1).nullable().optional(),
  storeyName: z.string().min(1).nullable().optional(),
  storeyObjectId: z.string().min(1).nullable().optional(),
  properties: z.record(z.string(), z.unknown()).optional().default({}),
});

export const projectIndexPayloadSchema = z.object({
  objects: z.array(importedProjectObjectSchema),
  message: z.string().optional(),
});

export type ImportedProjectObject = z.infer<typeof importedProjectObjectSchema>;
export type ProjectIndexPayload = z.infer<typeof projectIndexPayloadSchema>;
