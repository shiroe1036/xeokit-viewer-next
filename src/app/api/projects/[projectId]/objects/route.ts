import type { ProjectObjectListItem } from "@/lib/projects/contracts";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createPropertyFilterToken,
  normalizeSearchQuery,
} from "@/lib/project-indexing";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await context.params;
  const { searchParams } = new URL(request.url);
  const query = normalizeSearchQuery(searchParams.get("q") ?? "");
  const type = searchParams.get("type")?.trim() || "";
  const storey = searchParams.get("storey")?.trim() || "";
  const projectFileId = searchParams.get("fileId")?.trim() || "";
  const propertyKey = searchParams.get("propertyKey")?.trim() || "";
  const propertyValue = searchParams.get("propertyValue")?.trim() || "";
  const take = Math.min(Number(searchParams.get("take") ?? "200") || 200, 1000);
  const propertyToken = createPropertyFilterToken(propertyKey, propertyValue);

  const where = {
    projectId,
    ...(projectFileId ? { projectFileId } : {}),
    ...(query ? { searchText: { contains: query } } : {}),
    ...(type ? { type } : {}),
    ...(storey ? { storeyName: storey } : {}),
    ...(propertyToken ? { propertyIndex: { contains: propertyToken } } : {}),
  };

  const [objects, total] = await Promise.all([
    prisma.projectObject.findMany({
      where,
      orderBy: [{ type: "asc" }, { name: "asc" }, { objectId: "asc" }],
      take,
      select: {
        objectId: true,
        name: true,
        type: true,
        storeyName: true,
        projectFileId: true,
        projectFile: {
          select: {
            fileName: true,
          },
        },
      },
    }),
    prisma.projectObject.count({
      where,
    }),
  ]);

  const items: ProjectObjectListItem[] = objects.map(
    (object: {
      objectId: string;
      name: string | null;
      type: string | null;
      storeyName: string | null;
      projectFileId: string | null;
      projectFile: {
        fileName: string;
      } | null;
    }) => ({
      objectId: object.objectId,
      name: object.name,
      type: object.type,
      storeyName: object.storeyName,
      projectFileId: object.projectFileId,
      fileName: object.projectFile?.fileName ?? null,
    }),
  );

  return NextResponse.json({
    total,
    matchedObjectIds: items.map((item) => item.objectId),
    items,
  });
}
