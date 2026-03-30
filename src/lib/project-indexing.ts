import "server-only";

import type { Prisma } from "@prisma/client";
import type { ImportedProjectObject } from "@/lib/projects/contracts";

function normalizeToken(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[^\x00-\x7F]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function flattenProperties(
  value: unknown,
  pathSegments: string[] = [],
  entries: Array<{ key: string; value: string }> = [],
) {
  if (value === null || value === undefined) {
    return entries;
  }

  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      flattenProperties(entry, [...pathSegments, String(index)], entries);
    });

    return entries;
  }

  if (typeof value === "object") {
    for (const [key, nestedValue] of Object.entries(value)) {
      flattenProperties(nestedValue, [...pathSegments, key], entries);
    }

    return entries;
  }

  entries.push({
    key: pathSegments.join("."),
    value: String(value),
  });

  return entries;
}

export function createPropertyFilterToken(
  propertyKey: string,
  propertyValue?: string,
) {
  const normalizedKey = normalizeToken(propertyKey);

  if (!normalizedKey) {
    return "";
  }

  const normalizedValue = normalizeToken(propertyValue);
  return normalizedValue
    ? `${normalizedKey}:${normalizedValue}`
    : `${normalizedKey}:`;
}

export function chunkRecords<T>(items: T[], size: number) {
  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

export function createProjectObjectRecord(
  projectId: string,
  importJobId: string,
  object: ImportedProjectObject,
): Prisma.ProjectObjectCreateManyInput {
  const jsonProperties = (object.properties ?? {}) as Prisma.InputJsonValue;
  const flatProperties = flattenProperties(object.properties ?? {});
  const propertyIndex = flatProperties
    .map(({ key, value }) => {
      const normalizedKey = normalizeToken(key);
      const normalizedValue = normalizeToken(value);

      if (!normalizedKey || !normalizedValue) {
        return "";
      }

      return `${normalizedKey}:${normalizedValue}`;
    })
    .filter(Boolean)
    .join(" | ");

  const searchText = [
    object.objectId,
    object.name,
    object.type,
    object.storeyName,
    ...flatProperties.map(({ value }) => value),
  ]
    .map(normalizeToken)
    .filter(Boolean)
    .join(" ");

  return {
    projectId,
    projectFileId: object.projectFileId.trim(),
    importJobId,
    objectId: object.objectId.trim(),
    parentObjectId: object.parentObjectId?.trim() || null,
    originalSystemId: object.originalSystemId?.trim() || null,
    name: object.name?.trim() || null,
    type: object.type?.trim() || null,
    storeyName: object.storeyName?.trim() || null,
    storeyObjectId: object.storeyObjectId?.trim() || null,
    properties: jsonProperties,
    propertyIndex: propertyIndex || null,
    searchText,
  };
}

export function normalizeSearchQuery(query: string) {
  return normalizeToken(query);
}
